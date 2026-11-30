// Clavier et souris -> intentions { x, z, jump, action } envoyées au serveur.
// Les codes physiques KeyW/A/S/D correspondent à ZQSD sur un clavier AZERTY.

const BINDINGS = {
  KeyW: 'up',
  ArrowUp: 'up',
  KeyS: 'down',
  ArrowDown: 'down',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  Space: 'jump',
  KeyE: 'action',
};

const UI_SELECTOR = 'button, input, select, label, .panel, .debug';

export function createInput({ onChange, onActionPress }) {
  const pressed = new Set();
  let mouseDown = false;
  let enabled = false;
  let lastSent = '';

  const isDown = (name) => [...pressed].some((code) => BINDINGS[code] === name);

  function currentState() {
    return {
      x: Number(isDown('right')) - Number(isDown('left')),
      z: Number(isDown('down')) - Number(isDown('up')),
      jump: isDown('jump'),
      action: isDown('action') || mouseDown,
    };
  }

  function publish() {
    if (!enabled) return;
    const state = currentState();
    const signature = JSON.stringify(state);
    if (signature === lastSent) return;
    lastSent = signature;
    onChange(state);
  }

  function release() {
    pressed.clear();
    mouseDown = false;
    publish();
  }

  window.addEventListener('keydown', (event) => {
    if (!BINDINGS[event.code] || event.target.matches?.('input, select')) return;
    if (!enabled) return;
    event.preventDefault();
    pressed.add(event.code);
    if (BINDINGS[event.code] === 'action' && !event.repeat) onActionPress();
    publish();
  });

  window.addEventListener('keyup', (event) => {
    if (!BINDINGS[event.code]) return;
    if (enabled) event.preventDefault();
    pressed.delete(event.code);
    publish();
  });

  window.addEventListener('mousedown', (event) => {
    if (!enabled || event.button !== 0 || event.target.closest(UI_SELECTOR)) return;
    mouseDown = true;
    onActionPress();
    publish();
  });

  window.addEventListener('mouseup', (event) => {
    if (event.button !== 0) return;
    mouseDown = false;
    publish();
  });

  // Une touche relâchée hors de la fenêtre ne doit pas rester enfoncée.
  window.addEventListener('blur', release);

  return {
    release,
    setEnabled(value) {
      if (value === enabled) return;
      if (!value) release();
      enabled = value;
      lastSent = '';
    },
    // Renvoie l'état courant, par exemple au début d'une manche.
    resend() {
      lastSent = '';
      publish();
    },
  };
}
