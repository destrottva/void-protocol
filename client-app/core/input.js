// Clavier et souris -> intentions envoyées au serveur : { x, z, jump, action, sprint },
// complétées de { zoom, yaw, pitch, viewTime } en vue subjective, puis de { shield, cancel }
// quand la vue propose un bouclier.
// Les codes physiques KeyW/A/S/D correspondent à ZQSD sur un clavier AZERTY.

import { loadValue, saveValue } from './storage.js';

// Touches modifiables, dans l'ordre d'affichage du menu des commandes.
export const KEY_ACTIONS = Object.freeze([
  { id: 'up', label: 'Avancer' },
  { id: 'down', label: 'Reculer' },
  { id: 'left', label: 'Aller à gauche' },
  { id: 'right', label: 'Aller à droite' },
  { id: 'jump', label: 'Sauter' },
  { id: 'action', label: 'Action (poussée, tir, glissade…)' },
  { id: 'sprint', label: 'Sprint' },
  { id: 'scoreboard', label: 'Afficher les scores (maintenir)' },
]);

export const DEFAULT_KEYS = Object.freeze({
  up: 'KeyW',
  down: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  jump: 'Space',
  action: 'KeyE',
  sprint: 'ShiftLeft',
  scoreboard: 'Tab',
});

// Les flèches doublent toujours les déplacements ; Maj droite double le sprint par défaut.
const FIXED_ALIASES = Object.freeze({
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
});
// Touches qui ne peuvent pas être attribuées : Échap libère la souris, F11 bascule le plein écran.
const RESERVED_CODES = new Set(['Escape', 'F11']);
const KEYS_STORAGE = 'voidprotocol.keys';

// Lit les touches enregistrées ; toute valeur absente ou invalide revient à la valeur par défaut.
function loadKeys() {
  const saved = loadValue(KEYS_STORAGE);
  const keys = { ...DEFAULT_KEYS };
  if (typeof saved !== 'object' || saved === null) return keys;
  for (const { id } of KEY_ACTIONS) {
    if (typeof saved[id] === 'string' && saved[id] && !RESERVED_CODES.has(saved[id])) {
      keys[id] = saved[id];
    }
  }
  // Une même touche pour deux actions n'est pas valide : retour aux réglages par défaut.
  return new Set(Object.values(keys)).size === KEY_ACTIONS.length ? keys : { ...DEFAULT_KEYS };
}

const UI_SELECTOR = 'button, input, select, label, .panel, .debug';

const LEFT_BUTTON = 0;
const RIGHT_BUTTON = 2;
// Radians par pixel de déplacement de la souris.
const SENSITIVITY = 0.0022;
// Même limite que le serveur (server/validation.js).
const MAX_PITCH = 1.5;
// Certains pilotes signalent des bonds isolés quand la souris est capturée.
const MAX_MOUSE_STEP = 300;
// Le seul mouvement du regard est envoyé au plus 30 fois par seconde.
const LOOK_INTERVAL_MS = 1000 / 30;

const clamp = (value, limit) => Math.max(-limit, Math.min(limit, value));

// lockTarget : élément qui capture la souris en vue subjective.
// readViewTime() : date de la manche affichée à l'écran, ou null.
export function createInput({
  lockTarget,
  readViewTime,
  onChange,
  onActionPress,
  onLockChange,
  onPointerLost,
  onZoom,
  onScoreboard,
}) {
  const pressed = new Set();
  const keys = loadKeys();
  // Rappel de la prochaine touche pressée, quand le menu des commandes attend une touche.
  let capture = null;
  let scoreboardOpen = false;

  // Action d'une touche physique, ou undefined.
  function bindingOf(code) {
    for (const [action, bound] of Object.entries(keys)) {
      if (bound === code) return action;
    }
    if (code === 'ShiftRight' && keys.sprint === 'ShiftLeft') return 'sprint';
    return FIXED_ALIASES[code];
  }

  function setScoreboard(open) {
    if (scoreboardOpen === open) return;
    scoreboardOpen = open;
    onScoreboard(open);
  }
  let mouseDown = false;
  // Clic droit maintenu quand il commande le bouclier.
  let shieldButton = false;
  let enabled = false;
  let lastSent = '';
  // Commandes de la vue subjective, ou null : { mouseAction, keyAction, canZoom, frozen,
  // zoomSensitivity, shield? }.
  let firstPerson = null;
  let firstPersonSignature = 'null';
  const look = { yaw: 0, pitch: 0, zoom: false };
  let lookSentAt = 0;
  let lookTimer = null;

  const isDown = (name) => [...pressed].some((code) => bindingOf(code) === name);
  const isLocked = () => document.pointerLockElement === lockTarget;

  function actionState() {
    if (!firstPerson) return isDown('action') || mouseDown;
    return (firstPerson.keyAction && isDown('action')) || (firstPerson.mouseAction && mouseDown);
  }

  // cancel : l'action maintenue est abandonnée sans que le joueur l'ait relâchée.
  function currentState(cancel) {
    const state = {
      x: Number(isDown('right')) - Number(isDown('left')),
      z: Number(isDown('down')) - Number(isDown('up')),
      jump: isDown('jump'),
      action: actionState(),
      sprint: isDown('sprint'),
    };
    if (firstPerson) Object.assign(state, look);
    if (firstPerson?.shield) {
      state.shield = shieldButton || isDown('action');
      state.cancel = cancel;
    }
    return state;
  }

  function publish({ cancel = false } = {}) {
    if (!enabled) return;
    const state = currentState(cancel);
    const signature = JSON.stringify(state);
    if (signature === lastSent) return;
    lastSent = signature;
    if (!firstPerson) {
      onChange(state);
      return;
    }
    lookSentAt = performance.now();
    // La date affichée change à chaque image : elle accompagne l'envoi sans le provoquer.
    const viewTime = readViewTime();
    onChange(viewTime === null ? state : { ...state, viewTime });
  }

  function publishLook() {
    const wait = lookSentAt + LOOK_INTERVAL_MS - performance.now();
    if (wait <= 0) {
      publish();
    } else if (lookTimer === null) {
      lookTimer = setTimeout(() => {
        lookTimer = null;
        publish();
      }, wait);
    }
  }

  // Boutons relâchés sans geste du joueur : capture perdue, fenêtre quittée ou coupure.
  function dropButtons() {
    const cancel = mouseDown;
    mouseDown = false;
    shieldButton = false;
    setZoom(false);
    publish({ cancel });
  }

  function release() {
    pressed.clear();
    dropButtons();
  }

  function setZoom(value) {
    if (look.zoom === value) return;
    look.zoom = value;
    publish();
    onZoom(value);
  }

  function lockPointer() {
    // La demande est refusée si la souris vient tout juste d'être libérée : un nouveau clic
    // suffit alors.
    lockTarget.requestPointerLock()?.catch(() => {});
  }

  function releasePointer() {
    if (isLocked()) document.exitPointerLock();
  }

  window.addEventListener('keydown', (event) => {
    // Le menu des commandes attend une touche : Échap annule, toute autre touche est transmise.
    if (capture) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.repeat) return;
      const callback = capture;
      capture = null;
      callback(event.code === 'Escape' ? null : event.code);
      return;
    }
    // Échap libère la souris capturée.
    if (event.code === 'Escape') releasePointer();
    const action = bindingOf(event.code);
    if (!action || event.target.matches?.('input, select')) return;
    if (action === 'scoreboard') {
      event.preventDefault();
      setScoreboard(true);
      return;
    }
    if (!enabled) return;
    event.preventDefault();
    pressed.add(event.code);
    if (action === 'action' && !event.repeat) onActionPress();
    publish();
  });

  window.addEventListener('keyup', (event) => {
    const action = bindingOf(event.code);
    if (!action) return;
    if (action === 'scoreboard') {
      event.preventDefault();
      setScoreboard(false);
      return;
    }
    if (enabled) event.preventDefault();
    pressed.delete(event.code);
    publish();
  });

  window.addEventListener('mousedown', (event) => {
    if (!enabled || event.target.closest(UI_SELECTOR)) return;
    if (!firstPerson) {
      if (event.button !== LEFT_BUTTON) return;
      mouseDown = true;
      onActionPress();
      publish();
      return;
    }
    // Le clic qui capture la souris ne déclenche aucune action.
    if (!isLocked()) {
      if (event.button === LEFT_BUTTON) lockPointer();
      return;
    }
    if (event.button === LEFT_BUTTON) {
      mouseDown = true;
      publish();
    } else if (event.button === RIGHT_BUTTON && !firstPerson.frozen) {
      // La lunette n'est ouverte que tant que le clic droit est maintenu.
      if (firstPerson.canZoom) {
        setZoom(true);
      } else if (firstPerson.shield) {
        shieldButton = true;
        publish();
      }
    }
  });

  window.addEventListener('mouseup', (event) => {
    if (event.button === RIGHT_BUTTON) {
      setZoom(false);
      shieldButton = false;
      publish();
    }
    if (event.button !== LEFT_BUTTON) return;
    mouseDown = false;
    publish();
  });

  window.addEventListener('mousemove', (event) => {
    if (!enabled || !firstPerson || firstPerson.frozen || !isLocked()) return;
    const sensitivity = SENSITIVITY * (look.zoom ? firstPerson.zoomSensitivity : 1);
    look.yaw -= clamp(event.movementX, MAX_MOUSE_STEP) * sensitivity;
    look.pitch = clamp(
      look.pitch - clamp(event.movementY, MAX_MOUSE_STEP) * sensitivity,
      MAX_PITCH,
    );
    publishLook();
  });

  // Le clic droit sert au zoom : aucun menu contextuel pendant une manche.
  window.addEventListener('contextmenu', (event) => {
    if (enabled) event.preventDefault();
  });

  document.addEventListener('pointerlockchange', () => {
    if (!isLocked()) {
      dropButtons();
      // Souris libérée en pleine vue subjective (Échap) : le jeu ouvre son menu.
      if (firstPerson && enabled && document.hasFocus()) onPointerLost?.();
    }
    onLockChange();
  });

  // Une touche relâchée hors de la fenêtre ne doit pas rester enfoncée.
  window.addEventListener('blur', () => {
    release();
    setScoreboard(false);
  });

  return {
    release,
    getKeys: () => ({ ...keys }),
    // Attribue une touche à une action ; si une autre action l'utilisait, les deux échangent
    // leurs touches. Renvoie false pour une touche réservée.
    setKey(action, code) {
      if (!(action in keys) || typeof code !== 'string' || RESERVED_CODES.has(code)) return false;
      const other = Object.keys(keys).find((id) => id !== action && keys[id] === code);
      if (other) keys[other] = keys[action];
      keys[action] = code;
      saveValue(KEYS_STORAGE, keys);
      pressed.clear();
      publish();
      return true;
    },
    resetKeys() {
      Object.assign(keys, DEFAULT_KEYS);
      saveValue(KEYS_STORAGE, keys);
      pressed.clear();
      publish();
    },
    // Appelle callback(code) à la prochaine touche pressée, ou callback(null) si Échap annule.
    captureKey(callback) {
      capture = callback;
    },
    cancelCapture() {
      capture = null;
    },
    releasePointer,
    get locked() {
      return isLocked();
    },
    readLook: () => look,
    // Oriente le regard au début d'une manche.
    setLook({ yaw, pitch }) {
      look.yaw = yaw;
      look.pitch = pitch;
      look.zoom = false;
    },
    // config : commandes de la vue subjective ; null : commandes classiques.
    setFirstPerson(config) {
      const signature = JSON.stringify(config);
      if (signature === firstPersonSignature) return;
      firstPersonSignature = signature;
      firstPerson = config;
      if (!config) {
        look.zoom = false;
        releasePointer();
      }
      publish();
    },
    setEnabled(value) {
      if (value === enabled) return;
      if (!value) {
        release();
        clearTimeout(lookTimer);
        lookTimer = null;
      }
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
