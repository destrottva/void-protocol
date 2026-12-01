// Clavier et souris -> intentions envoyées au serveur : { x, z, jump, action, sprint },
// complétées de { zoom, yaw, pitch, viewTime } en vue subjective, puis de { shield, cancel }
// quand la vue propose un bouclier.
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
  ShiftLeft: 'sprint',
  ShiftRight: 'sprint',
};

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
  onZoom,
}) {
  const pressed = new Set();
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

  const isDown = (name) => [...pressed].some((code) => BINDINGS[code] === name);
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
    // Échap libère la souris capturée.
    if (event.code === 'Escape') releasePointer();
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
    if (!isLocked()) dropButtons();
    onLockChange();
  });

  // Une touche relâchée hors de la fenêtre ne doit pas rester enfoncée.
  window.addEventListener('blur', release);

  return {
    release,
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
