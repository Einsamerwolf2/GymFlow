import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const clientDirectory = fileURLToPath(new URL('../', import.meta.url));
const mode = process.argv[2];

if (mode !== 'reception' && mode !== 'management') {
  throw new Error('Desktop package mode must be reception or management.');
}

const appDirectory = join(tmpdir(), 'gymflow-desktop-build', mode);
const clientPackage = JSON.parse(
  await readFile(join(clientDirectory, 'package.json'), 'utf8'),
);

await rm(appDirectory, { recursive: true, force: true });
await mkdir(join(appDirectory, 'desktop'), { recursive: true });
await mkdir(join(appDirectory, 'build'), { recursive: true });
await cp(
  join(clientDirectory, 'desktop', 'gymflow.ico'),
  join(appDirectory, 'desktop', 'gymflow.ico'),
);
await cp(
  join(clientDirectory, 'desktop', 'main.cjs'),
  join(appDirectory, 'desktop', 'main.cjs'),
);
await cp(
  join(clientDirectory, 'desktop', 'preload.cjs'),
  join(appDirectory, 'desktop', 'preload.cjs'),
);
await cp(
  join(clientDirectory, 'desktop', `${mode}.cjs`),
  join(appDirectory, 'desktop', `${mode}.cjs`),
);
await cp(
  join(clientDirectory, 'dist', mode),
  join(appDirectory, 'client-static'),
  { recursive: true },
);
if (mode === 'reception') {
  await mkdir(join(appDirectory, 'bootstrap'), { recursive: true });
  const bootstrapScript = await readFile(
    join(clientDirectory, 'scripts', 'bootstrap-reception.ps1'),
  );
  const utf8Bom = Buffer.from([0xef, 0xbb, 0xbf]);
  const encodedBootstrapScript =
    bootstrapScript.subarray(0, 3).equals(utf8Bom)
      ? bootstrapScript
      : Buffer.concat([utf8Bom, bootstrapScript]);
  await writeFile(
    join(appDirectory, 'bootstrap', 'bootstrap-reception.ps1'),
    encodedBootstrapScript,
  );
  await cp(
    join(clientDirectory, 'scripts', 'reception-installer.nsh'),
    join(appDirectory, 'build', 'reception-installer.nsh'),
  );
  await cp(
    join(clientDirectory, '.desktop-build', 'server-runtime'),
    join(appDirectory, 'server-runtime'),
    { recursive: true },
  );
  await cp(
    join(clientDirectory, '.desktop-build', 'postgres-runtime'),
    join(appDirectory, 'postgres-runtime'),
    { recursive: true },
  );
}
await writeFile(
  join(appDirectory, 'package.json'),
  `${JSON.stringify(
    {
      name: `gymflow-${mode}`,
      version: clientPackage.version,
      private: true,
      main: `desktop/${mode}.cjs`,
      description: `GymFlow ${mode} desktop app`,
      author: clientPackage.author,
    },
    null,
    2,
  )}\n`,
);
