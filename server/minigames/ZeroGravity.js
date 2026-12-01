// « Gravité Zéro » : duel de survie sur un champ de débris flottant au-dessus du vide, en vue
// subjective. La gravité change toutes les 10 s (1 G, 0,35 G, 1,8 G) et le canon à impulsion
// éjecte les adversaires dans le vide. Le serveur fait autorité sur les positions, la
// gravité, les impulsions et les chutes.

import { KILL_HEIGHT, SPAWN_PIECES, describeField, isSupported, pieceCenter } from './DebrisField.js';
import {
  PHYSICS,
  consumeAction,
  createAvatarBody,
  receiveInput,
  stepBody,
} from './shared/avatarPhysics.js';
import { clamp, round, shuffle, yawToward } from './shared/fpsMath.js';

export const RULES = Object.freeze({
  // Les trois gravités du cycle, en multiples de la gravité normale.
  gravities: Object.freeze([1, 0.35, 1.8]),
  cycleS: 10,
  warnS: 2,
  cannon: Object.freeze({
    cooldownS: 2,
    range: 9,
    // Cosinus du demi-angle du cône (35°).
    cone: 0.82,
    strength: 16,
    lift: 4.5,
    recoil: 4,
    stunS: 0.4,
    creditS: 4,
    recoveryS: 1,
  }),
});

const NEUTRAL_INPUT = Object.freeze({ x: 0, z: 0, jump: false, action: false });

class ZeroGravityRound {
  #fighters = new Map();
  #events = [];
  #gravity = RULES.gravities[0];
  #nextGravity = RULES.gravities[1];
  #cycleLeft = RULES.cycleS;
  #warned = false;
  #reverseOrder = false;

  constructor(playerIds) {
    this.#nextGravity = this.#drawNext();
    const order = shuffle(playerIds);
    const slots = shuffle(SPAWN_PIECES);
    order.forEach((id, index) => {
      const { x, z } = pieceCenter(slots[index % slots.length]);
      const yaw = yawToward(-x, -z);
      this.#fighters.set(id, {
        id,
        body: createAvatarBody({ x, z, facing: yaw + Math.PI }),
        alive: true,
        cooldown: 0,
        stun: 0,
        rawInput: { ...NEUTRAL_INPUT },
        yaw,
        pitch: 0,
        pushedBy: null,
        creditLeft: 0,
        recovery: 0,
      });
    });
  }

  getSetup() {
    return {
      field: describeField(),
      gravities: [...RULES.gravities],
      cycleMs: RULES.cycleS * 1000,
      warnMs: RULES.warnS * 1000,
      cannon: {
        range: RULES.cannon.range,
        cone: RULES.cannon.cone,
        cooldownMs: RULES.cannon.cooldownS * 1000,
      },
      eyeHeight: 1.62,
      spawns: [...this.#fighters.values()].map(({ id, body, yaw }) => ({
        id,
        x: round(body.x),
        z: round(body.z),
        yaw: round(yaw),
      })),
    };
  }

  setInput(playerId, input, live) {
    const fighter = this.#fighters.get(playerId);
    if (!fighter?.alive) return;
    fighter.rawInput = { x: input.x, z: input.z, jump: input.jump, action: input.action };
    if (Number.isFinite(input.yaw)) fighter.yaw = input.yaw;
    if (Number.isFinite(input.pitch)) fighter.pitch = input.pitch;
    receiveInput(fighter.body, fighter.stun > 0 ? { ...NEUTRAL_INPUT } : this.#worldInput(fighter), live);
  }

  // Entrées dans le repère du monde : lacet 0 vers -z, x à droite du regard, z en arrière.
  #worldInput(fighter) {
    const { x, z, jump, action } = fighter.rawInput;
    const cos = Math.cos(fighter.yaw);
    const sin = Math.sin(fighter.yaw);
    return { x: x * cos + z * sin, z: z * cos - x * sin, jump, action };
  }

  removePlayer(playerId) {
    const fighter = this.#fighters.get(playerId);
    if (fighter) fighter.alive = false;
  }

  step(dt, { live } = {}) {
    const running = live !== false;
    const eliminations = [];
    if (running) this.#advanceGravity(dt);

    const alive = [...this.#fighters.values()].filter((fighter) => fighter.alive);
    for (const fighter of alive) {
      fighter.cooldown = Math.max(0, fighter.cooldown - dt);
      this.#updateStun(fighter, dt);
      fighter.body.facing = fighter.yaw + Math.PI;
      if (fighter.stun === 0) fighter.body.input = this.#worldInput(fighter);
      const wantsFire = consumeAction(fighter.body);
      if (wantsFire && running && fighter.cooldown === 0 && fighter.stun === 0 && !fighter.body.falling) {
        this.#fire(fighter, alive);
      }
    }

    // L'ordre de déplacement alterne : lors d'un face-à-face, aucun joueur n'a toujours la
    // priorité.
    const bodies = alive.map((fighter) => fighter.body);
    this.#reverseOrder = !this.#reverseOrder;
    for (const fighter of this.#reverseOrder ? alive.toReversed() : alive) {
      const { jumped } = stepBody(fighter.body, dt, isSupported, bodies, this.#gravity);
      fighter.body.facing = fighter.yaw + Math.PI;
      if (jumped) this.#events.push({ type: 'jump', playerId: fighter.id });
    }

    for (const fighter of alive) {
      this.#updateCredit(fighter, dt);
      if (fighter.body.y < KILL_HEIGHT) {
        fighter.alive = false;
        eliminations.push({ playerId: fighter.id, by: fighter.pushedBy, cause: 'fall' });
      }
    }

    const events = this.#events;
    this.#events = [];
    return { events, eliminations };
  }

  getState() {
    return [...this.#fighters.values()].map(({ id, body, alive, cooldown, stun, pitch }) => ({
      id,
      x: round(body.x),
      y: round(body.y),
      z: round(body.z),
      ry: round(body.facing),
      pitch: round(pitch),
      alive,
      grounded: body.grounded,
      cooldown: round(clamp(cooldown / RULES.cannon.cooldownS, 0, 1)),
      stun: round(clamp(stun / RULES.cannon.stunS, 0, 1)),
    }));
  }

  getGameState() {
    return {
      gravity: this.#gravity,
      nextGravity: this.#nextGravity,
      shiftInMs: Math.max(0, Math.round(this.#cycleLeft * 1000)),
      warning: this.#warned,
    };
  }

  // Le prochain cycle est toujours différent du cycle en cours.
  #drawNext() {
    const others = RULES.gravities.filter((value) => value !== this.#gravity);
    return others[Math.floor(Math.random() * others.length)];
  }

  #advanceGravity(dt) {
    this.#cycleLeft -= dt;
    if (!this.#warned && this.#cycleLeft <= RULES.warnS) {
      this.#warned = true;
      this.#events.push({ type: 'gravityWarn', gravity: this.#nextGravity });
    }
    if (this.#cycleLeft > 0) return;
    this.#gravity = this.#nextGravity;
    this.#nextGravity = this.#drawNext();
    this.#cycleLeft += RULES.cycleS;
    this.#warned = false;
    this.#events.push({ type: 'gravityShift', gravity: this.#gravity });
  }

  #updateStun(fighter, dt) {
    if (fighter.stun <= 0) return;
    fighter.stun = Math.max(0, fighter.stun - dt);
    if (fighter.stun > 0) {
      fighter.body.input = { ...NEUTRAL_INPUT };
      fighter.body.jumpBuffer = 0;
      fighter.body.actionQueued = false;
    }
  }

  // L'effet croît quand la gravité baisse : la même impulsion porte bien plus loin et plus
  // haut en apesanteur lunaire.
  #fire(attacker, alive) {
    const spec = RULES.cannon;
    attacker.cooldown = spec.cooldownS;
    const forwardX = Math.sin(attacker.body.facing);
    const forwardZ = Math.cos(attacker.body.facing);
    const strength = spec.strength / this.#gravity ** 0.7;
    const lift = spec.lift / this.#gravity ** 0.5;
    const hits = [];

    for (const target of alive) {
      if (target === attacker || target.body.falling) continue;
      const dx = target.body.x - attacker.body.x;
      const dz = target.body.z - attacker.body.z;
      const distance = Math.hypot(dx, dz);
      if (distance > spec.range || distance < 1e-4) continue;
      if (Math.abs(target.body.y - attacker.body.y) >= PHYSICS.height * 1.5) continue;
      if ((dx * forwardX + dz * forwardZ) / distance < spec.cone) continue;

      target.body.knockX = forwardX * strength;
      target.body.knockZ = forwardZ * strength;
      target.body.vy = Math.max(target.body.vy, lift);
      target.body.grounded = false;
      target.body.input = { ...NEUTRAL_INPUT };
      target.body.jumpBuffer = 0;
      target.body.actionQueued = false;
      target.stun = spec.stunS;
      target.pushedBy = attacker.id;
      target.creditLeft = spec.creditS;
      target.recovery = 0;
      hits.push(target.id);
    }
    attacker.body.knockX -= forwardX * spec.recoil;
    attacker.body.knockZ -= forwardZ * spec.recoil;
    this.#events.push({ type: 'impulse', playerId: attacker.id, hits });
  }

  // Le crédit d'une impulsion expire après un délai, ou dès que la cible s'est rétablie.
  #updateCredit(fighter, dt) {
    if (!fighter.pushedBy || fighter.body.falling) return;
    fighter.creditLeft -= dt;
    fighter.recovery = fighter.body.grounded ? fighter.recovery + dt : 0;
    if (fighter.creditLeft <= 0 || fighter.recovery >= RULES.cannon.recoveryS) {
      fighter.pushedBy = null;
    }
  }
}

export default Object.freeze({
  id: 'zero-gravity',
  name: 'Gravité Zéro',
  durationMs: 90_000,
  rules: Object.freeze([
    'Champ de débris flottant au-dessus du vide, en vue subjective. ZQSD ou flèches pour bouger, Espace pour sauter de morceau en morceau.',
    'Toutes les 10 s, la gravité change : normale (1 G), lunaire (0,35 G, sauts hauts et flottants) ou lourde (1,8 G, chutes rapides). Une annonce précède chaque changement.',
    'E ou clic gauche : canon à impulsion (2 s de recharge). Il projette en arrière un adversaire à portée moyenne, bien plus loin en apesanteur lunaire.',
    'Tomber dans le vide élimine. Le dernier survivant l’emporte ; à égalité, le plus grand nombre d’éliminations passe devant.',
  ]),
  create(playerIds) {
    return new ZeroGravityRound(playerIds);
  },
});
