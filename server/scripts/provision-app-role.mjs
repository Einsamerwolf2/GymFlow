import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { PrismaClient } from '@prisma/client';

const envPath = fileURLToPath(new URL('../../.env', import.meta.url));
const migrationEnvPath = fileURLToPath(
  new URL('../../.migration.env', import.meta.url),
);
const envContent = await readFile(envPath, 'utf8');
const env = dotenv.parse(envContent);
let migrationEnvContent = '';
try {
  migrationEnvContent = await readFile(migrationEnvPath, 'utf8');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
const migrationEnv = dotenv.parse(migrationEnvContent);
const migrationUrl = migrationEnv.MIGRATION_DATABASE_URL || env.DATABASE_URL;

if (!migrationUrl) {
  throw new Error('DATABASE_URL must contain the current administrative connection.');
}

const admin = new PrismaClient({ datasources: { db: { url: migrationUrl } } });

function quoteIdentifier(value) {
  return `"${value.replaceAll('"', '""')}"`;
}

function quoteLiteral(value) {
  return `'${value.replaceAll("'", "''")}'`;
}

function setEnvValue(content, name, value) {
  const escaped = value.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
  const line = `${name}="${escaped}"`;
  const pattern = new RegExp(`^[ \\t]*${name}[ \\t]*=.*$`, 'm');
  if (pattern.test(content)) {
    return content.replace(pattern, line);
  }
  const separator = content.endsWith('\n') ? '' : '\r\n';
  return `${content}${separator}${line}\r\n`;
}

try {
  const roleRows = await admin.$queryRaw`
    SELECT rolsuper, rolbypassrls
    FROM pg_roles
    WHERE rolname = 'gymflow_app'
  `;
  if (roleRows.length) {
    throw new Error(
      'The gymflow_app role already exists. Review the existing role and database URLs manually; this command will not rotate credentials.',
    );
  }

  const connection = await admin.$queryRaw`
    SELECT current_database() AS database_name, current_user AS owner_name
  `;
  const databaseName = connection[0]?.database_name;
  const ownerName = connection[0]?.owner_name;
  if (!databaseName || !ownerName) {
    throw new Error('Could not determine the migration database and owner.');
  }

  const password = randomBytes(36).toString('base64url');
  await admin.$executeRawUnsafe(
    `CREATE ROLE gymflow_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS PASSWORD ${quoteLiteral(password)}`,
  );
  await admin.$executeRawUnsafe(
    `GRANT CONNECT ON DATABASE ${quoteIdentifier(databaseName)} TO gymflow_app`,
  );
  await admin.$executeRawUnsafe(
    'GRANT USAGE ON SCHEMA public TO gymflow_app',
  );
  await admin.$executeRawUnsafe(
    'GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO gymflow_app',
  );
  await admin.$executeRawUnsafe(
    'GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO gymflow_app',
  );
  await admin.$executeRawUnsafe(
    'GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO gymflow_app',
  );
  await admin.$executeRawUnsafe(
    `ALTER DEFAULT PRIVILEGES FOR ROLE ${quoteIdentifier(ownerName)} IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO gymflow_app`,
  );
  await admin.$executeRawUnsafe(
    `ALTER DEFAULT PRIVILEGES FOR ROLE ${quoteIdentifier(ownerName)} IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO gymflow_app`,
  );
  await admin.$executeRawUnsafe(
    `ALTER DEFAULT PRIVILEGES FOR ROLE ${quoteIdentifier(ownerName)} IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO gymflow_app`,
  );

  const runtimeUrl = new URL(migrationUrl);
  runtimeUrl.username = 'gymflow_app';
  runtimeUrl.password = password;

  const updatedEnv = setEnvValue(
    envContent,
    'DATABASE_URL',
    runtimeUrl.toString(),
  );
  const updatedMigrationEnv = setEnvValue(
    migrationEnvContent,
    'MIGRATION_DATABASE_URL',
    migrationUrl,
  );
  await writeFile(envPath, updatedEnv, 'utf8');
  await writeFile(migrationEnvPath, updatedMigrationEnv, 'utf8');

  console.log(
    'Created the restricted gymflow_app database role, stored the runtime URL in .env and the administrative URL in .migration.env. The generated password was not printed.',
  );
  console.log(
    'Use DATABASE_URL for the API and MIGRATION_DATABASE_URL for migrations and administrative commands.',
  );
} finally {
  await admin.$disconnect();
}
