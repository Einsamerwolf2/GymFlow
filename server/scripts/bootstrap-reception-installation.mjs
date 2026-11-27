import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { PrismaClient } from '@prisma/client';
import {
  hashActivationCode,
  hashInstallationToken,
} from '../dist/installation/domain.js';

const databaseUrl = process.env.MIGRATION_DATABASE_URL?.trim();
const outputPath = process.env.GYMFLOW_RECEPTION_INSTALLATION_FILE?.trim();
if (!databaseUrl || !outputPath) {
  throw new Error(
    'MIGRATION_DATABASE_URL and GYMFLOW_RECEPTION_INSTALLATION_FILE are required.',
  );
}

const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });

try {
  const gym = await prisma.gym.findUnique({
    where: { slug: process.env.DEFAULT_GYM_SLUG ?? 'gymflow' },
    select: { id: true },
  });
  const owner = await prisma.account.findFirst({
    where: { role: 'SUPER_ADMIN' },
    select: { id: true },
  });
  if (!gym || !owner) {
    throw new Error(
      'The default gym and initial Super Admin must exist before pre-activating Reception.',
    );
  }

  const installationId = randomUUID();
  const token = randomBytes(32).toString('hex');
  const activationCode = randomBytes(32).toString('hex');
  const now = new Date();
  const activated = await prisma.$transaction(async (transaction) => {
    const code = await transaction.installationActivationCode.create({
      data: {
        gymId: gym.id,
        createdByAccountId: owner.id,
        installationId,
        codeHash: hashActivationCode(activationCode),
        expiresAt: new Date(now.getTime() + 15 * 60 * 1000),
        usedAt: now,
      },
      select: { id: true },
    });
    await transaction.clientInstallation.create({
      data: {
        installationId,
        gymId: gym.id,
        activationCodeId: code.id,
        tokenHash: hashInstallationToken(token),
      },
    });
    await transaction.auditLog.create({
      data: {
        gymId: gym.id,
        actorAccountId: owner.id,
        action: 'RECEPTION_INSTALLATION_PREACTIVATED',
        entityType: 'ClientInstallation',
        entityId: code.id,
        metadata: { source: 'local-installer', installationId },
      },
    });
    return true;
  });

  if (!activated) {
    throw new Error('Reception installation activation did not complete.');
  }
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(
    outputPath,
    JSON.stringify({ installationId, token }),
    { encoding: 'utf8', mode: 0o600, flag: 'wx' },
  );
  console.log('The local Reception installation was pre-activated.');
} finally {
  await prisma.$disconnect();
}
