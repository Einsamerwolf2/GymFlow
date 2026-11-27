import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const clientDirectory = fileURLToPath(new URL('../', import.meta.url));
const mode = process.argv[2];

if (mode !== 'reception' && mode !== 'management') {
  throw new Error('Desktop build mode must be reception or management.');
}

function runNodeScript(scriptPath, args, env = process.env) {
  const result = spawnSync(process.execPath, [scriptPath, ...args], {
    cwd: clientDirectory,
    env,
    stdio: 'inherit',
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

runNodeScript(join(clientDirectory, 'node_modules/typescript/bin/tsc'), ['-b']);
runNodeScript(
  join(clientDirectory, 'node_modules/vite/bin/vite.js'),
  ['build', '--base=/', `--outDir=dist/${mode}`],
  { ...process.env, VITE_GYMFLOW_CLIENT_MODE: mode },
);
