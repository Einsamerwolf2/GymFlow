import { Role } from '@prisma/client';
import { config } from './config.js';
import { hashCredential, isValidPassword } from './auth/credentials.js';
import { adminPrisma as prisma } from './admin-db.js';

async function seed(): Promise<void> {
  if (
    !config.defaultAdminEmail ||
    !config.defaultAdminUsername ||
    !config.defaultAdminPassword
  ) {
    throw new Error(
      'DEFAULT_ADMIN_EMAIL, DEFAULT_ADMIN_USERNAME, and DEFAULT_ADMIN_PASSWORD are required to seed the first administrator.',
    );
  }
  if (!isValidPassword(config.defaultAdminPassword)) {
    throw new Error(
      'DEFAULT_ADMIN_PASSWORD must contain at least 12 characters.',
    );
  }

  const gym = await prisma.gym.upsert({
    where: { slug: config.defaultGymSlug },
    update: {},
    create: {
      name: config.defaultGymName,
      slug: config.defaultGymSlug,
    },
  });

  const existingAdmin = await prisma.account.findUnique({
    where: { email: config.defaultAdminEmail },
    select: { id: true, role: true, gymId: true },
  });
  if (existingAdmin) {
    if (existingAdmin.role !== Role.SUPER_ADMIN) {
      throw new Error(
        'The configured default administrator email is already used by a non-super-admin account.',
      );
    }
    console.log(
      'The configured super-admin account already exists; credentials were not changed.',
    );
    return;
  }

  const existingSuperAdmin = await prisma.account.findFirst({
    where: { role: Role.SUPER_ADMIN },
    select: { username: true },
  });
  if (existingSuperAdmin) {
    throw new Error(
      'A Super Admin already exists. The seed will not create another platform owner.',
    );
  }

  await prisma.account.create({
    data: {
      gymId: gym.id,
      username: config.defaultAdminUsername,
      email: config.defaultAdminEmail,
      password: await hashCredential(
        config.defaultAdminPassword,
        config.credentialsPepper,
      ),
      role: Role.SUPER_ADMIN,
    },
  });
  console.log('GymFlow super-admin account created.');
}

try {
  await seed();
} catch (error) {
  console.error('Failed to seed GymFlow:', error);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
