import { randomBytes, randomInt } from 'node:crypto';
import { Prisma, Role } from '@prisma/client';
import { Router } from 'express';
import type { Response } from 'express';
import rateLimit from 'express-rate-limit';
import { config } from '../config.js';
import { prisma, runWithRlsScope } from '../db.js';
import {
  dummyCredentialHash,
  fingerprintPin,
  hashCredential,
  isValidPassword,
  isValidPin,
  verifyCredential,
} from './credentials.js';
import { isAllowedPinAddress, isAllowedPinOrigin } from './network.js';
import {
  authenticate,
  canUsePinLogin,
  createAccessToken,
  requirePermission,
} from './middleware.js';
import { updateRlsScope } from '../db.js';
import { canAccessGym, canAssignRole, canUnlockAccount } from './permissions.js';
import type { AuthContext } from './types.js';

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Try again later.' },
});

const pinLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many PIN attempts. Try again later.' },
});

const recoveryCredentialLifetimeMs = 15 * 60 * 1000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isExpiredCredentialChange(account: {
  mustChangeCredential: boolean;
  credentialChangeExpiresAt: Date | null;
}): boolean {
  return (
    account.mustChangeCredential &&
    (!account.credentialChangeExpiresAt ||
      account.credentialChangeExpiresAt.getTime() <= Date.now())
  );
}

const maxFailedLogins = 3;

// The lock has no expiry: only a manager or the platform support can release it.
async function recordFailedLogin(accountId: number): Promise<void> {
  await prisma.$executeRaw`
    UPDATE "accounts"
    SET
      "failed_login_attempts" = "failed_login_attempts" + 1,
      "locked_until" = CASE
        WHEN "failed_login_attempts" + 1 >= ${maxFailedLogins}
          THEN CURRENT_TIMESTAMP + INTERVAL '100 years'
        ELSE "locked_until"
      END
    WHERE "id" = ${accountId}
  `;
}

const lockedMessage =
  'Account locked after 3 failed attempts. Ask a manager (or GymFlow support) to unlock it.';

async function completeLogin(
  res: Response,
  account: {
    id: number;
    username: string;
    email: string;
    role: Role;
    gymId: number;
    mustChangeCredential: boolean;
  },
): Promise<void> {
  await prisma.account.update({
    where: { id: account.id },
    data: { failedLoginAttempts: 0, lockedUntil: null },
  });
  const accessToken = await createAccessToken(account.id);
  res.json({
    accessToken,
    tokenType: 'Bearer',
    expiresIn: config.jwtExpiresIn,
    account: {
      id: account.id,
      username: account.username,
      email: account.email,
      role: account.role,
      gymId: account.gymId,
      mustChangeCredential: account.mustChangeCredential,
    },
  });
}

async function createTemporaryCredential(
  actor: AuthContext,
  accountId: number,
  role: Role,
): Promise<{ credential: string; expiresAt: Date }> {
  const expiresAt = new Date(Date.now() + recoveryCredentialLifetimeMs);
  if (canUsePinLogin(role)) {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const credential = randomInt(0, 10_000).toString().padStart(4, '0');
      const pinFingerprint = fingerprintPin(
        credential,
        config.credentialsPepper,
      );
      try {
        await prisma.$transaction(async (transaction) => {
          await transaction.account.update({
            where: { id: accountId },
            data: {
              password: null,
              pinHash: await hashCredential(
                credential,
                config.credentialsPepper,
              ),
              pinFingerprint,
              mustChangeCredential: true,
              credentialChangeExpiresAt: expiresAt,
              failedLoginAttempts: 0,
              lockedUntil: null,
            },
          });
          await transaction.auditLog.create({
            data: {
              gymId: actor.gymId,
              actorAccountId: actor.accountId,
              action: 'CREDENTIAL_RESET',
              entityType: 'Account',
              entityId: accountId,
              metadata: { targetRole: role, credentialType: 'PIN' },
            },
          });
        });
        return { credential, expiresAt };
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          continue;
        }
        throw error;
      }
    }
    throw new Error('Could not generate an unused temporary PIN.');
  }

  const credential = randomBytes(24).toString('base64url');
  await prisma.$transaction(async (transaction) => {
    await transaction.account.update({
      where: { id: accountId },
      data: {
        password: await hashCredential(credential, config.credentialsPepper),
        pinHash: null,
        pinFingerprint: null,
        mustChangeCredential: true,
        credentialChangeExpiresAt: expiresAt,
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
    });
    await transaction.auditLog.create({
      data: {
        gymId: actor.gymId,
        actorAccountId: actor.accountId,
        action: 'CREDENTIAL_RESET',
        entityType: 'Account',
        entityId: accountId,
        metadata: { targetRole: role, credentialType: 'PASSWORD' },
      },
    });
  });
  return { credential, expiresAt };
}

export const authRouter = Router();

authRouter.post('/login', loginLimiter, async (req, res) => {
  const body: unknown = req.body;
  if (!isRecord(body)) {
    res.status(400).json({ error: 'A JSON login body is required.' });
    return;
  }

  const { identifier, password } = body;
  if (
    typeof identifier !== 'string' ||
    identifier.trim().length < 3 ||
    identifier.length > 254 ||
    typeof password !== 'string' ||
    !isValidPassword(password)
  ) {
    res
      .status(400)
      .json({ error: 'Enter your username/email and a valid password.' });
    return;
  }

  const normalizedIdentifier = identifier.trim().toLowerCase();
  const account = await prisma.account.findFirst({
    where: {
      OR: [
        { username: normalizedIdentifier },
        { email: { equals: normalizedIdentifier, mode: 'insensitive' } },
      ],
    },
  });
  if (account) {
    updateRlsScope({
      accountId: account.id,
      gymId: account.gymId,
      role: account.role,
    });
  }
  const storedHash = account?.password ?? (await dummyCredentialHash);
  const passwordMatches = await verifyCredential(
    password,
    storedHash,
    config.credentialsPepper,
  );
  const isLocked =
    !!account?.lockedUntil && account.lockedUntil.getTime() > Date.now();

  if (
    !account ||
    !account.isActive ||
    isLocked ||
    canUsePinLogin(account.role) ||
    !account.password ||
    !passwordMatches
  ) {
    if (account && account.isActive && !isLocked) {
      await recordFailedLogin(account.id);
    }
    res.status(isLocked ? 423 : 401).json({
      error: isLocked ? lockedMessage : 'Invalid login credentials.',
    });
    return;
  }

  if (isExpiredCredentialChange(account)) {
    res.status(423).json({
      error:
        'Temporary credential expired. Ask a manager to reset your access.',
    });
    return;
  }

  await completeLogin(res, account);
});

authRouter.post('/pin-login', pinLoginLimiter, async (req, res) => {
  const body: unknown = req.body;
  if (
    !isRecord(body) ||
    Object.keys(body).length !== 2 ||
    typeof body.identifier !== 'string' ||
    body.identifier.trim().length < 3 ||
    body.identifier.length > 254 ||
    typeof body.pin !== 'string' ||
    !isValidPin(body.pin)
  ) {
    res.status(400).json({ error: 'Enter your username and 4-digit staff PIN.' });
    return;
  }
  if (!isAllowedPinAddress(req.ip) || !isAllowedPinOrigin(req.get('origin'))) {
    res.status(403).json({
      error:
        'PIN login is only available from an allowed GymFlow client on the gym network.',
    });
    return;
  }

  const normalizedIdentifier = body.identifier.trim().toLowerCase();
  const account = await prisma.account.findFirst({
    where: {
      OR: [
        { username: normalizedIdentifier },
        { email: { equals: normalizedIdentifier, mode: 'insensitive' } },
      ],
    },
  });
  if (account) {
    updateRlsScope({
      accountId: account.id,
      gymId: account.gymId,
      role: account.role,
    });
  }
  const storedHash = account?.pinHash ?? (await dummyCredentialHash);
  const pinMatches = await verifyCredential(
    body.pin,
    storedHash,
    config.credentialsPepper,
  );
  const isLocked =
    !!account?.lockedUntil && account.lockedUntil.getTime() > Date.now();

  if (
    !account ||
    !account.isActive ||
    isLocked ||
    account.role !== Role.RECEPTIONIST ||
    !account.pinHash ||
    !pinMatches
  ) {
    if (account && account.isActive && !isLocked) {
      await recordFailedLogin(account.id);
    }
    res.status(isLocked ? 423 : 401).json({
      error: isLocked ? lockedMessage : 'Invalid PIN.',
    });
    return;
  }

  if (isExpiredCredentialChange(account)) {
    res.status(423).json({
      error: 'Temporary PIN expired. Ask a manager to reset your access.',
    });
    return;
  }

  await completeLogin(res, account);
});

authRouter.post('/change-credential', authenticate, async (req, res) => {
  const actor = res.locals.auth;
  const body: unknown = req.body;
  if (!actor || !actor.mustChangeCredential) {
    res
      .status(403)
      .json({ error: 'There is no temporary credential to change.' });
    return;
  }
  if (!isRecord(body)) {
    res.status(400).json({ error: 'A JSON credential body is required.' });
    return;
  }

  const credential = canUsePinLogin(actor.role) ? body.pin : body.password;
  const credentialIsValid = canUsePinLogin(actor.role)
    ? typeof credential === 'string' && isValidPin(credential)
    : typeof credential === 'string' && isValidPassword(credential);
  if (!credentialIsValid || typeof credential !== 'string') {
    res.status(400).json({
      error: canUsePinLogin(actor.role)
        ? 'Choose an unused 4-digit PIN.'
        : 'Choose a password with at least 12 characters.',
    });
    return;
  }

  const account = await prisma.account.findUnique({
    where: { id: actor.accountId },
    select: {
      mustChangeCredential: true,
      credentialChangeExpiresAt: true,
      password: true,
      pinHash: true,
    },
  });
  if (!account?.mustChangeCredential || isExpiredCredentialChange(account)) {
    res.status(423).json({
      error:
        'Temporary credential expired. Ask a manager to reset your access.',
    });
    return;
  }

  const currentHash = canUsePinLogin(actor.role)
    ? account.pinHash
    : account.password;
  if (
    currentHash &&
    (await verifyCredential(credential, currentHash, config.credentialsPepper))
  ) {
    res.status(400).json({ error: 'Choose a different new credential.' });
    return;
  }

  try {
    const result = await prisma.account.updateMany({
      where: {
        id: actor.accountId,
        mustChangeCredential: true,
        credentialChangeExpiresAt: { gt: new Date() },
      },
      data: {
        password: canUsePinLogin(actor.role)
          ? null
          : await hashCredential(credential, config.credentialsPepper),
        pinHash: canUsePinLogin(actor.role)
          ? await hashCredential(credential, config.credentialsPepper)
          : null,
        pinFingerprint: canUsePinLogin(actor.role)
          ? fingerprintPin(credential, config.credentialsPepper)
          : null,
        mustChangeCredential: false,
        credentialChangeExpiresAt: null,
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
    });
    if (result.count !== 1) {
      res
        .status(409)
        .json({ error: 'Temporary credential was already used or expired.' });
      return;
    }
    res.json({ status: 'credential_changed' });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      res
        .status(409)
        .json({ error: 'This PIN is already assigned. Choose another PIN.' });
      return;
    }
    throw error;
  }
});

authRouter.get('/me', authenticate, (req, res) => {
  const actor = res.locals.auth;
  if (!actor) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  res.json({ account: actor });
});

export const accountsRouter = Router();

accountsRouter.get(
  '/',
  authenticate,
  requirePermission('staff:manage'),
  async (req, res) => {
    const actor = res.locals.auth;
    if (!actor) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const requestedGymId = req.query.gymId;
    let gymId: number | undefined;
    if (requestedGymId !== undefined) {
      gymId =
        typeof requestedGymId === 'string' &&
        /^\d+$/.test(requestedGymId) &&
        Number.isSafeInteger(Number(requestedGymId)) &&
        Number(requestedGymId) > 0
          ? Number(requestedGymId)
          : undefined;
      if (gymId === undefined) {
        res.status(400).json({ error: 'A valid gym identifier is required.' });
        return;
      }
      if (actor.role !== Role.SUPER_ADMIN && gymId !== actor.gymId) {
        res.status(404).json({ error: 'Gym not found.' });
        return;
      }
      const gym = await prisma.gym.findUnique({
        where: { id: gymId },
        select: { id: true },
      });
      if (!gym) {
        res.status(404).json({ error: 'Gym not found.' });
        return;
      }
    } else if (actor.role !== Role.SUPER_ADMIN) {
      gymId = actor.gymId;
    }

    const accounts = await prisma.account.findMany({
      ...(gymId === undefined ? {} : { where: { gymId } }),
      select: {
        id: true,
        gymId: true,
        username: true,
        email: true,
        role: true,
        isActive: true,
        mustChangeCredential: true,
        createdAt: true,
        gym: { select: { name: true, slug: true } },
      },
      orderBy: [{ gymId: 'asc' }, { username: 'asc' }],
    });
    res.json({ accounts });
  },
);

accountsRouter.post(
  '/',
  authenticate,
  requirePermission('staff:manage'),
  async (req, res) => {
    const body: unknown = req.body;
    if (!isRecord(body)) {
      res.status(400).json({ error: 'A JSON account body is required.' });
      return;
    }

    const {
      username,
      email,
      role,
      pin,
      password,
      gymId: requestedGymId,
    } = body;
    const normalizedUsername =
      typeof username === 'string' ? username.trim().toLowerCase() : '';
    const normalizedEmail =
      typeof email === 'string' ? email.trim().toLowerCase() : '';
    const targetRole = Object.values(Role).find(
      (candidate) => candidate === role,
    );
    const actor = res.locals.auth;

    if (!actor) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (
      normalizedUsername.length < 3 ||
      normalizedUsername.length > 64 ||
      !/^[a-z0-9._-]+$/.test(normalizedUsername)
    ) {
      res.status(400).json({
        error:
          'Username must be 3 to 64 characters and use only letters, numbers, dots, underscores, or hyphens.',
        code: 'INVALID_USERNAME',
      });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      res.status(400).json({
        error: 'Enter a valid email address for this account.',
        code: 'INVALID_EMAIL',
      });
      return;
    }
    if (!targetRole) {
      res.status(400).json({
        error: 'Choose a valid account role.',
        code: 'INVALID_ROLE',
      });
      return;
    }
    if (!canAssignRole(actor.role, targetRole)) {
      res.status(403).json({
        error: 'Your role is not allowed to create an account with this role.',
        code: 'ROLE_ASSIGNMENT_FORBIDDEN',
      });
      return;
    }

    if (requestedGymId !== undefined && actor.role !== Role.SUPER_ADMIN) {
      res
        .status(403)
        .json({ error: 'Only the Super Admin can select another gym.' });
      return;
    }
    const targetGymId =
      targetRole === Role.SUPPORT_AGENT
        ? actor.gymId
        : requestedGymId === undefined
        ? actor.gymId
        : typeof requestedGymId === 'number' &&
            Number.isSafeInteger(requestedGymId) &&
            requestedGymId > 0
          ? requestedGymId
          : null;
    if (targetGymId === null) {
      res.status(400).json({ error: 'A valid gym identifier is required.' });
      return;
    }
    const gym = await prisma.gym.findUnique({
      where: { id: targetGymId },
      select: { id: true },
    });
    if (!gym) {
      res.status(404).json({ error: 'Gym not found.' });
      return;
    }

    const needsPin = canUsePinLogin(targetRole);
    const credential = needsPin ? pin : password;
    const validCredential = needsPin
      ? typeof credential === 'string' && isValidPin(credential)
      : typeof credential === 'string' && isValidPassword(credential);
    if (!validCredential || typeof credential !== 'string') {
      res.status(400).json({
        error: needsPin
          ? 'Receptionist accounts require an individual 4-digit PIN.'
          : 'Non-receptionist accounts require a password of at least 12 characters.',
      });
      return;
    }

    const encodedCredential = await hashCredential(
      credential,
      config.credentialsPepper,
    );

    try {
      const account = await prisma.$transaction(async (transaction) => {
        const created = await transaction.account.create({
          data: {
            gymId: targetGymId,
            username: normalizedUsername,
            email: normalizedEmail,
            role: targetRole,
            pinHash: needsPin ? encodedCredential : null,
            pinFingerprint: needsPin
              ? fingerprintPin(credential, config.credentialsPepper)
              : null,
            password: needsPin ? null : encodedCredential,
          },
          select: {
            id: true,
            gymId: true,
            username: true,
            email: true,
            role: true,
            isActive: true,
            mustChangeCredential: true,
            createdAt: true,
          },
        });
        await transaction.auditLog.create({
          data: {
            gymId: targetGymId,
            actorAccountId: actor.accountId,
            action: 'STAFF_ACCOUNT_CREATED',
            entityType: 'Account',
            entityId: created.id,
            metadata: { role: targetRole, username: normalizedUsername },
          },
        });
        return created;
      });
      res.status(201).json({ account });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        res
          .status(409)
          .json({ error: 'Username, email, or PIN is already in use.' });
        return;
      }
      throw error;
    }
  },
);

accountsRouter.patch(
  '/:id/status',
  authenticate,
  requirePermission('staff:manage'),
  async (req, res) => {
    const actor = res.locals.auth;
    const accountId = Number(req.params.id);
    const body: unknown = req.body;
    const requestedIsActive = isRecord(body) ? body.isActive : undefined;
    if (
      !actor ||
      !Number.isSafeInteger(accountId) ||
      accountId < 1 ||
      !isRecord(body) ||
      typeof requestedIsActive !== 'boolean'
    ) {
      res
        .status(400)
        .json({ error: 'A valid account identifier and status are required.' });
      return;
    }
    if (accountId === actor.accountId) {
      res
        .status(403)
        .json({ error: 'You cannot change your own account status.' });
      return;
    }

    const target = await prisma.account.findUnique({
      where: { id: accountId },
      select: { id: true, gymId: true, role: true, username: true },
    });
    if (!target || !canAccessGym(actor, target.gymId)) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    if (!canAssignRole(actor.role, target.role)) {
      res.status(403).json({ error: 'You cannot manage this account.' });
      return;
    }

    const account = await prisma.$transaction(async (transaction) => {
      const updated = await transaction.account.update({
        where: { id: target.id },
        data: { isActive: requestedIsActive },
        select: {
          id: true,
          gymId: true,
          username: true,
          email: true,
          role: true,
          isActive: true,
          mustChangeCredential: true,
          createdAt: true,
        },
      });
      await transaction.auditLog.create({
        data: {
          gymId: target.gymId,
          actorAccountId: actor.accountId,
          action: requestedIsActive
            ? 'STAFF_ACCOUNT_ACTIVATED'
            : 'STAFF_ACCOUNT_DEACTIVATED',
          entityType: 'Account',
          entityId: target.id,
          metadata: { username: target.username },
        },
      });
      return updated;
    });
    res.json({ account });
  },
);

accountsRouter.get(
  '/locked',
  authenticate,
  requirePermission('staff:unlock'),
  async (_req, res) => {
    const actor = res.locals.auth;
    if (!actor) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const candidates = await prisma.account.findMany({
      where: {
        lockedUntil: { gt: new Date() },
        ...(actor.role === Role.SUPER_ADMIN ? {} : { gymId: actor.gymId }),
      },
      select: {
        id: true,
        gymId: true,
        username: true,
        role: true,
        gym: { select: { name: true } },
      },
      orderBy: [{ gymId: 'asc' }, { username: 'asc' }],
    });
    const accounts = candidates.filter((account) =>
      canUnlockAccount(actor, {
        role: account.role,
        gymId: account.gymId,
        accountId: account.id,
      }),
    );
    res.json({ accounts });
  },
);

accountsRouter.post(
  '/:id/unlock',
  authenticate,
  requirePermission('staff:unlock'),
  async (req, res) => {
    const actor = res.locals.auth;
    const accountId = Number(req.params.id);
    if (!actor || !Number.isSafeInteger(accountId) || accountId < 1) {
      res
        .status(400)
        .json({ error: 'A valid account identifier is required.' });
      return;
    }
    const target = await prisma.account.findUnique({
      where: { id: accountId },
      select: { id: true, gymId: true, role: true, username: true },
    });
    if (!target || !canAccessGym(actor, target.gymId)) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    if (
      !canUnlockAccount(actor, {
        role: target.role,
        gymId: target.gymId,
        accountId: target.id,
      })
    ) {
      res.status(403).json({
        error:
          'You cannot unlock this account. Ask another manager or GymFlow support.',
      });
      return;
    }

    // Authorised above; RLS only lets admins and the super admin edit other accounts.
    await runWithRlsScope({ role: Role.SUPER_ADMIN }, () =>
      prisma.$transaction(async (transaction) => {
        await transaction.account.update({
          where: { id: target.id },
          data: { failedLoginAttempts: 0, lockedUntil: null },
        });
        await transaction.auditLog.create({
          data: {
            gymId: target.gymId,
            actorAccountId: actor.accountId,
            action: 'ACCOUNT_UNLOCKED',
            entityType: 'Account',
            entityId: target.id,
            metadata: { username: target.username, targetRole: target.role },
          },
        });
      }),
    );
    res.json({ status: 'unlocked' });
  },
);

accountsRouter.post(
  '/:id/recovery',
  authenticate,
  requirePermission('staff:manage'),
  async (req, res) => {
    const actor = res.locals.auth;
    const accountId = Number(req.params.id);
    if (!actor || !Number.isSafeInteger(accountId) || accountId < 1) {
      res
        .status(400)
        .json({ error: 'A valid account identifier is required.' });
      return;
    }
    if (accountId === actor.accountId) {
      res.status(403).json({
        error: 'Ask another authorized administrator to reset your credential.',
      });
      return;
    }

    const target = await prisma.account.findUnique({
      where: { id: accountId },
      select: { id: true, gymId: true, role: true, username: true },
    });
    if (!target || !canAccessGym(actor, target.gymId)) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    if (!canAssignRole(actor.role, target.role)) {
      res.status(403).json({ error: 'You cannot reset this account.' });
      return;
    }

    const temporary = await createTemporaryCredential(
      actor,
      target.id,
      target.role,
    );
    res.json({
      account: { id: target.id, username: target.username, role: target.role },
      temporaryCredential: temporary.credential,
      expiresAt: temporary.expiresAt.toISOString(),
      mustChangeOnLogin: true,
    });
  },
);
