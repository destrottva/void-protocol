// Écran de mise à jour : il couvre le jeu tant que l'application vérifie, télécharge ou
// installe une nouvelle version. Le processus principal décide, cet écran affiche.

import { $ } from './dom.js';

const BUSY_STAGES = new Set(['checking', 'downloading', 'installing']);

function describe({ stage, version, percent }) {
  if (stage === 'downloading') {
    return {
      message: `Téléchargement de la version ${version}…`,
      detail: `${percent} % — le jeu redémarrera ensuite.`,
      progress: percent,
    };
  }
  if (stage === 'installing') {
    return {
      message: `Installation de la version ${version}…`,
      detail: 'Le jeu redémarre tout seul.',
      progress: 100,
    };
  }
  return { message: 'Recherche d’une nouvelle version…', detail: '', progress: null };
}

function failureMessage({ reason, version }) {
  return reason === 'install'
    ? `La version ${version} n’a pas pu s’installer : téléchargez le dernier installateur.`
    : 'Mise à jour impossible : le jeu démarre avec la version installée.';
}

// Renvoie la fonction qui reçoit chaque état de la mise à jour.
export function createUpdateScreen({ onQuit, onFailed }) {
  $('btn-update-quit').addEventListener('click', onQuit);

  return (status) => {
    const busy = BUSY_STAGES.has(status.stage);
    $('update-screen').hidden = !busy;
    // Rien ne se clique ni ne reçoit le clavier derrière l'écran.
    $('ui').inert = busy;
    if (status.stage === 'failed') onFailed(failureMessage(status));
    if (!busy) return;

    const { message, detail, progress } = describe(status);
    $('update-message').textContent = message;
    $('update-detail').textContent = detail;
    $('update-progress').hidden = progress === null;
    $('update-bar').style.width = `${progress ?? 0}%`;
    $('btn-update-quit').hidden = status.stage === 'installing';
  };
}
