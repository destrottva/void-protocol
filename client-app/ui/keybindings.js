// Menu des commandes : change la touche de chaque action. Les touches sont conservées sur
// l'ordinateur (voir core/input.js). Pendant une manche, la souris est libérée avec Échap pour
// atteindre le bouton.

import { KEY_ACTIONS } from '../core/input.js';
import { $, element } from './dom.js';

const FALLBACK_LABELS = Object.freeze({
  Space: 'Espace',
  ShiftLeft: 'Maj gauche',
  ShiftRight: 'Maj droite',
  ControlLeft: 'Ctrl gauche',
  ControlRight: 'Ctrl droite',
  AltLeft: 'Alt gauche',
  AltRight: 'Alt droite',
  Tab: 'Tab',
  CapsLock: 'Verr. Maj',
  Enter: 'Entrée',
  Backspace: 'Retour arrière',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
});

// Texte d'une touche physique : la lettre réellement imprimée sur le clavier de l'utilisateur
// quand le navigateur la connaît (ZQSD sur AZERTY), sinon un nom déduit du code.
function labelOf(code, layout) {
  const printed = layout?.get(code);
  if (printed && printed.length === 1) return printed.toUpperCase();
  if (FALLBACK_LABELS[code]) return FALLBACK_LABELS[code];
  return code.replace(/^(Key|Digit|Numpad)/, (prefix) => (prefix === 'Numpad' ? 'Pavé ' : ''));
}

// input : { getKeys, setKey, resetKeys, captureKey, cancelCapture }.
export function createKeybindingsMenu(input) {
  let layout = null;
  let waitingFor = null;

  const isOpen = () => !$('keys-menu').hidden;

  function render() {
    const keys = input.getKeys();
    const rows = KEY_ACTIONS.map(({ id, label }) => {
      const row = element('li');
      const button = element('button', 'key-cap', labelOf(keys[id], layout));
      button.type = 'button';
      button.dataset.action = id;
      if (waitingFor === id) {
        button.textContent = 'Appuyez sur une touche…';
        button.classList.add('waiting');
      }
      button.addEventListener('click', () => listen(id));
      row.append(element('span', '', label), button);
      return row;
    });
    $('keys-list').replaceChildren(...rows);
  }

  function stopListening() {
    waitingFor = null;
    input.cancelCapture();
  }

  function listen(actionId) {
    if (waitingFor === actionId) {
      stopListening();
      render();
      return;
    }
    waitingFor = actionId;
    $('keys-hint').textContent = 'Appuyez sur la nouvelle touche, ou Échap pour annuler.';
    input.captureKey((code) => {
      waitingFor = null;
      if (code === null) {
        $('keys-hint').textContent = 'Changement annulé.';
      } else if (input.setKey(actionId, code)) {
        $('keys-hint').textContent = 'Touche enregistrée.';
      } else {
        $('keys-hint').textContent = 'Cette touche est réservée.';
      }
      render();
    });
    render();
  }

  function setOpen(open) {
    if (!open) stopListening();
    $('keys-menu').hidden = !open;
    $('btn-keys').setAttribute('aria-expanded', String(open));
    if (open) {
      $('keys-hint').textContent = 'Cliquez sur une touche pour la changer.';
      render();
    }
  }

  $('btn-keys').addEventListener('click', () => setOpen(!isOpen()));
  $('btn-keys-close').addEventListener('click', () => setOpen(false));
  $('btn-keys-reset').addEventListener('click', () => {
    stopListening();
    input.resetKeys();
    $('keys-hint').textContent = 'Touches par défaut rétablies.';
    render();
  });
  // Échap referme le menu quand il n'attend aucune touche (sinon il annule l'attente).
  window.addEventListener('keydown', (event) => {
    if (event.code === 'Escape' && isOpen() && waitingFor === null) setOpen(false);
  });

  // Le plan du clavier sert à afficher les lettres telles qu'imprimées sur les touches.
  navigator.keyboard
    ?.getLayoutMap?.()
    .then((map) => {
      layout = map;
      if (isOpen()) render();
    })
    .catch(() => {});
}
