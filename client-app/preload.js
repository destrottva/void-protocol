// Seule passerelle entre l'interface et le bureau.

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  copyText: (text) => ipcRenderer.invoke('desktop:copy-text', text),
  toggleFullscreen: () => ipcRenderer.send('desktop:toggle-fullscreen'),
  quit: () => ipcRenderer.send('desktop:quit'),
  // L'écouteur reçoit l'état de la mise à jour, puis chacun de ses changements.
  watchUpdates: (listener) => {
    ipcRenderer.on('desktop:update-status', (event, status) => listener(status));
    return ipcRenderer.invoke('desktop:update-watch').then(listener);
  },
});
