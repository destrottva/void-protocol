// Mini-jeu temporaire : une plateforme métallique carrée suspendue dans le vide.
// Tomber élimine ; la poussée permet d'attribuer des éliminations.

import {
  PHYSICS,
  consumeAction,
  createAvatarBody,
  receiveInput,
  stepBody,
} from './shared/avatarPhysics.js';

const HALF_SIZE = 10;
const SPAWN_RADIUS = 6;
const KILL_HEIGHT = -8;

const PUSH = Object.freeze({
  range: 2.6,
  minAlignment: Math.cos((70 * Math.PI) / 180),
  strength: 18,
  lift: 4.5,
  cooldown: 1.2,
  creditTime: 4,
  recoveryTime: 1,
});

// Le centre de l'avatar peut dépasser légèrement du bord avant de tomber.
function isSupported(x, z) {
  const limit = HALF_SIZE + PHYSICS.radius * 0.4;
  return Math.abs(x) <= limit && Math.abs(z) <= limit;
}

class TestArenaRound {
  #fighters = new Map();
  #reverseOrder = false;

  constructor(playerIds) {
    playerIds.forEach((id, index) => {
      const angle = (index / playerIds.length) * Math.PI * 2;
      const x = Math.sin(angle) * SPAWN_RADIUS;
      const z = Math.cos(angle) * SPAWN_RADIUS;
      this.#fighters.set(id, {
        id,
        body: createAvatarBody({ x, z, facing: Math.atan2(-x, -z) }),
        alive: true,
        cooldown: 0,
        pushedBy: null,
        creditLeft: 0,
        recovery: 0,
      });
    });
  }

  getSetup() {
    return { halfSize: HALF_SIZE };
  }

  setInput(playerId, input, live) {
    const fighter = this.#fighters.get(playerId);
    if (fighter?.alive) receiveInput(fighter.body, input, live);
  }

  removePlayer(playerId) {
    const fighter = this.#fighters.get(playerId);
    if (fighter) fighter.alive = false;
  }

  step(dt) {
    const events = [];
    const eliminations = [];
    const alive = [...this.#fighters.values()].filter((fighter) => fighter.alive);

    for (const fighter of alive) {
      fighter.cooldown = Math.max(0, fighter.cooldown - dt);
      const wantsPush = consumeAction(fighter.body);
      if (wantsPush && fighter.cooldown === 0 && !fighter.body.falling) {
        events.push(this.#push(fighter, alive));
      }
    }

    // L'ordre de déplacement alterne : lors d'un face-à-face, aucun joueur n'a toujours
    // la priorité.
    const bodies = alive.map((fighter) => fighter.body);
    this.#reverseOrder = !this.#reverseOrder;
    for (const fighter of this.#reverseOrder ? alive.toReversed() : alive) {
      const { jumped } = stepBody(fighter.body, dt, isSupported, bodies);
      if (jumped) events.push({ type: 'jump', playerId: fighter.id });
    }

    for (const fighter of alive) {
      this.#updatePushCredit(fighter, dt);
      if (fighter.body.y < KILL_HEIGHT) {
        fighter.alive = false;
        eliminations.push({ playerId: fighter.id, by: fighter.pushedBy });
      }
    }

    return { events, eliminations };
  }

  getState() {
    return [...this.#fighters.values()].map(({ id, body, alive, cooldown }) => ({
      id,
      x: round(body.x),
      y: round(body.y),
      z: round(body.z),
      ry: round(body.facing),
      alive,
      grounded: body.grounded,
      cooldown: round(cooldown / PUSH.cooldown),
    }));
  }

  #push(attacker, alive) {
    attacker.cooldown = PUSH.cooldown;
    const forwardX = Math.sin(attacker.body.facing);
    const forwardZ = Math.cos(attacker.body.facing);
    const hits = [];

    for (const target of alive) {
      if (target === attacker || target.body.falling) continue;
      const dx = target.body.x - attacker.body.x;
      const dz = target.body.z - attacker.body.z;
      const distance = Math.hypot(dx, dz);
      if (distance > PUSH.range || distance < 0.0001) continue;
      if (Math.abs(target.body.y - attacker.body.y) >= PHYSICS.height) continue;
      if ((dx * forwardX + dz * forwardZ) / distance < PUSH.minAlignment) continue;

      target.body.knockX = (dx / distance) * PUSH.strength;
      target.body.knockZ = (dz / distance) * PUSH.strength;
      target.body.vy = Math.max(target.body.vy, PUSH.lift);
      target.body.grounded = false;
      target.pushedBy = attacker.id;
      target.creditLeft = PUSH.creditTime;
      target.recovery = 0;
      hits.push(target.id);
    }

    return { type: 'push', playerId: attacker.id, hits };
  }

  // Le crédit d'une poussée expire après un délai, ou dès que la cible s'est rétablie
  // sur la plateforme.
  #updatePushCredit(fighter, dt) {
    if (!fighter.pushedBy || fighter.body.falling) return;
    fighter.creditLeft -= dt;
    fighter.recovery = fighter.body.grounded ? fighter.recovery + dt : 0;
    if (fighter.creditLeft <= 0 || fighter.recovery >= PUSH.recoveryTime) {
      fighter.pushedBy = null;
    }
  }
}

function round(value) {
  return Math.round(value * 1000) / 1000;
}

export default Object.freeze({
  id: 'test-arena',
  name: 'Arène de test',
  durationMs: 90_000,
  allowSimulateEnd: true,
  rules: Object.freeze([
    'Restez sur la plateforme métallique suspendue dans le vide.',
    'ZQSD ou flèches : se déplacer. Espace : sauter.',
    'E ou clic gauche : pousser les joueurs devant vous.',
    'Tomber dans le vide élimine. À égalité, le plus grand nombre de joueurs éliminés l’emporte.',
  ]),
  create(playerIds) {
    return new TestArenaRound(playerIds);
  },
});
