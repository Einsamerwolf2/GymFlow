const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('gymflowDesktop', {
  mode: process.env.GYMFLOW_CLIENT_MODE ?? 'unknown',
  apiPort: Number(process.argv.find((arg) => arg.startsWith('--gymflow-api-port='))?.split('=')[1]),
  getInstallationCredentials: () =>
    ipcRenderer.invoke('gymflow:get-installation-credentials'),
});
