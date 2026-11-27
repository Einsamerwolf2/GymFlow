import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { cp, mkdir, rm, access, copyFile } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, extname, join, relative, sep } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const clientDirectory = fileURLToPath(new URL('../', import.meta.url));
const stagingDirectory = join(clientDirectory, '.desktop-build');
const archivePath =
  process.env.GYMFLOW_POSTGRES_ARCHIVE?.trim() ||
  join(tmpdir(), 'gymflow-postgresql-18.7-windows-x64-binaries.zip');
const archiveUrl = 'https://sbp.enterprisedb.com/getfile.jsp?fileid=1260725';
const expectedArchiveHash =
  '74f3740a2e7844118857f297c2067d226f8f2b0652de96022ce54bb27cd60a79';
const extractionDirectory = join(stagingDirectory, 'postgresql-18.7-extracted');
const runtimeDirectory = join(stagingDirectory, 'postgres-runtime');

async function fileExists(filePath) {
  try {
    await access(filePath);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

async function downloadArchive() {
  const response = await fetch(archiveUrl);
  if (!response.ok || !response.body) {
    throw new Error(
      `Could not download the PostgreSQL 18.7 runtime (HTTP ${response.status}).`,
    );
  }
  await mkdir(join(archivePath, '..'), { recursive: true });
  await pipeline(
    Readable.fromWeb(response.body),
    createWriteStream(archivePath, { flags: 'wx' }),
  );
}

async function sha256(filePath) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk);
  }
  return hash.digest('hex');
}

function run(command, args) {
  const result = spawnSync(command, args, { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${command} failed with exit code ${result.status}.`);
  }
}

if (!(await fileExists(archivePath))) {
  await downloadArchive();
}

const archiveHash = await sha256(archivePath);
if (archiveHash !== expectedArchiveHash) {
  throw new Error(
    `The PostgreSQL runtime archive checksum is invalid: ${archiveHash}`,
  );
}

await rm(extractionDirectory, { recursive: true, force: true });
await rm(runtimeDirectory, { recursive: true, force: true });
await mkdir(extractionDirectory, { recursive: true });
run('tar.exe', [
  '-xf',
  archivePath,
  '-C',
  extractionDirectory,
  'pgsql/bin',
  'pgsql/lib',
  'pgsql/share',
  'pgsql/server_license.txt',
  'pgsql/commandlinetools_3rd_party_licenses.txt',
]);

const extractedPostgres = join(extractionDirectory, 'pgsql');
await mkdir(runtimeDirectory, { recursive: true });
const requiredExecutables = new Set([
  'initdb.exe',
  'pg_ctl.exe',
  'pg_dump.exe',
  'pg_restore.exe',
  'postgres.exe',
  'psql.exe',
]);
const sourceBin = join(extractedPostgres, 'bin');
await cp(sourceBin, join(runtimeDirectory, 'bin'), {
  recursive: true,
  filter: (source) =>
    extname(source).toLowerCase() !== '.exe' ||
    requiredExecutables.has(basename(source).toLowerCase()),
});
const sourceLib = join(extractedPostgres, 'lib');
await cp(sourceLib, join(runtimeDirectory, 'lib'), {
  recursive: true,
  filter: (source) => {
    const relativePath = relative(sourceLib, source);
    return !relativePath
      .split(sep)
      .some(
        (part) =>
          part.toLowerCase() === 'pgxs' ||
          part.toLowerCase() === 'pkgconfig',
      );
  },
});
await cp(
  join(extractedPostgres, 'share'),
  join(runtimeDirectory, 'share'),
  { recursive: true },
);
for (const license of [
  'server_license.txt',
  'commandlinetools_3rd_party_licenses.txt',
]) {
  await copyFile(
    join(extractedPostgres, license),
    join(runtimeDirectory, license),
  );
}

const redistributable =
  process.env.GYMFLOW_VCREDIST_X64?.trim() ||
  join(
    process.env.ProgramFiles ?? 'C:\\Program Files',
    'PostgreSQL',
    '18',
    'installer',
    'vcredist_x64.exe',
  );
if (!(await fileExists(redistributable))) {
  throw new Error(
    'The Microsoft Visual C++ x64 redistributable is required. Set GYMFLOW_VCREDIST_X64 to its official installer path.',
  );
}
await mkdir(join(runtimeDirectory, 'installers'), { recursive: true });
await copyFile(
  redistributable,
  join(runtimeDirectory, 'installers', 'vcredist_x64.exe'),
);
await rm(extractionDirectory, { recursive: true, force: true });

console.log(
  'Prepared the pinned PostgreSQL 18.7 x64 runtime and Visual C++ redistributable.',
);
