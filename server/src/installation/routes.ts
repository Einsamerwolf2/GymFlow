import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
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
import {
  loadPublicKeys,
  looksLikeSignedCode,
  verifySignedActivationCode,
} from './signed-code.js';

export const installationsRouter = Router();

const activationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many activation attempts. Try again later.' },
});

const installationActivationLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) =>
    `installation:${req.get('x-gymflow-installation-id') ?? 'unknown'}`,
  validate: { keyGeneratorIpFallback: false },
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

// Public keys come from ACTIVATION_PUBLIC_KEYS or from activation-public-keys.txt
// next to the .env file (comma or newline separated, base64 SPKI DER).
function configuredPublicKeys(): string | undefined {
  if (process.env.ACTIVATION_PUBLIC_KEYS) {
    return process.env.ACTIVATION_PUBLIC_KEYS;
  }
  const envPath = process.env.GYMFLOW_ENV_PATH?.trim();
  if (!envPath) {
    return undefined;
  }
  try {
    return readFileSync(join(dirname(envPath), 'activation-public-keys.txt'), 'utf8')
      .split(/[\r\n,]+/)
      .map((line) => line.trim())
      .filter(Boolean)
      .join(',');
  } catch {
    return undefined;
  }
}

function safePublicKeys() {
  try {
    return loadPublicKeys(configuredPublicKeys());
  } catch {
    return [];
  }
}

async function activateWithSignedCode(
  res: Response,
  signedCode: string,
  credentials: { installationId: string; token: string },
): Promise<void> {
  const payload = verifySignedActivationCode(
    signedCode,
    safePublicKeys(),
  );
  if (
    !payload ||
    payload.iid !== credentials.installationId.toLowerCase()
  ) {
    invalidActivation(res);
    return;
  }

  // The signature proves the code was issued by GymFlow, so the server
  // performs the privileged writes itself for this single installation.
  const codeHash = hashActivationCode(signedCode.trim());
  updateRlsScope({
    role: Role.SUPER_ADMIN,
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
    } else {
      invalidActivation(res);
    }
    return;
  }

  const [gym, creator, usedCode] = await Promise.all([
    prisma.gym.findUnique({ where: { slug: payload.gym }, select: { id: true } }),
    prisma.account.findFirst({
      where: { role: Role.SUPER_ADMIN },
      orderBy: { id: 'asc' },
      select: { id: true },
    }),
    prisma.installationActivationCode.findUnique({
      where: { codeHash },
      select: { id: true },
    }),
  ]);
  if (!gym || !creator || usedCode) {
    invalidActivation(res);
    return;
  }

  const now = new Date();
  try {
    await prisma.$transaction(async (transaction) => {
      const created = await transaction.installationActivationCode.create({
        data: {
          gymId: gym.id,
          createdByAccountId: creator.id,
          installationId: credentials.installationId,
          codeHash,
          expiresAt: new Date(payload.exp * 1000),
          usedAt: now,
        },
        select: { id: true },
      });
      await transaction.clientInstallation.create({
        data: {
          installationId: credentials.installationId,
          gymId: gym.id,
          activationCodeId: created.id,
          tokenHash,
        },
      });
      await transaction.auditLog.create({
        data: {
          gymId: gym.id,
          actorAccountId: creator.id,
          action: 'INSTALLATION_ACTIVATED_SIGNED_CODE',
          entityType: 'InstallationActivationCode',
          entityId: created.id,
          metadata: { jti: payload.jti, installationId: credentials.installationId },
        },
      });
    });
  } catch {
    invalidActivation(res);
    return;
  }
  res.json({ active: true });
}

installationsRouter.post(
  '/activate',
  activationLimiter,
  installationActivationLimiter,
  async (req, res) => {
  const credentials = installationCredentials(req);
  const rawCode = isRecord(req.body) ? req.body.code : undefined;
  if (credentials && looksLikeSignedCode(rawCode)) {
    await activateWithSignedCode(res, rawCode, credentials);
    return;
  }
  const code = normalizeActivationCode(rawCode);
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
  },
);
