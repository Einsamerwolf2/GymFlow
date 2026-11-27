import { randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import { Role } from '@prisma/client';
import { hashCredential } from './auth/credentials.js';
import { adminPrisma as prisma } from './admin-db.js';

dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)) });

async function recoverSuperAdmin(): Promise<void> {
  const pepper = process.env.CREDENTIALS_PEPPER;
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is required.');
  }
  if (!pepper || Buffer.byteLength(pepper, 'utf8') < 32) {
    throw new Error('CREDENTIALS_PEPPER must be at least 32 bytes long.');
  }
  if (!stdin.isTTY) {
    throw new Error('Run this recovery command in a local interactive terminal.');
  }

  const prompt = createInterface({ input: stdin, output: stdout });
  let email: string;
  try {
    email = (await prompt.question('Super Admin email: ')).trim().toLowerCase();
  } finally {
    prompt.close();
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Enter a valid Super Admin email.');
  }

  const account = await prisma.account.findUnique({
    where: { email },
    select: {
      id: true,
      gymId: true,
      username: true,
      role: true,
      isActive: true,
    },
  });
  if (!account || account.role !== Role.SUPER_ADMIN || !account.isActive) {
    throw new Error('No active Super Admin account matches that email.');
  }

  const temporaryPassword = randomBytes(24).toString('base64url');
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
  await prisma.$transaction(async (transaction) => {
    await transaction.account.update({
      where: { id: account.id },
      data: {
        password: await hashCredential(temporaryPassword, pepper),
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
        gymId: account.gymId,
        actorAccountId: null,
        action: 'SUPER_ADMIN_BREAK_GLASS_RECOVERY',
        entityType: 'Account',
        entityId: account.id,
        metadata: { username: account.username },
      },
    });
  });

  console.log(`Temporary password for ${account.username}: ${temporaryPassword}`);
  console.log(`Expires at: ${expiresAt.toISOString()}`);
  console.log('Use it once to sign in, then choose a new password immediately.');
}

try {
  await recoverSuperAdmin();
} catch (error) {
  console.error('Super Admin recovery failed:', error);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
