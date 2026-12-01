// Mise à jour automatique de l'application installée, vérifiée à chaque lancement.
//
// La dernière version publiée sur GitHub (`build.publish` dans package.json) est comparée à
// celle installée. Plus récente, elle est téléchargée puis installée, et le jeu redémarre.
// Le moindre échec laisse jouer avec la version installée.

const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, ipcMain } = require('electron');

// Sans réponse dans ce délai, le jeu démarre sans attendre.
const CHECK_TIMEOUT_MS = 15_000;
// Un téléchargement qui n'avance plus pendant ce temps est abandonné.
const STALL_TIMEOUT_MS = 30_000;
// Laisse lire « Installation… » avant la fermeture de la fenêtre.
const INSTALL_DELAY_MS = 1_500;
// Au-delà, une version qui refuse de s'installer ne bloque plus le lancement.
const MAX_INSTALL_ATTEMPTS = 2;

let status = { stage: 'checking' };
let started = false;

function publish(next) {
  status = next;
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.send('desktop:update-status', status);
  }
}

const attemptsFile = () => path.join(app.getPath('userData'), 'update-attempts.json');

function installAttempts(version) {
  try {
    const saved = JSON.parse(fs.readFileSync(attemptsFile(), 'utf8'));
    return saved.version === version ? Number(saved.count) || 0 : 0;
  } catch {
    // Aucune installation n'a encore été tentée.
    return 0;
  }
}

function recordInstallAttempt(version) {
  const count = installAttempts(version) + 1;
  fs.writeFileSync(attemptsFile(), JSON.stringify({ version, count }));
}

function withTimeout(promise, delayMs) {
  let timer;
  const timeout = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error('Délai de vérification dépassé.')), delayMs);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function download(updater, token, onPercent) {
  let timer;
  const watch = () => {
    clearTimeout(timer);
    timer = setTimeout(() => token.cancel(), STALL_TIMEOUT_MS);
  };
  const onProgress = ({ percent }) => {
    watch();
    onPercent(Math.floor(percent));
  };
  updater.on('download-progress', onProgress);
  watch();
  try {
    await updater.downloadUpdate(token);
  } finally {
    clearTimeout(timer);
    updater.off('download-progress', onProgress);
  }
}

async function update() {
  // Chargé ici seulement : en développement, rien n'est à mettre à jour.
  const { autoUpdater, CancellationToken } = require('electron-updater');
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  // Sans écouteur, un événement « error » arrêterait le processus. Les échecs de
  // vérification et de téléchargement sont aussi rejetés par l'appel en cours ; ceux de
  // l'installation n'arrivent qu'ici.
  autoUpdater.on('error', (error) => {
    console.error('Mise à jour :', error.message);
    if (status.stage === 'installing') {
      publish({ stage: 'failed', reason: 'install', version: status.version });
    }
  });

  const check = await withTimeout(autoUpdater.checkForUpdates(), CHECK_TIMEOUT_MS);
  if (!check?.isUpdateAvailable) {
    publish({ stage: 'ready' });
    return;
  }

  const { version } = check.updateInfo;
  if (installAttempts(version) >= MAX_INSTALL_ATTEMPTS) {
    publish({ stage: 'failed', reason: 'install', version });
    return;
  }

  publish({ stage: 'downloading', version, percent: 0 });
  await download(autoUpdater, new CancellationToken(), (percent) =>
    publish({ stage: 'downloading', version, percent }),
  );

  recordInstallAttempt(version);
  publish({ stage: 'installing', version });
  // Installation silencieuse, puis relance du jeu.
  setTimeout(() => autoUpdater.quitAndInstall(true, true), INSTALL_DELAY_MS);
}

// La vérification commence quand l'interface est prête à l'afficher.
function registerUpdates() {
  ipcMain.handle('desktop:update-watch', () => {
    if (!started) {
      started = true;
      if (app.isPackaged) {
        update().catch((error) => {
          console.error('Mise à jour :', error.message);
          publish({ stage: 'failed', reason: 'network' });
        });
      } else {
        status = { stage: 'ready' };
      }
    }
    return status;
  });
}

module.exports = { registerUpdates };
