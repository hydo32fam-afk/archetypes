const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('archetypesDesktop', {
  isApp: true,
  quit: () => ipcRenderer.invoke('app-quit'),
  installUpdate: () => ipcRenderer.invoke('app-install-update'),
  getVersion: () => ipcRenderer.invoke('app-version'),
  onUpdateStatus: (cb) => {
    if (typeof cb === 'function') {
      ipcRenderer.on('update-status', (_e, payload) => cb(payload));
    }
  },
});
