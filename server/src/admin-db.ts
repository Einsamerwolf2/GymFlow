import { PrismaClient } from '@prisma/client';

const migrationDatabaseUrl = process.env.MIGRATION_DATABASE_URL?.trim();
if (!migrationDatabaseUrl) {
  throw new Error(
    'MIGRATION_DATABASE_URL is required for administrative database operations.',
  );
}

export const adminPrisma = new PrismaClient({
  datasources: { db: { url: migrationDatabaseUrl } },
});
