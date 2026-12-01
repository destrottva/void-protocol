// Pilote des bots de « Bombardement Orbital ». Il ne lit que l'état diffusé aux joueurs
// (game:state) et le décor de la manche, et ne produit que des entrées de joueur : la manche
// lui applique les mêmes déplacements, charges et recharges qu'à un humain.

import { aimDirection, boundsAt, placePlatform, toLocal, turn } from './OrbitalArena.js';
import {
  ORB,
  advanceOrb,
  cylinderContact,
  sceneryContact,
  solveAim,
  throwSpeed,
} from './OrbitalBallistics.js';
import { RULES, SHIELD } from './OrbitalBombardment.js';
import { BODY } from './shared/boxPhysics.js';

// Déplacement latéral : un nouveau point visé sur la plateforme à ce rythme (secondes).
const STRAFE_S = Object.freeze([0.5, 1.4]);
const JUMP_S = Object.freeze([1.2, 3]);
// Les points visés restent derrière les murets.
const FRONT_LIMIT = -1;
const ARRIVED = 0.2;
// Anticipation des orbes adverses.
const HORIZON_S = 1;
const PREDICTION_STEP_S = 1 / 30;
const THREAT_RADIUS = 0.95;
const REACTION_S = Object.freeze([0.2, 0.35]);
// Réponses à une orbe menaçante : bouclier, esquive, sinon rien.
const SHIELD_CHANCE = 0.45;
const DODGE_CHANCE = 0.35;
// Le bot vise tantôt la parade parfaite, tantôt la parade anticipée : avance prise par le
// bouclier sur l'impact dans chaque cas. S'il est trop tard pour anticiper, il reste sans
// réaction : les tirs rapprochés sont ainsi plus durs à parer.
const PERFECT_INTENT = 0.25;
const PERFECT_LEAD_S = Object.freeze([0.03, 0.2]);
const EARLY_LEAD_S = Object.freeze([0.32, 0.48]);
const DODGE_AFTER_S = 0.15;
// Hauteur sous laquelle une orbe peut être sautée, et avance du saut sur l'impact.
const JUMPABLE_HEIGHT = 1.2;
const JUMP_LEAD_S = 0.28;
// Attaque.
const ATTACK_S = Object.freeze([0.8, 2.2]);
const SUPER_CHANCE = 0.25;
const SUPER_HOLD_S = RULES.chargeS + 0.08;
const QUICK_HOLD_S = Object.freeze([0.1, 0.6]);
// Un tir qui reste impossible à placer part quand même après ce délai supplémentaire.
const PATIENCE_S = 1.2;
const AIM_ERROR = (3 * Math.PI) / 180;
const AIM_TOLERANCE = 0.015;
const TURN_RATE = 4;
// Hauteur visée, au-dessus des murets, et part du mouvement de la cible anticipée.
const AIM_HEIGHT = 1.4;
const LEAD = 0.6;

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const wrapAngle = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));

class OrbitalPilot {
  #id;
  #setup;
  #platform;
  // Plateformes à leur position du moment (le cercle se resserre).
  #platforms;
  #index;
  #random;
  #elapsed = 0;
  #yaw;
  #pitch = 0;
  #strafe = null;
  #strafeTimer = 0;
  #jumpTimer;
  // Décision prise pour chaque orbe en vol : indice de l'orbe -> décision.
  #defences = new Map();
  #attackTimer;
  // Tir en préparation : { target, hold, held, yawError, pitchError }.
  #attack = null;
  // Positions précédentes des adversaires, pour estimer leur vitesse.
  #previous = new Map();

  constructor({ playerId, setup, random = Math.random }) {
    this.#id = playerId;
    this.#setup = setup;
    this.#index = setup.platforms.findIndex((platform) => platform.owner === playerId);
    this.#platform = { ...setup.platforms[this.#index] };
    this.#platforms = setup.platforms.map((platform) => ({ ...platform }));
    this.#random = random;
    this.#yaw = this.#platform?.angle ?? 0;
    this.#jumpTimer = this.#between(JUMP_S);
    this.#attackTimer = this.#between(ATTACK_S);
  }

  think(state, dt) {
    const self = state.players.find((player) => player.id === this.#id);
    const input = {
      x: 0,
      z: 0,
      jump: false,
      action: false,
      shield: false,
      cancel: false,
      yaw: this.#yaw,
      pitch: this.#pitch,
    };
    if (!self?.alive) return input;
    this.#elapsed += dt;
    this.#follow(state.game);

    const velocities = this.#readVelocities(state.players, dt);
    const defence = this.#defend(self, state.game);
    if (defence.shield) {
      input.shield = true;
      this.#attack = null;
    }
    if (defence.jump) input.jump = true;

    const aim = this.#attackStep(self, state, velocities, defence, dt);
    input.action = aim.action;

    // Priorité du regard : l'orbe à parer, puis la cible, puis le centre de l'arène.
    const look = defence.look ?? aim.look ?? { yaw: this.#platform.angle, pitch: 0 };
    this.#turnTowards(look, dt);
    input.yaw = this.#yaw;
    input.pitch = this.#pitch;

    if (this.#jumpTimer > 0) this.#jumpTimer -= dt;
    else {
      this.#jumpTimer = this.#between(JUMP_S);
      input.jump = true;
    }
    const move = defence.move ?? this.#wander(self, dt);
    const relative = turn(turn(move, this.#platform.angle), -this.#yaw);
    input.x = relative.x;
    input.z = relative.z;
    return input;
  }

  // Replace les plateformes sur le cercle du moment.
  #follow(game) {
    for (const platform of this.#platforms) placePlatform(platform, game.radius);
    placePlatform(this.#platform, game.radius);
  }

  #between([min, max]) {
    return min + this.#random() * (max - min);
  }

  #turnTowards({ yaw, pitch }, dt) {
    const limit = TURN_RATE * dt;
    this.#yaw = wrapAngle(this.#yaw + clamp(wrapAngle(yaw - this.#yaw), -limit, limit));
    this.#pitch = clamp(this.#pitch + clamp(pitch - this.#pitch, -limit, limit), -1.5, 1.5);
  }

  #readVelocities(players, dt) {
    const velocities = new Map();
    for (const { id, x, z } of players) {
      const before = this.#previous.get(id);
      velocities.set(id, {
        x: before ? (x - before.x) / dt : 0,
        y: 0,
        z: before ? (z - before.z) / dt : 0,
      });
      this.#previous.set(id, { x, z });
    }
    return velocities;
  }

  #scenery(game) {
    return {
      platforms: this.#platforms,
      shape: this.#setup.shape,
      disk: game.disk * this.#setup.shape.diskRadius,
      covers: this.#setup.covers,
      isStanding: (cover) => game.covers[cover] > 0,
    };
  }

  // Instant et point où une orbe atteindra le bot s'il ne bouge pas, ou null. Le décor n'est
  // examiné que si la trajectoire passe par le bot.
  #predict(orb, self, game) {
    const body = {
      x: self.x,
      z: self.z,
      y0: self.y - ORB.radius,
      y1: self.y + BODY.standingHeight + ORB.radius,
      radius: THREAT_RADIUS,
    };
    const path = [orb];
    let hit = null;
    while (hit === null && path.length <= HORIZON_S / PREDICTION_STEP_S) {
      const next = advanceOrb(path.at(-1), PREDICTION_STEP_S);
      hit = cylinderContact(path.at(-1), next, body);
      path.push(next);
    }
    if (hit === null) return null;

    const scenery = this.#scenery(game);
    const last = path.length - 2;
    for (let step = 0; step <= last; step += 1) {
      const wall = sceneryContact(path[step], path[step + 1], scenery);
      if (wall && (step < last || wall.fraction <= hit)) return null;
    }
    const from = path[last];
    const to = path[last + 1];
    return {
      time: PREDICTION_STEP_S * (last + hit),
      height: from.y + (to.y - from.y) * hit - self.y,
      point: { x: from.x + (to.x - from.x) * hit, z: from.z + (to.z - from.z) * hit },
    };
  }

  // Réaction aux orbes adverses : une seule décision par vol, après un temps de réaction.
  #defend(self, game) {
    const incoming = game.orbs.filter((orb) => orb.state === 'flying' && orb.thrower !== this.#id);
    for (const id of this.#defences.keys()) {
      if (!incoming.some((orb) => orb.id === id)) this.#defences.delete(id);
    }

    const result = { shield: false, jump: false, move: null, look: null };
    let urgency = Infinity;
    for (const orb of incoming) {
      const threat = this.#predict(orb, self, game);
      let decision = this.#defences.get(orb.id);
      if (!decision) {
        if (!threat) continue;
        decision = { reactAt: this.#elapsed + this.#between(REACTION_S), choice: null };
        this.#defences.set(orb.id, decision);
      }
      if (this.#elapsed < decision.reactAt) continue;
      if (!decision.choice) this.#decide(decision, self, orb, threat);

      if (decision.choice === 'shield' && !decision.done && threat) {
        if (threat.time < urgency) {
          urgency = threat.time;
          result.look = this.#lookAt(self, orb);
        }
        if (threat.time <= decision.lead && self.cooldown === 0) {
          result.shield = true;
          decision.done = true;
        }
      } else if (decision.choice === 'shield' && decision.done && self.shield > 0) {
        result.look = this.#lookAt(self, orb);
      } else if (decision.choice === 'dodge') {
        if (threat) decision.until = this.#elapsed + threat.time + DODGE_AFTER_S;
        if (this.#elapsed < decision.until) result.move = decision.move;
        if (decision.jump && !decision.done && threat && threat.time <= JUMP_LEAD_S) {
          result.jump = true;
          decision.done = true;
        }
      }
    }
    return result;
  }

  #decide(decision, self, orb, threat) {
    const roll = this.#random();
    if (!threat) {
      decision.choice = 'none';
    } else if (roll < SHIELD_CHANCE && self.cooldown === 0) {
      const perfect = this.#random() < PERFECT_INTENT;
      decision.choice = perfect || threat.time >= EARLY_LEAD_S[0] ? 'shield' : 'none';
      decision.lead = this.#between(perfect ? PERFECT_LEAD_S : EARLY_LEAD_S);
    } else if (roll < SHIELD_CHANCE + DODGE_CHANCE) {
      decision.choice = 'dodge';
      decision.until = this.#elapsed + threat.time + DODGE_AFTER_S;
      decision.jump = threat.height < JUMPABLE_HEIGHT && this.#random() < 0.5;
      decision.move = decision.jump ? null : this.#sidestep(self, orb, threat);
    } else {
      decision.choice = 'none';
    }
  }

  // Pas de côté (repère de la plateforme), à l'opposé du point d'impact prévu.
  #sidestep(self, orb, threat) {
    const velocity = turn({ x: orb.vx, z: orb.vz }, -this.#platform.angle);
    const length = Math.hypot(velocity.x, velocity.z) || 1;
    let side = { x: -velocity.z / length, z: velocity.x / length };
    const position = toLocal(this.#platform, self);
    const impact = toLocal(this.#platform, { ...threat.point, y: 0 });
    if (side.x * (position.x - impact.x) + side.z * (position.z - impact.z) < 0) {
      side = { x: -side.x, z: -side.z };
    }
    // Sans place de ce côté, l'autre.
    const bounds = boundsAt(this.#setup.shape);
    if (Math.abs(position.x + side.x * 1.5) > bounds.maxX) side = { x: -side.x, z: -side.z };
    return side;
  }

  #eye(self) {
    return { x: self.x, y: self.y + BODY.standingEye, z: self.z };
  }

  #lookAt(self, point) {
    const eye = this.#eye(self);
    const x = point.x - eye.x;
    const z = point.z - eye.z;
    return { yaw: Math.atan2(-x, -z), pitch: Math.atan2(point.y - eye.y, Math.hypot(x, z)) };
  }

  // Vrai quand un tir partant dans cette direction heurterait un muret du bot.
  #hitsOwnCover(self, look, speed, game) {
    const scenery = this.#scenery(game);
    const aim = aimDirection(look.yaw, look.pitch);
    let orb = {
      ...this.#eye(self),
      vx: aim.x * speed,
      vy: aim.y * speed,
      vz: aim.z * speed,
    };
    // Les murets du bot sont à quelques unités : les premiers instants du vol suffisent.
    for (let step = 0; step < 6; step += 1) {
      const next = advanceOrb(orb, PREDICTION_STEP_S);
      const wall = sceneryContact(orb, next, scenery);
      if (wall) return wall.surface === 'cover' && Math.floor(wall.cover / 2) === this.#index;
      orb = next;
    }
    return false;
  }

  #pickTarget(players) {
    const opponents = players.filter((player) => player.id !== this.#id && player.alive);
    const exposed = opponents.filter((player) => !player.invulnerable);
    const choices = exposed.length > 0 ? exposed : opponents;
    return choices[Math.floor(this.#random() * choices.length)]?.id ?? null;
  }

  // Prépare et déclenche les tirs. Renvoie { action, look }.
  #attackStep(self, state, velocities, defence, dt) {
    const idle = { action: false, look: null };
    const armed = self.ownOrb || self.capturedFrom !== null;
    if (!armed || self.shield > 0 || defence.shield) {
      this.#attack = null;
      return idle;
    }
    if (!this.#attack) {
      this.#attackTimer -= dt;
      if (this.#attackTimer > 0) return idle;
      const target = this.#pickTarget(state.players);
      if (target === null) return idle;
      const hold = this.#random() < SUPER_CHANCE ? SUPER_HOLD_S : this.#between(QUICK_HOLD_S);
      this.#attack = {
        target,
        hold,
        held: 0,
        yawError: this.#between([-AIM_ERROR, AIM_ERROR]),
        pitchError: this.#between([-AIM_ERROR, AIM_ERROR]),
      };
    }

    const attack = this.#attack;
    const target = state.players.find((player) => player.id === attack.target);
    if (!target?.alive) {
      attack.target = this.#pickTarget(state.players);
      return { action: attack.held > 0, look: null };
    }
    // La vitesse du tir dépend de la charge qu'il aura au relâchement.
    const speed = throwSpeed(Math.min(1, Math.max(attack.hold, attack.held) / RULES.chargeS));
    const velocity = velocities.get(target.id);
    // Une cible qui saute sera retombée : la hauteur visée est mesurée depuis le plancher.
    const solution = solveAim(
      this.#eye(self),
      { x: target.x, y: AIM_HEIGHT, z: target.z },
      { x: velocity.x * LEAD, y: 0, z: velocity.z * LEAD },
      speed,
    );
    const look = {
      yaw: solution.yaw + attack.yawError,
      pitch: solution.pitch + attack.pitchError,
    };

    attack.held += dt;
    if (attack.held < attack.hold) return { action: true, look };
    // Tant que le regard suit une orbe à parer, le tir attend.
    const aligned =
      !defence.look &&
      Math.abs(wrapAngle(look.yaw - this.#yaw)) < AIM_TOLERANCE &&
      Math.abs(look.pitch - this.#pitch) < AIM_TOLERANCE;
    const blocked = this.#hitsOwnCover(self, look, speed, state.game);
    if (blocked) this.#strafe = { x: 0, z: this.#strafe?.z ?? 0 };
    if ((!aligned || blocked) && attack.held < attack.hold + PATIENCE_S) {
      return { action: true, look };
    }
    this.#attack = null;
    this.#attackTimer = this.#between(ATTACK_S);
    return { action: false, look };
  }

  // Déplacement habituel : de point en point sur la plateforme (repère de la plateforme).
  #wander(self, dt) {
    const bounds = boundsAt(this.#setup.shape);
    this.#strafeTimer -= dt;
    if (!this.#strafe || this.#strafeTimer <= 0) {
      this.#strafeTimer = this.#between(STRAFE_S);
      this.#strafe = {
        x: this.#between([bounds.minX, bounds.maxX]),
        z: this.#between([Math.max(bounds.minZ, FRONT_LIMIT), bounds.maxZ]),
      };
    }
    const position = toLocal(this.#platform, self);
    const x = clamp(this.#strafe.x, bounds.minX, bounds.maxX) - position.x;
    const z = clamp(this.#strafe.z, bounds.minZ, bounds.maxZ) - position.z;
    const distance = Math.hypot(x, z);
    return distance < ARRIVED ? { x: 0, z: 0 } : { x: x / distance, z: z / distance };
  }
}

export function createPilot(options) {
  return new OrbitalPilot(options);
}
