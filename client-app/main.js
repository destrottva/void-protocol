// Processus principal Electron.
//
// Options de lancement :
//   --windowed        fenêtre au lieu du plein écran (pratique pour tester à plusieurs)
//   --profile=<nom>   données locales séparées (obligatoire pour une 2e instance)

const path = require('node:path');
const { app, BrowserWindow, Menu, clipboard, ipcMain } = require('electron');
const { registerUpdates } = require('./updater.js');

const windowed = process.argv.includes('--windowed');
const profile = process.argv
  .map((argument) => /^--profile=([a-z0-9_-]{1,24})$/i.exec(argument)?.[1])
  .find(Boolean);

if (profile) {
  app.setPath('userData', path.join(app.getPath('appData'), `void-protocol-${profile}`));
}

function createWindow() {
  const window = new BrowserWindow({
    width: windowed ? 1280 : 1920,
    height: windowed ? 720 : 1080,
    minWidth: 960,
    minHeight: 600,
    useContentSize: true,
    fullscreen: !windowed,
    autoHideMenuBar: true,
    backgroundColor: '#03040b',
    title: profile ? `VOID PROTOCOL — ${profile}` : 'VOID PROTOCOL',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });

  window.once('ready-to-show', () => window.show());
  window.on('page-title-updated', (event) => event.preventDefault());

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());

  // Sans barre de menu, les raccourcis sont gérés ici.
  window.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') {
      window.setFullScreen(!window.isFullScreen());
      event.preventDefault();
    } else if (input.key === 'F12' && !app.isPackaged) {
      window.webContents.toggleDevTools();
      event.preventDefault();
    }
  });

  window.loadFile(path.join(__dirname, 'index.html'));
}

ipcMain.handle('desktop:copy-text', async (event, text) => {
  if (typeof text !== 'string' || text.length > 64) throw new Error('Texte refusé.');
  await clipboard.writeText(text);
});

ipcMain.on('desktop:toggle-fullscreen', (event) => {
  const window = BrowserWindow.fromWebContents(event.sender);
  window?.setFullScreen(!window.isFullScreen());
});

ipcMain.on('desktop:quit', () => app.quit());

registerUpdates();

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  createWindow();
});

app.on('window-all-closed', () => app.quit());
