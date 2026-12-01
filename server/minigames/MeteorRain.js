// « Pluie de Météores » : dernier survivant sur une plateforme circulaire en plaques
// destructibles, en vue subjective. Des météores s'annoncent par un cercle rouge 2 s avant
// l'impact ; leur fréquence et leur taille augmentent toutes les 12 s. Le serveur fait
// autorité sur les cibles, les impacts, les plaques détruites et les éliminations.

import {
  KILL_HEIGHT,
  PLATE_SIZE,
  describeArena,
  encodePlates,
  initialPlates,
  isSupportedBy,
  plateCenter,
  plateList,
} from './MeteorArena.js';
import {
  consumeAction,
  createAvatarBody,
  receiveInput,
  stepBody,
} from './shared/avatarPhysics.js';
import { clamp, round, shuffle, yawToward } from './shared/fpsMath.js';

export const RULES = Object.freeze({
  warnS: 2,
  firstImpactS: 3,
  levelS: 12,
  maxLevel: 7,
  // Rayon d'un météore : 2,8 puis +0,45 par niveau, plafonné.
  baseRadius: 2.8,
  radiusPerLevel: 0.45,
  maxRadius: 6,
  // Fraction du rayon qui élimine à coup sûr (le cœur de l'explosion).
  coreRatio: 0.45,
  blast: Object.freeze({ strength: 14, minStrength: 6, stunS: 0.5, creditS: 4, recoveryS: 1 }),
  bubble: Object.freeze({
    durationS: 1,
    cooldownS: 3.5,
    radius: 3,
    strength: 13,
    lift: 3,
    stunS: 0.35,
  }),
  // Part des cibles tirées sur une plaque encore en place plutôt qu'auprès d'un joueur.
  plateTargetChance: 0.7,
});

const NEUTRAL_INPUT = Object.freeze({ x: 0, z: 0, jump: false, action: false });
const SPAWN_RADIUS = 11;

class MeteorRound {
  #fighters = new Map();
  #events = [];
  #plates = initialPlates();
  #meteors = [];
  #nextMeteorId = 1;
  #elapsed = 0;
  #nextStrike = RULES.firstImpactS;
  #reverseOrder = false;

  constructor(playerIds) {
    const order = shuffle(playerIds);
    const offset = Math.random() * Math.PI * 2;
    order.forEach((id, index) => {
      const angle = offset + (index / order.length) * Math.PI * 2;
      const x = Math.cos(angle) * SPAWN_RADIUS * (order.length === 1 ? 0 : 1);
      const z = Math.sin(angle) * SPAWN_RADIUS * (order.length === 1 ? 0 : 1);
      const yaw = yawToward(-x, -z);
      this.#fighters.set(id, {
        id,
        body: createAvatarBody({ x, z, facing: yaw + Math.PI }),
        alive: true,
        cooldown: 0,
        bubbleLeft: 0,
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
      arena: describeArena(),
      warnMs: RULES.warnS * 1000,
      bubble: {
        radius: RULES.bubble.radius,
        durationMs: RULES.bubble.durationS * 1000,
        cooldownMs: RULES.bubble.cooldownS * 1000,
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
    const alive = [...this.#fighters.values()].filter((fighter) => fighter.alive);

    if (running) {
      this.#elapsed += dt;
      this.#scheduleMeteors(dt, alive);
      this.#resolveMeteors(dt, alive, eliminations);
    }

    for (const fighter of alive) {
      if (!fighter.alive) continue;
      fighter.cooldown = Math.max(0, fighter.cooldown - dt);
      fighter.bubbleLeft = Math.max(0, fighter.bubbleLeft - dt);
      this.#updateStun(fighter, dt);
      fighter.body.facing = fighter.yaw + Math.PI;
      if (fighter.stun === 0) fighter.body.input = this.#worldInput(fighter);
      const wantsBubble = consumeAction(fighter.body);
      if (wantsBubble && running && fighter.cooldown === 0 && fighter.stun === 0 && !fighter.body.falling) {
        this.#raiseBubble(fighter, alive);
      }
    }

    const standing = alive.filter((fighter) => fighter.alive);
    const bodies = standing.map((fighter) => fighter.body);
    const supported = (x, z) => isSupportedBy(this.#plates, x, z);
    this.#reverseOrder = !this.#reverseOrder;
    for (const fighter of this.#reverseOrder ? standing.toReversed() : standing) {
      const { jumped } = stepBody(fighter.body, dt, supported, bodies);
      fighter.body.facing = fighter.yaw + Math.PI;
      if (jumped) this.#events.push({ type: 'jump', playerId: fighter.id });
    }

    for (const fighter of standing) {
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
    return [...this.#fighters.values()].map(({ id, body, alive, cooldown, stun, pitch, bubbleLeft }) => ({
      id,
      x: round(body.x),
      y: round(body.y),
      z: round(body.z),
      ry: round(body.facing),
      pitch: round(pitch),
      alive,
      grounded: body.grounded,
      cooldown: round(clamp(cooldown / RULES.bubble.cooldownS, 0, 1)),
      bubble: round(clamp(bubbleLeft / RULES.bubble.durationS, 0, 1)),
      stun: round(clamp(stun / RULES.blast.stunS, 0, 1)),
    }));
  }

  getGameState() {
    return {
      level: this.#level(),
      plates: encodePlates(this.#plates),
      meteors: this.#meteors.map((meteor) => ({
        id: meteor.id,
        x: round(meteor.x),
        z: round(meteor.z),
        radius: round(meteor.radius),
        leftMs: Math.max(0, Math.round(meteor.left * 1000)),
      })),
    };
  }

  #level() {
    return Math.min(RULES.maxLevel, Math.floor(this.#elapsed / RULES.levelS));
  }

  #scheduleMeteors(dt, alive) {
    this.#nextStrike -= dt;
    if (this.#nextStrike > 0) return;
    const level = this.#level();
    const count = 1 + Math.floor(level / 3);
    const radius = Math.min(RULES.maxRadius, RULES.baseRadius + RULES.radiusPerLevel * level);
    for (let index = 0; index < count; index += 1) {
      const target = this.#pickTarget(alive);
      const meteor = { id: this.#nextMeteorId, x: target.x, z: target.z, radius, left: RULES.warnS };
      this.#nextMeteorId += 1;
      this.#meteors.push(meteor);
      this.#events.push({
        type: 'meteorWarn',
        id: meteor.id,
        x: round(meteor.x),
        z: round(meteor.z),
        radius: round(radius),
        ms: RULES.warnS * 1000,
      });
    }
    this.#nextStrike += Math.max(0.6, 2.2 - 0.22 * level);
  }

  // Une cible sur une plaque en place, ou à proximité d'un joueur encore debout.
  #pickTarget(alive) {
    const jitter = () => (Math.random() - 0.5) * PLATE_SIZE;
    const standing = alive.filter((fighter) => fighter.alive && !fighter.body.falling);
    if (standing.length > 0 && Math.random() >= RULES.plateTargetChance) {
      const victim = standing[Math.floor(Math.random() * standing.length)];
      return { x: victim.body.x + jitter() * 1.5, z: victim.body.z + jitter() * 1.5 };
    }
    const existing = plateList().filter((plate) => this.#plates[plate.index] === 1);
    if (existing.length === 0) return { x: 0, z: 0 };
    const plate = existing[Math.floor(Math.random() * existing.length)];
    const center = plateCenter(plate.index);
    return { x: center.x + jitter(), z: center.z + jitter() };
  }

  #resolveMeteors(dt, alive, eliminations) {
    const remaining = [];
    for (const meteor of this.#meteors) {
      meteor.left -= dt;
      if (meteor.left > 0) {
        remaining.push(meteor);
      } else {
        this.#impact(meteor, alive, eliminations);
      }
    }
    this.#meteors = remaining;
  }

  #impact(meteor, alive, eliminations) {
    const spec = RULES.blast;
    const core = meteor.radius * RULES.coreRatio;

    for (const fighter of alive) {
      if (!fighter.alive || fighter.body.falling) continue;
      const dx = fighter.body.x - meteor.x;
      const dz = fighter.body.z - meteor.z;
      const distance = Math.hypot(dx, dz);
      if (distance > meteor.radius || fighter.body.y > 2.5) continue;

      if (distance <= core) {
        fighter.alive = false;
        eliminations.push({ playerId: fighter.id, by: null, cause: 'meteor' });
        continue;
      }
      // La bulle déflecteur absorbe le souffle, pas le cœur de l'explosion.
      if (fighter.bubbleLeft > 0) continue;
      const falloff = 1 - (distance - core) / (meteor.radius - core);
      const strength = spec.minStrength + (spec.strength - spec.minStrength) * falloff;
      fighter.body.knockX = (dx / distance) * strength;
      fighter.body.knockZ = (dz / distance) * strength;
      fighter.body.vy = Math.max(fighter.body.vy, 3);
      fighter.body.grounded = false;
      fighter.body.input = { ...NEUTRAL_INPUT };
      fighter.body.jumpBuffer = 0;
      fighter.body.actionQueued = false;
      fighter.stun = spec.stunS;
    }

    // Les plaques dont le centre est à moins de rayon + 1 disparaissent pour de bon.
    const destroyed = [];
    for (const plate of plateList()) {
      if (this.#plates[plate.index] === 0) continue;
      if (Math.hypot(plate.x - meteor.x, plate.z - meteor.z) <= meteor.radius + 1) {
        this.#plates[plate.index] = 0;
        destroyed.push(plate.index);
      }
    }
    this.#events.push({
      type: 'meteorImpact',
      id: meteor.id,
      x: round(meteor.x),
      z: round(meteor.z),
      radius: round(meteor.radius),
      tiles: destroyed,
    });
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

  // La bulle protège du souffle pendant 1 s et repousse les adversaires proches.
  #raiseBubble(owner, alive) {
    const spec = RULES.bubble;
    owner.cooldown = spec.cooldownS;
    owner.bubbleLeft = spec.durationS;
    for (const target of alive) {
      if (target === owner || !target.alive || target.body.falling) continue;
      const dx = target.body.x - owner.body.x;
      const dz = target.body.z - owner.body.z;
      const distance = Math.hypot(dx, dz);
      if (distance > spec.radius || Math.abs(target.body.y - owner.body.y) > 2.5) continue;
      const nx = distance < 1e-4 ? Math.sin(owner.body.facing) : dx / distance;
      const nz = distance < 1e-4 ? Math.cos(owner.body.facing) : dz / distance;
      target.body.knockX = nx * spec.strength;
      target.body.knockZ = nz * spec.strength;
      target.body.vy = Math.max(target.body.vy, spec.lift);
      target.body.grounded = false;
      target.body.input = { ...NEUTRAL_INPUT };
      target.body.jumpBuffer = 0;
      target.body.actionQueued = false;
      target.stun = spec.stunS;
      target.pushedBy = owner.id;
      target.creditLeft = RULES.blast.creditS;
      target.recovery = 0;
    }
    this.#events.push({ type: 'bubble', playerId: owner.id });
  }

  // Le crédit d'une répulsion expire après un délai, ou dès que la cible s'est rétablie.
  #updateCredit(fighter, dt) {
    if (!fighter.pushedBy || fighter.body.falling) return;
    fighter.creditLeft -= dt;
    fighter.recovery = fighter.body.grounded ? fighter.recovery + dt : 0;
    if (fighter.creditLeft <= 0 || fighter.recovery >= RULES.blast.recoveryS) {
      fighter.pushedBy = null;
    }
  }
}

export default Object.freeze({
  id: 'meteor-rain',
  name: 'Pluie de Météores',
  durationMs: 90_000,
  rules: Object.freeze([
    'Plateforme circulaire en plaques, en vue subjective. ZQSD ou flèches pour bouger, Espace pour sauter.',
    'Des cercles rouges annoncent chaque météore 2 s avant l’impact. Au centre du cercle, c’est la mort ; autour, le souffle vous projette. Les plaques touchées disparaissent pour toujours.',
    'E ou clic gauche : bulle déflectrice (1 s, 3,5 s de recharge). Elle absorbe le souffle et repousse les adversaires proches, mais pas le cœur de l’explosion.',
    'Toutes les 12 s, la pluie s’intensifie. Le dernier survivant l’emporte ; à égalité, le plus grand nombre d’éliminations passe devant.',
  ]),
  create(playerIds) {
    return new MeteorRound(playerIds);
  },
});
