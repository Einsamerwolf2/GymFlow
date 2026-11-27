import dotenv from 'dotenv';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const productionEnvironmentRequested = process.env.NODE_ENV === 'production';
const defaultEnvPath = productionEnvironmentRequested
  ? join(
      process.env.PROGRAMDATA ?? join(homedir(), 'AppData', 'Local'),
      'GymFlow',
      '.env',
    )
  : fileURLToPath(new URL('../../.env', import.meta.url));
dotenv.config({
  path: process.env.GYMFLOW_ENV_PATH?.trim() || defaultEnvPath,
});
const isProduction = process.env.NODE_ENV === 'production';

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

const jwtSecret = required('JWT_SECRET');
if (Buffer.byteLength(jwtSecret, 'utf8') < 32) {
  throw new Error('JWT_SECRET must be at least 32 bytes long.');
}

const credentialsPepper = required('CREDENTIALS_PEPPER');
if (Buffer.byteLength(credentialsPepper, 'utf8') < 32) {
  throw new Error('CREDENTIALS_PEPPER must be at least 32 bytes long.');
}

const port = Number(process.env.PORT ?? '3000');
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535.');
}

const jwtExpiresIn = process.env.JWT_EXPIRES_IN ?? '8h';
const jwtDuration = /^(\d+)[smhd]$/.exec(jwtExpiresIn);
if (
  !jwtDuration ||
  Number(jwtDuration[1]) < 1 ||
  Number(jwtDuration[1]) > 2_592_000
) {
  throw new Error('JWT_EXPIRES_IN must be a duration such as 15m, 8h, or 1d.');
}

const configuredPinCidrs = process.env.PIN_ALLOWED_CIDRS?.trim();
if (isProduction && !configuredPinCidrs) {
  throw new Error(
    'PIN_ALLOWED_CIDRS must be explicitly configured in production.',
  );
}
const configuredPinOrigins = process.env.PIN_ALLOWED_CLIENT_ORIGINS?.trim();
if (isProduction && !configuredPinOrigins) {
  throw new Error(
    'PIN_ALLOWED_CLIENT_ORIGINS must be explicitly configured in production.',
  );
}

const defaultPinCidrs = [
  ...(isProduction ? [] : ['127.0.0.1/32', '::1/128']),
  '10.0.0.0/8',
  '172.16.0.0/12',
  '192.168.0.0/16',
  'fc00::/7',
];

function parseSmtp() {
  const host = process.env.SMTP_HOST?.trim();
  if (!host) {
    return null;
  }
  const port = Number(process.env.SMTP_PORT ?? '587');
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('SMTP_PORT must be an integer between 1 and 65535.');
  }
  const from = required('SMTP_FROM');
  const replyTo = process.env.SMTP_REPLY_TO?.trim() || undefined;
  return {
    host,
    port,
    user: required('SMTP_USER'),
    pass: required('SMTP_PASS'),
    from,
    replyTo,
  };
}

function parseSupportHub() {
  const url = process.env.SUPPORT_HUB_URL?.trim().replace(/\/+$/, '');
  if (!url) {
    return null;
  }
  const sourceId = required('SUPPORT_HUB_SOURCE_ID');
  const key = required('SUPPORT_HUB_KEY');
  if (!/^[0-9a-f-]{36}$/i.test(sourceId)) {
    throw new Error('SUPPORT_HUB_SOURCE_ID must be a UUID.');
  }
  const parsed = new URL(url);
  const local = ['localhost', '127.0.0.1', '::1'].includes(parsed.hostname);
  if (parsed.protocol !== 'https:' && !(local || !isProduction)) {
    throw new Error('SUPPORT_HUB_URL must use https in production.');
  }
  const seconds = Number(process.env.SUPPORT_HUB_SYNC_SECONDS ?? '60');
  return {
    url,
    sourceId,
    key,
    intervalMs: (Number.isFinite(seconds) ? Math.max(15, seconds) : 60) * 1000,
  };
}

function parseBackup() {
  const dir = process.env.BACKUP_DIR?.trim();
  if (!dir) {
    return null;
  }
  const key = required('BACKUP_ENCRYPTION_KEY');
  if (!/^[0-9a-f]{64}$/i.test(key)) {
    throw new Error('BACKUP_ENCRYPTION_KEY must be 64 hexadecimal characters.');
  }
  const hour = Number(process.env.BACKUP_HOUR ?? '2');
  const keepDaily = Number(process.env.BACKUP_KEEP_DAILY ?? '14');
  const keepWeekly = Number(process.env.BACKUP_KEEP_WEEKLY ?? '8');
  if (
    !Number.isInteger(hour) ||
    hour < 0 ||
    hour > 23 ||
    !Number.isInteger(keepDaily) ||
    keepDaily < 1 ||
    !Number.isInteger(keepWeekly) ||
    keepWeekly < 0
  ) {
    throw new Error(
      'BACKUP_HOUR must be 0-23 and BACKUP_KEEP_DAILY/BACKUP_KEEP_WEEKLY must be valid counts.',
    );
  }
  return {
    dir,
    key: Buffer.from(key, 'hex'),
    hour,
    keepDaily,
    keepWeekly,
    // The runtime role is subject to RLS and would dump empty tables.
    databaseUrl: process.env.BACKUP_DATABASE_URL?.trim() || required('DATABASE_URL'),
    pgDumpPath: process.env.PG_DUMP_PATH?.trim() || 'pg_dump',
  };
}

function parseRetentionMonths(name: string, fallback: number): number {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(value) || value < 1 || value > 240) {
    throw new Error(`${name} must be an integer between 1 and 240 months.`);
  }
  return value;
}

export const config = {
  port,
  databaseUrl: required('DATABASE_URL'),
  jwtSecret,
  jwtExpiresIn,
  credentialsPepper,
  clientUrl: process.env.CLIENT_URL ?? 'http://localhost:5173',
  trustedProxyCidrs: (process.env.TRUSTED_PROXY_CIDRS ?? '')
    .split(',')
    .map((cidr) => cidr.trim())
    .filter(Boolean),
  pinAllowedCidrs: (configuredPinCidrs ?? defaultPinCidrs.join(','))
    .split(',')
    .map((cidr) => cidr.trim())
    .filter(Boolean),
  pinAllowedClientOrigins: (
    configuredPinOrigins ?? 'http://localhost:5173,http://127.0.0.1:5173'
  )
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
  isProduction,
  smtp: parseSmtp(),
  supportHub: parseSupportHub(),
  supportInboundSecret: process.env.SUPPORT_INBOUND_SECRET?.trim() || null,
  backup: parseBackup(),
  retention: {
    supportTicketMonths: parseRetentionMonths(
      'RETENTION_SUPPORT_MONTHS',
      24,
    ),
    auditLogMonths: parseRetentionMonths('RETENTION_AUDIT_MONTHS', 24),
    importRowDays: Number(process.env.RETENTION_IMPORT_DAYS ?? '30') || 30,
  },
  defaultAdminEmail: process.env.DEFAULT_ADMIN_EMAIL?.trim().toLowerCase(),
  defaultAdminUsername:
    process.env.DEFAULT_ADMIN_USERNAME?.trim().toLowerCase(),
  defaultAdminPassword: process.env.DEFAULT_ADMIN_PASSWORD,
  defaultGymName: process.env.DEFAULT_GYM_NAME?.trim() || 'GymFlow',
  defaultGymSlug:
    process.env.DEFAULT_GYM_SLUG?.trim().toLowerCase() || 'gymflow',
};
