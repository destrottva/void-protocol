// Clavier et souris -> intentions { x, z, jump, action } envoyées au serveur.
// Les codes physiques KeyW/A/S/D correspondent à ZQSD sur un clavier AZERTY.
//
// Vue à la première personne (setLook) : la souris, verrouillée par PointerLock, oriente le
// regard. Les intentions portent alors `yaw` (direction du regard, même repère que `ry` de
// game:state) et x, z sont relatifs au regard : x > 0 à droite, z > 0 en arrière.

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

// Radians par pixel de déplacement de la souris.
const SENSITIVITY = 0.0022;
const MAX_PITCH = 1.45;
// Au verrouillage de la souris, Chromium peut livrer un déplacement parasite énorme : les
// mouvements sont ignorés un court instant, et chaque mouvement est borné (en pixels).
const LOCK_SETTLE_MS = 120;
const MAX_MOVEMENT = 120;
// Le regard n'est renvoyé au serveur qu'au plus toutes les 33 ms (30 fois par seconde).
const LOOK_SEND_INTERVAL_MS = 33;

const normalizeAngle = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));

export function createInput({ onChange, onActionPress, onLockChange }) {
  const pressed = new Set();
  let mouseDown = false;
  let enabled = false;
  let lastSent = '';
  let lastSentAt = 0;
  let sendTimer = null;

  // Regard de la caméra. Une caméra Three.js d'angle `yaw` regarde vers (-sin, -cos) :
  // la direction envoyée au serveur est donc yaw + π.
  const view = { yaw: 0, pitch: 0 };
  let lookEnabled = false;
  let lockTarget = null;
  let lockedAt = 0;

  const isDown = (name) => [...pressed].some((code) => BINDINGS[code] === name);
  const isLocked = () => lockTarget !== null && document.pointerLockElement === lockTarget;

  function currentState() {
    const state = {
      x: Number(isDown('right')) - Number(isDown('left')),
      z: Number(isDown('down')) - Number(isDown('up')),
      jump: isDown('jump'),
      action: isDown('action') || mouseDown,
    };
    if (lookEnabled) state.yaw = Math.round(normalizeAngle(view.yaw + Math.PI) * 100) / 100;
    return state;
  }

  function send(signature, state) {
    clearTimeout(sendTimer);
    sendTimer = null;
    lastSent = signature;
    lastSentAt = performance.now();
    onChange(state);
  }

  function publish() {
    if (!enabled) return;
    const state = currentState();
    const signature = JSON.stringify(state);
    if (signature === lastSent) return;

    // Un simple changement de regard est limité en fréquence ; une touche part tout de suite.
    const { yaw: lookNow, ...buttons } = state;
    const { yaw: lookBefore, ...buttonsBefore } = lastSent ? JSON.parse(lastSent) : {};
    const onlyLooked =
      lookEnabled && JSON.stringify(buttons) === JSON.stringify(buttonsBefore) && lookNow !== lookBefore;
    const wait = LOOK_SEND_INTERVAL_MS - (performance.now() - lastSentAt);
    if (onlyLooked && wait > 0) {
      if (!sendTimer) sendTimer = setTimeout(publish, wait);
      return;
    }
    send(signature, state);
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
    if (!enabled || event.button !== 0 || event.target.closest?.(UI_SELECTOR)) return;
    // Souris libérée en vue à la première personne : ce clic reprend le contrôle du regard.
    if (lookEnabled && !isLocked()) {
      api.requestLock();
      return;
    }
    mouseDown = true;
    onActionPress();
    publish();
  });

  window.addEventListener('mouseup', (event) => {
    if (event.button !== 0) return;
    mouseDown = false;
    publish();
  });

  window.addEventListener('mousemove', (event) => {
    if (!enabled || !lookEnabled || !isLocked()) return;
    if (performance.now() - lockedAt < LOCK_SETTLE_MS) return;
    const clampMove = (value) => Math.max(-MAX_MOVEMENT, Math.min(MAX_MOVEMENT, value));
    view.yaw = normalizeAngle(view.yaw - clampMove(event.movementX) * SENSITIVITY);
    view.pitch = Math.max(
      -MAX_PITCH,
      Math.min(MAX_PITCH, view.pitch - clampMove(event.movementY) * SENSITIVITY),
    );
    publish();
  });

  document.addEventListener('pointerlockchange', () => {
    if (isLocked()) lockedAt = performance.now();
    // Une touche maintenue pendant la perte de la souris ne doit pas rester enfoncée.
    if (!isLocked() && lockTarget) release();
    onLockChange?.(isLocked());
  });

  // Une touche relâchée hors de la fenêtre ne doit pas rester enfoncée.
  window.addEventListener('blur', release);

  const api = {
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

    // Active ou coupe la vue à la première personne. element : élément qui capte la souris.
    setLook(value, element = null) {
      if (value === lookEnabled && element === lockTarget) return;
      lookEnabled = value;
      lockTarget = value ? element : null;
      lastSent = '';
      if (!value && document.pointerLockElement) document.exitPointerLock();
    },
    // Oriente le regard : direction du joueur au départ (même repère que `ry`).
    faceDirection(facing) {
      view.yaw = normalizeAngle(facing - Math.PI);
      view.pitch = 0;
    },
    get view() {
      return view;
    },
    get locked() {
      return isLocked();
    },
    // Verrouille la souris. Le navigateur peut refuser hors d'un geste de l'utilisateur :
    // l'appelant affiche alors une invite à cliquer.
    async requestLock() {
      if (!lockTarget || isLocked()) return isLocked();
      try {
        await lockTarget.requestPointerLock();
      } catch {
        return false;
      }
      return isLocked();
    },
    releaseLock() {
      if (document.pointerLockElement) document.exitPointerLock();
    },
  };
  return api;
}
