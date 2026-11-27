import { Role } from '@prisma/client';
import type { Request, RequestHandler, Response } from 'express';
import { jwtVerify, SignJWT } from 'jose';
import { config } from '../config.js';
import { prisma, updateRlsScope } from '../db.js';
import {
  isMatchingInstallationToken,
  isValidInstallationId,
} from '../installation/domain.js';
import {
  canAccessGym,
  hasPermission,
  isPlatformRole,
  type Permission,
} from './permissions.js';

const jwtKey = new TextEncoder().encode(config.jwtSecret);

export async function createAccessToken(accountId: number): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(String(accountId))
    .setIssuer('gymflow-api')
    .setAudience('gymflow-clients')
    .setIssuedAt()
    .setExpirationTime(config.jwtExpiresIn)
    .sign(jwtKey);
}

async function authenticateRequest(
  req: Request,
  res: Response,
  optional = false,
): Promise<boolean> {
  const authorization = req.get('authorization');
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) {
    if (!optional) {
      res.status(401).json({ error: 'Authentication required.' });
    }
    return false;
  }

  let accountId: number;
  try {
    const { payload } = await jwtVerify(token, jwtKey, {
      algorithms: ['HS256'],
      issuer: 'gymflow-api',
      audience: 'gymflow-clients',
    });
    accountId = Number(payload.sub);
    if (!Number.isSafeInteger(accountId) || accountId < 1) {
      if (!optional) {
        res.status(401).json({ error: 'Invalid authentication token.' });
      }
      return false;
    }
  } catch {
    if (!optional) {
      res
        .status(401)
        .json({ error: 'Invalid or expired authentication token.' });
    }
    return false;
  }

  updateRlsScope({ accountId });
  const account = await prisma.account.findUnique({
    where: { id: accountId },
    select: {
      id: true,
      gymId: true,
      username: true,
      role: true,
      isActive: true,
      mustChangeCredential: true,
    },
  });

  if (!account?.isActive) {
    if (!optional) {
      res.status(401).json({ error: 'Account is unavailable.' });
    }
    return false;
  }

  updateRlsScope({
    accountId: account.id,
    gymId: account.gymId,
    role: account.role,
  });
  if (
    !isPlatformRole(account.role) ||
    req.get('x-gymflow-client') === 'desktop'
  ) {
    const installationId = req.get('x-gymflow-installation-id');
    const installationToken = req.get('x-gymflow-installation-secret');
    if (
      !isValidInstallationId(installationId) ||
      typeof installationToken !== 'string'
    ) {
      if (!optional) {
        res.status(403).json({
          error: 'Activate this installation to use the gym workspace.',
          code: 'INSTALLATION_ACTIVATION_REQUIRED',
        });
      }
      return false;
    }

    updateRlsScope({ installationId });
    const installation = await prisma.clientInstallation.findUnique({
      where: { installationId },
      select: { gymId: true, tokenHash: true, revokedAt: true },
    });
    if (
      !installation ||
      installation.revokedAt !== null ||
      installation.gymId !== account.gymId ||
      !isMatchingInstallationToken(installationToken, installation.tokenHash)
    ) {
      if (!optional) {
        res.status(403).json({
          error: 'Activate this installation to use the gym workspace.',
          code: 'INSTALLATION_ACTIVATION_REQUIRED',
        });
      }
      return false;
    }
  }
  res.locals.auth = {
    accountId: account.id,
    gymId: account.gymId,
    role: account.role,
    username: account.username,
    mustChangeCredential: account.mustChangeCredential,
  };
  return true;
}

export const authenticate: RequestHandler = async (req, res, next) => {
  if (!(await authenticateRequest(req, res))) {
    return;
  }
  next();
};

export const optionalAuthenticate: RequestHandler = async (req, res, next) => {
  await authenticateRequest(req, res, true);
  next();
};

export function requirePermission(permission: Permission): RequestHandler {
  return (_req, res, next) => {
    const actor = res.locals.auth;
    if (!actor) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (actor.mustChangeCredential) {
      res
        .status(403)
        .json({ error: 'Change your temporary credential first.' });
      return;
    }
    if (!hasPermission(actor.role, permission)) {
      res.status(403).json({ error: 'Insufficient permissions.' });
      return;
    }
    next();
  };
}

export const requireGymScope: RequestHandler = (req: Request, res, next) => {
  const actor = res.locals.auth;
  const requestedGymId = Number(req.params.gymId);
  if (!actor) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (!Number.isSafeInteger(requestedGymId) || requestedGymId < 1) {
    res.status(400).json({ error: 'A valid gym identifier is required.' });
    return;
  }
  if (!canAccessGym(actor, requestedGymId)) {
    res.status(404).json({ error: 'Resource not found.' });
    return;
  }
  next();
};

export function canUsePinLogin(role: Role): boolean {
  return role === Role.RECEPTIONIST;
}
