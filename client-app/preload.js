// Seule passerelle entre l'interface et le bureau.

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  copyText: (text) => ipcRenderer.invoke('desktop:copy-text', text),
  toggleFullscreen: () => ipcRenderer.send('desktop:toggle-fullscreen'),
  quit: () => ipcRenderer.send('desktop:quit'),
});
