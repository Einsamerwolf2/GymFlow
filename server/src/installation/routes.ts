import { Role } from '@prisma/client';
import { Router } from 'express';
import type { Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { prisma, updateRlsScope } from '../db.js';
import { accountFromResponse, isRecord } from '../reception/common.js';
import { authenticate, requirePermission } from '../auth/middleware.js';
import {
  activationCodeLifetimeMs,
  generateActivationCode,
  hashActivationCode,
  hashInstallationToken,
  isMatchingInstallationToken,
  isValidInstallationId,
  normalizeActivationCode,
} from './domain.js';

export const installationsRouter = Router();

const activationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many activation attempts. Try again later.' },
});

function installationCredentials(req: Request): {
  installationId: string;
  token: string;
} | null {
  const installationId = req.get('x-gymflow-installation-id');
  const token = req.get('x-gymflow-installation-secret');
  if (
    !isValidInstallationId(installationId) ||
    typeof token !== 'string' ||
    !/^[0-9a-f]{64}$/i.test(token)
  ) {
    return null;
  }
  return { installationId, token };
}

function invalidActivation(res: Response): void {
  res.status(400).json({
    error: 'The activation code is invalid, expired, or already used.',
  });
}

installationsRouter.post(
  '/activation-codes',
  authenticate,
  requirePermission('installations:manage'),
  async (req, res) => {
    const actor = accountFromResponse(res);
    if (!actor || actor.role !== Role.SUPER_ADMIN) {
      res.status(403).json({ error: 'Only the Super Admin can generate codes.' });
      return;
    }
    if (
      !isRecord(req.body) ||
      typeof req.body.gymId !== 'number' ||
      !Number.isSafeInteger(req.body.gymId) ||
      req.body.gymId < 1 ||
      !isValidInstallationId(req.body.installationId)
    ) {
      res.status(400).json({
        error: 'A valid gym and installation identifier are required.',
      });
      return;
    }

    const gym = await prisma.gym.findUnique({
      where: { id: req.body.gymId },
      select: { id: true },
    });
    if (!gym) {
      res.status(404).json({ error: 'Gym not found.' });
      return;
    }

    const code = generateActivationCode();
    const expiresAt = new Date(Date.now() + activationCodeLifetimeMs);
    updateRlsScope({ gymId: gym.id });

    await prisma.$transaction(async (transaction) => {
      const created = await transaction.installationActivationCode.create({
        data: {
          gymId: gym.id,
          createdByAccountId: actor.accountId,
          installationId: req.body.installationId,
          codeHash: hashActivationCode(code),
          expiresAt,
        },
        select: { id: true },
      });
      await transaction.auditLog.create({
        data: {
          gymId: gym.id,
          actorAccountId: actor.accountId,
          action: 'INSTALLATION_ACTIVATION_CODE_CREATED',
          entityType: 'InstallationActivationCode',
          entityId: created.id,
          metadata: { expiresAt: expiresAt.toISOString() },
        },
      });
    });

    res.status(201).json({ code, expiresAt: expiresAt.toISOString() });
  },
);

installationsRouter.get('/status', async (req, res) => {
  const credentials = installationCredentials(req);
  if (!credentials) {
    res.json({ active: false });
    return;
  }
  updateRlsScope({ installationId: credentials.installationId });
  const installation = await prisma.clientInstallation.findUnique({
    where: { installationId: credentials.installationId },
    select: { tokenHash: true, revokedAt: true },
  });
  res.json({
    active:
      installation !== null &&
      installation.revokedAt === null &&
      isMatchingInstallationToken(credentials.token, installation.tokenHash),
  });
});

installationsRouter.post('/activate', activationLimiter, async (req, res) => {
  const credentials = installationCredentials(req);
  const code = isRecord(req.body)
    ? normalizeActivationCode(req.body.code)
    : null;
  if (!credentials || !code) {
    invalidActivation(res);
    return;
  }

  const codeHash = hashActivationCode(code);
  updateRlsScope({
    installationId: credentials.installationId,
    activationCodeHash: codeHash,
  });
  const tokenHash = hashInstallationToken(credentials.token);
  const existing = await prisma.clientInstallation.findUnique({
    where: { installationId: credentials.installationId },
    select: { tokenHash: true, revokedAt: true },
  });
  if (existing) {
    if (
      existing.revokedAt === null &&
      isMatchingInstallationToken(credentials.token, existing.tokenHash)
    ) {
      res.json({ active: true });
      return;
    }
    invalidActivation(res);
    return;
  }

  const activationCode = await prisma.installationActivationCode.findUnique({
    where: { codeHash },
    select: {
      id: true,
      gymId: true,
      installationId: true,
      expiresAt: true,
      usedAt: true,
    },
  });
  const now = new Date();
  if (
    !activationCode ||
    activationCode.installationId !== credentials.installationId ||
    activationCode.usedAt !== null ||
    activationCode.expiresAt <= now
  ) {
    invalidActivation(res);
    return;
  }

  const activated = await prisma.$transaction(async (transaction) => {
    const claimed = await transaction.installationActivationCode.updateMany({
      where: {
        id: activationCode.id,
        usedAt: null,
        expiresAt: { gt: now },
      },
      data: { usedAt: now },
    });
    if (claimed.count !== 1) {
      return false;
    }

    await transaction.clientInstallation.create({
      data: {
        installationId: credentials.installationId,
        gymId: activationCode.gymId,
        activationCodeId: activationCode.id,
        tokenHash,
      },
    });
    return true;
  });

  if (!activated) {
    invalidActivation(res);
    return;
  }
  res.json({ active: true });
});
