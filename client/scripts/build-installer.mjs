import { cp, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const clientDirectory = fileURLToPath(new URL('../', import.meta.url));
const mode = process.argv[2];

if (mode !== 'reception' && mode !== 'management') {
  throw new Error('Installer mode must be reception or management.');
}

const buildDirectory = join(tmpdir(), 'gymflow-desktop-build', mode);
const outputDirectory = join(clientDirectory, 'release', mode);
const configPath = join(
  clientDirectory,
  `electron-builder.${mode}.yml`,
);
const electronBuilderCli = join(
  clientDirectory,
  'node_modules',
  'electron-builder',
  'cli.js',
);

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit' });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

await rm(buildDirectory, { recursive: true, force: true });
await mkdir(buildDirectory, { recursive: true });
run(
  process.execPath,
  [join(clientDirectory, 'scripts', 'prepare-electron-app.mjs'), mode],
  clientDirectory,
);
run(
  process.execPath,
  [
    electronBuilderCli,
    '--projectDir',
    buildDirectory,
    '--config',
    configPath,
    '--win',
    'nsis',
  ],
  buildDirectory,
);

await rm(outputDirectory, { recursive: true, force: true });
await mkdir(outputDirectory, { recursive: true });
await cp(
  join(buildDirectory, 'release', mode),
  outputDirectory,
  { recursive: true },
);
await rm(buildDirectory, { recursive: true, force: true });
