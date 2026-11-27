import { spawn } from 'node:child_process';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { config } from './config.js';
import { logError, logInfo } from './logger.js';

const backupPrefix = 'gymflow-';
const backupSuffix = '.dump.enc';

// File layout: 12-byte IV | AES-256-GCM ciphertext | 16-byte auth tag.
export async function runBackup(): Promise<string> {
  const backup = config.backup;
  if (!backup) {
    throw new Error('BACKUP_DIR is not configured.');
  }
  await mkdir(backup.dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const target = path.join(backup.dir, `${backupPrefix}${stamp}${backupSuffix}`);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', backup.key, iv);
  const out = createWriteStream(target);
  out.write(iv);

  const dump = spawn(
    backup.pgDumpPath,
    ['--format=custom', '--no-owner', '--dbname', backup.databaseUrl],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let stderr = '';
  dump.stderr.on('data', (chunk) => {
    stderr += String(chunk).slice(0, 2000);
  });
  const exited = new Promise<void>((resolve, reject) => {
    dump.on('error', reject);
    dump.on('close', (code) =>
      code === 0 ? resolve() : reject(new Error(`pg_dump failed: ${stderr}`)),
    );
  });
  try {
    await Promise.all([
      pipeline(dump.stdout, cipher, out, { end: false }),
      exited,
    ]);
    out.end(cipher.getAuthTag());
    await new Promise((resolve) => out.on('finish', resolve));
  } catch (error) {
    out.destroy();
    await rm(target, { force: true });
    throw error;
  }
  return target;
}

export function selectBackupsToKeep(
  files: { name: string; time: number }[],
  keepDaily: number,
  keepWeekly: number,
): Set<string> {
  const newestFirst = [...files].sort((a, b) => b.time - a.time);
  const keep = new Set<string>();
  const pick = (keyOf: (time: number) => string, limit: number) => {
    const seen = new Set<string>();
    for (const file of newestFirst) {
      const key = keyOf(file.time);
      if (!seen.has(key) && seen.size < limit) {
        seen.add(key);
        keep.add(file.name);
      }
    }
  };
  const day = 24 * 60 * 60 * 1000;
  pick((time) => String(Math.floor(time / day)), keepDaily);
  // Weeks start on Thursday in epoch days; any fixed 7-day bucket is enough.
  pick((time) => String(Math.floor(time / (7 * day))), keepWeekly);
  return keep;
}

export async function pruneBackups(): Promise<number> {
  const backup = config.backup;
  if (!backup) {
    return 0;
  }
  const files: { name: string; time: number }[] = [];
  for (const name of await readdir(backup.dir)) {
    if (name.startsWith(backupPrefix) && name.endsWith(backupSuffix)) {
      files.push({
        name,
        time: (await stat(path.join(backup.dir, name))).mtimeMs,
      });
    }
  }
  const keep = selectBackupsToKeep(files, backup.keepDaily, backup.keepWeekly);
  let removed = 0;
  for (const file of files) {
    if (!keep.has(file.name)) {
      await rm(path.join(backup.dir, file.name), { force: true });
      removed += 1;
    }
  }
  return removed;
}

export async function decryptBackup(
  source: string,
  destination: string,
  key: Buffer,
): Promise<void> {
  const size = (await stat(source)).size;
  if (size < 28) {
    throw new Error('Backup file is too small.');
  }
  const read = (start: number, end: number) =>
    new Promise<Buffer>((resolve, reject) => {
      const chunks: Buffer[] = [];
      createReadStream(source, { start, end })
        .on('data', (chunk) => chunks.push(Buffer.from(chunk)))
        .on('end', () => resolve(Buffer.concat(chunks)))
        .on('error', reject);
    });
  const iv = await read(0, 11);
  const tag = await read(size - 16, size - 1);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  await pipeline(
    createReadStream(source, { start: 12, end: size - 17 }),
    decipher,
    createWriteStream(destination),
  );
}

export function startBackupJob(): void {
  const backup = config.backup;
  if (!backup) {
    return;
  }
  const run = async () => {
    try {
      const file = await runBackup();
      const pruned = await pruneBackups();
      logInfo('backup.completed', { file, pruned });
    } catch (error) {
      logError('backup.failed', { error });
    }
  };
  // Daily at the configured local hour; a missed run (PC off) is retried on the
  // next start when the newest backup is more than a day old.
  const scheduleNext = () => {
    const next = new Date();
    next.setHours(backup.hour, 0, 0, 0);
    if (next.getTime() <= Date.now()) {
      next.setDate(next.getDate() + 1);
    }
    setTimeout(async () => {
      await run();
      scheduleNext();
    }, next.getTime() - Date.now()).unref();
  };
  scheduleNext();
  void latestBackupAge().then((age) => {
    if (age === null || age > 24 * 60 * 60 * 1000) {
      setTimeout(run, 120_000).unref();
    }
  });
}

async function latestBackupAge(): Promise<number | null> {
  const backup = config.backup;
  if (!backup) {
    return null;
  }
  try {
    const times: number[] = [];
    for (const name of await readdir(backup.dir)) {
      if (name.startsWith(backupPrefix) && name.endsWith(backupSuffix)) {
        times.push((await stat(path.join(backup.dir, name))).mtimeMs);
      }
    }
    return times.length ? Date.now() - Math.max(...times) : null;
  } catch {
    return null;
  }
}
