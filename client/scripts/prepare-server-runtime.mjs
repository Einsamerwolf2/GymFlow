import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { transform } from 'esbuild';

const clientDirectory = fileURLToPath(new URL('../', import.meta.url));
const repositoryDirectory = fileURLToPath(new URL('../../', import.meta.url));
const serverDirectory = join(repositoryDirectory, 'server');
const runtimeDirectory = join(clientDirectory, '.desktop-build', 'server-runtime');
const serverPackage = JSON.parse(
  await readFile(join(serverDirectory, 'package.json'), 'utf8'),
);

function run(command, args, cwd) {
  const result = spawnSync(command, args, {
    cwd,
    stdio: 'inherit',
    shell: process.platform === 'win32' && command === 'npm',
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

async function minifyJavaScript(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const entryPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      await minifyJavaScript(entryPath);
    } else if (extname(entry.name) === '.js' || extname(entry.name) === '.mjs') {
      const source = await readFile(entryPath, 'utf8');
      const result = await transform(source, {
        format: 'esm',
        legalComments: 'none',
        minify: true,
        sourcemap: false,
      });
      await writeFile(entryPath, result.code);
    }
  }
}

await rm(runtimeDirectory, {
  recursive: true,
  force: true,
  maxRetries: 10,
  retryDelay: 500,
});
await mkdir(runtimeDirectory, { recursive: true });
await cp(
  join(serverDirectory, 'package.json'),
  join(runtimeDirectory, 'package.json'),
);
await cp(
  join(serverDirectory, 'package-lock.json'),
  join(runtimeDirectory, 'package-lock.json'),
);
const serverDistDirectory = join(serverDirectory, 'dist');
await cp(serverDistDirectory, join(runtimeDirectory, 'dist'), {
  recursive: true,
  filter: (source) => {
    const relativePath = relative(serverDistDirectory, source);
    return (
      !relativePath.endsWith('.map') &&
      !relativePath.endsWith('.d.ts') &&
      !/\.test\.(?:js|cjs|mjs)$/.test(relativePath)
    );
  },
});
await cp(join(serverDirectory, 'prisma'), join(runtimeDirectory, 'prisma'), {
  recursive: true,
});
await mkdir(join(runtimeDirectory, 'scripts'), { recursive: true });
await cp(
  join(serverDirectory, 'scripts', 'bootstrap-reception-installation.mjs'),
  join(runtimeDirectory, 'scripts', 'bootstrap-reception-installation.mjs'),
);
await minifyJavaScript(join(runtimeDirectory, 'dist'));
await minifyJavaScript(join(runtimeDirectory, 'scripts'));

run('npm', ['ci', '--omit=dev', '--ignore-scripts'], runtimeDirectory);
run(
  'npm',
  [
    'install',
    '--no-save',
    '--ignore-scripts',
    `prisma@${serverPackage.devDependencies.prisma}`,
  ],
  runtimeDirectory,
);

run(
  process.execPath,
  [
    join(runtimeDirectory, 'node_modules', 'prisma', 'build', 'index.js'),
    'generate',
    '--schema',
    join(runtimeDirectory, 'prisma', 'schema.prisma'),
  ],
  runtimeDirectory,
);
