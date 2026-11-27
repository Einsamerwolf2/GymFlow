const {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  net,
  protocol,
  safeStorage,
  shell,
} = require('electron');
const { randomBytes, randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');
const {
  access,
  mkdir,
  readFile,
  writeFile,
} = require('node:fs/promises');
const { constants } = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'gymflow',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

module.exports = function launchDesktop(mode) {
  app.setName(mode === 'reception' ? 'GymFlow Reception' : 'GymFlow Management');
  app.setAppUserModelId(
    mode === 'reception'
      ? 'mz.gymflow.reception'
      : 'mz.gymflow.management',
  );
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }

  let localApiProcess;
  let installationCredentialsPromise;
  let localApiPort = 3000;

  async function getInstallationCredentials() {
    if (installationCredentialsPromise) {
      return installationCredentialsPromise;
    }

    installationCredentialsPromise = (async () => {
      const credentialsPath = path.join(
        app.getPath('userData'),
        'installation.json',
      );
      try {
        const saved = JSON.parse(await readFile(credentialsPath, 'utf8'));
        if (
          typeof saved.installationId !== 'string' ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
            saved.installationId,
          ) ||
          typeof saved.encryptedToken !== 'string'
        ) {
          throw new Error(
            'The saved GymFlow installation identity is invalid. Contact support before continuing.',
          );
        }
        if (!safeStorage.isEncryptionAvailable()) {
          throw new Error(
            'Secure storage is unavailable on this computer. Contact support before activating GymFlow.',
          );
        }
        const token = safeStorage.decryptString(
          Buffer.from(saved.encryptedToken, 'base64'),
        );
        if (!/^[0-9a-f]{64}$/i.test(token)) {
          throw new Error(
            'The saved GymFlow installation secret is invalid. Contact support before continuing.',
          );
        }
        return {
          installationId: saved.installationId,
          token,
        };
      } catch (error) {
        if (error && error.code !== 'ENOENT') {
          throw error;
        }
      }

      const credentials = {
        installationId: randomUUID(),
        token: randomBytes(32).toString('hex'),
      };
      if (mode === 'reception' && process.platform === 'win32') {
        const programData =
          process.env.PROGRAMDATA ?? path.join('C:\\', 'ProgramData');
        const provisionedPath = path.join(
          programData,
          'GymFlow',
          'reception-installation.json',
        );
        try {
          const provisioned = JSON.parse(
            await readFile(provisionedPath, 'utf8'),
          );
          if (
            typeof provisioned.installationId !== 'string' ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
              provisioned.installationId,
            ) ||
            typeof provisioned.token !== 'string' ||
            !/^[0-9a-f]{64}$/i.test(provisioned.token)
          ) {
            throw new Error(
              'The provisioned GymFlow Reception identity is invalid. Contact support.',
            );
          }
          credentials.installationId = provisioned.installationId;
          credentials.token = provisioned.token;
        } catch (error) {
          if (error && error.code !== 'ENOENT') {
            throw error;
          }
        }
      }
      if (!safeStorage.isEncryptionAvailable()) {
        throw new Error(
          'Secure storage is unavailable on this computer. Contact support before activating GymFlow.',
        );
      }
      await mkdir(path.dirname(credentialsPath), { recursive: true });
      await writeFile(
        credentialsPath,
        JSON.stringify({
          installationId: credentials.installationId,
          encryptedToken: safeStorage
            .encryptString(credentials.token)
            .toString('base64'),
        }),
        { encoding: 'utf8', flag: 'wx' },
      );
      return credentials;
    })();

    return installationCredentialsPromise;
  }

  ipcMain.handle('gymflow:get-installation-credentials', () =>
    getInstallationCredentials(),
  );

  async function waitForLocalApi(timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        const response = await fetch(`http://127.0.0.1:${localApiPort}/health/ready`, {
          signal: AbortSignal.timeout(2_000),
        });
        if (response.ok && (await response.json()).status === 'ready') {
          return true;
        }
      } catch {
        // Retry until the local API is ready.
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    return false;
  }

  async function startLocalApi() {
    const programData =
      process.env.PROGRAMDATA ??
      path.resolve(app.getPath('appData'), '..', 'Local');
    const portPath = path.join(programData, 'GymFlow', 'api-port.txt');
    const portText = (await readFile(portPath, 'utf8')).trim();
    const port = Number(portText);
    if (!/^\d+$/.test(portText) || !Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error('The local GymFlow API port configuration is invalid. Contact support.');
    }
    localApiPort = port;
    if (await waitForLocalApi(1_000)) {
      return;
    }

    const envPath = path.join(programData, 'GymFlow', '.env');
    const apiEntry = path.join(
      process.resourcesPath,
      'server',
      'dist',
      'bootstrap.js',
    );

    try {
      await Promise.all([
        access(envPath, constants.R_OK),
        access(apiEntry, constants.R_OK),
      ]);
    } catch {
      throw new Error(
        'The local GymFlow server is not configured. Complete the database setup before using the reception app.',
      );
    }

    localApiProcess = spawn(process.execPath, [apiEntry], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: '1',
        NODE_ENV: 'production',
        GYMFLOW_ENV_PATH: envPath,
        CLIENT_URL: 'gymflow://app',
      },
    });
    localApiProcess.unref();

    if (!(await waitForLocalApi(30_000))) {
      throw new Error(
        'The local GymFlow API did not become ready. Check the GymFlow logs and PostgreSQL service.',
      );
    }
  }

  async function registerClientProtocol() {
    const clientRoot = app.isPackaged
      ? path.join(process.resourcesPath, 'client')
      : path.resolve(__dirname, '..', 'dist', mode);
    const indexPath = path.join(clientRoot, 'index.html');

    protocol.handle('gymflow', async (request) => {
      const requestUrl = new URL(request.url);
      const relativePath = decodeURIComponent(requestUrl.pathname).replace(
        /^[/\\]+/,
        '',
      );
      const filePath = path.resolve(clientRoot, relativePath || 'index.html');
      if (filePath !== indexPath && !filePath.startsWith(`${clientRoot}${path.sep}`)) {
        return new Response('Forbidden', { status: 403 });
      }

      try {
        await access(filePath, constants.R_OK);
        return net.fetch(pathToFileURL(filePath).toString());
      } catch {
        return net.fetch(pathToFileURL(indexPath).toString());
      }
    });
  }

  function createWindow() {
    const window = new BrowserWindow({
      width: 1280,
      height: 800,
      minWidth: 960,
      minHeight: 640,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        additionalArguments: [`--gymflow-api-port=${localApiPort}`],
      },
    });

    window.webContents.setWindowOpenHandler(({ url }) => {
      if (/^(https?:|mailto:|whatsapp:)/i.test(url)) {
        void shell.openExternal(url);
      }
      return { action: 'deny' };
    });
    window.webContents.on('will-navigate', (event, url) => {
      if (new URL(url).origin !== 'gymflow://app') {
        event.preventDefault();
        if (/^(https?:|mailto:|whatsapp:)/i.test(url)) {
          void shell.openExternal(url);
        }
      }
    });
    window.once('ready-to-show', () => window.show());
    void window.loadURL('gymflow://app/');
  }

  app.whenReady().then(async () => {
    try {
      await getInstallationCredentials();
      await registerClientProtocol();
      if (mode === 'reception' && app.isPackaged) {
        await startLocalApi();
        app.setLoginItemSettings({ openAtLogin: true });
      }
      createWindow();
    } catch (error) {
      dialog.showErrorBox(
        'GymFlow could not start',
        error instanceof Error ? error.message : 'Unexpected startup error.',
      );
      app.quit();
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
};
