// Pilote des bots de « Balayage Laser ». Il ne lit que l'état diffusé aux joueurs et le
// décor de la manche. Pour chaque faisceau, il calcule la date où il atteindra son angle, puis
// saute (faisceau bas) ou glisse (faisceau haut) au bon moment, avec une petite marge
// d'erreur propre à chaque bot. Il quitte les dalles qui vont s'électrifier.

import { clamp, normalize, wrapAngle, worldToView, yawToward } from './shared/fpsMath.js';

const TWO_PI = Math.PI * 2;
const TURN_RATE = 8;
// Un saut franchit un faisceau bas s'il est lancé environ 0,37 s avant son passage ; une
// glissade passe sous un faisceau haut si elle commence environ 0,3 s avant.
const JUMP_LEAD_S = 0.37;
const SLIDE_LEAD_S = 0.3;
const LOOKAHEAD_S = 0.6;
const MISTAKE_CHANCE = 0.06;
const WANDER_S = Object.freeze([1.5, 3]);
const ARRIVED = 1;

const between = (random, [low, high]) => low + random() * (high - low);

class LaserPilot {
  #id;
  #arena;
  #random;
  #yaw;
  // Défaut propre au bot : écart de chronométrage (s) et rayon de promenade préféré.
  #timingBias;
  #preferredRadius;
  #goal = null;
  #replan = 0;
  #jumpPulse = false;
  #actionPulse = false;
  // Faisceaux déjà traités (ou volontairement ratés) : « phase:index:tour ».
  #handled = new Set();

  constructor({ playerId, setup, random = Math.random }) {
    this.#id = playerId;
    this.#arena = setup.arena;
    this.#random = random;
    this.#yaw = setup.spawns.find((spawn) => spawn.id === playerId)?.yaw ?? 0;
    this.#timingBias = (random() - 0.5) * 0.1;
    this.#preferredRadius = 8 + random() * 7;
  }

  think(state, dt) {
    const self = state.players.find((player) => player.id === this.#id);
    const idle = { x: 0, z: 0, jump: false, action: false, yaw: this.#yaw, pitch: 0 };
    if (!self?.alive) return idle;

    this.#replan -= dt;
    const game = state.game;
    const tiles = game?.tiles ?? '';
    const radial = this.#radialHeading(self);
    let heading = this.#wander(self, tiles);
    let jump = false;
    let action = false;

    const threat = game?.active ? this.#nextThreat(self, game) : null;
    if (threat && threat.kind === 'low' && self.grounded && threat.time <= JUMP_LEAD_S + this.#timingBias) {
      if (this.#decide(threat)) jump = true;
    } else if (
      threat &&
      threat.kind === 'high' &&
      self.grounded &&
      self.cooldown === 0 &&
      threat.time <= SLIDE_LEAD_S + 0.1 + this.#timingBias
    ) {
      if (this.#decide(threat)) {
        action = true;
        // La glissade garde l'angle polaire : elle suit le rayon, vers l'intérieur ou l'extérieur.
        heading = radial;
      }
    }
    if (self.sliding) heading = radial;

    const pulseJump = jump && !this.#jumpPulse;
    const pulseAction = action && !this.#actionPulse;
    this.#jumpPulse = jump;
    this.#actionPulse = action;

    if (heading.x !== 0 || heading.z !== 0) {
      const rate = TURN_RATE * dt;
      const wanted = yawToward(heading.x, heading.z);
      this.#yaw = wrapAngle(this.#yaw + clamp(wrapAngle(wanted - this.#yaw), -rate, rate));
    }
    const view = worldToView(heading, this.#yaw);
    return {
      x: clamp(view.x, -1, 1),
      z: clamp(view.z, -1, 1),
      jump: pulseJump,
      action: pulseAction,
      yaw: this.#yaw,
      pitch: 0,
    };
  }

  // Une décision par faisceau : parfois, le bot se trompe.
  #decide(threat) {
    if (this.#handled.has(threat.key)) return false;
    this.#handled.add(threat.key);
    if (this.#handled.size > 64) this.#handled.clear();
    return this.#random() >= MISTAKE_CHANCE;
  }

  // Le faisceau qui atteindra le bot le premier, avec le temps restant.
  #nextThreat(self, game) {
    const polar = Math.atan2(self.z, self.x);
    let best = null;
    for (let index = 0; index < game.beams.length; index += 1) {
      const beam = game.beams[index];
      const angle = game.angle + beam.offset;
      // Écart à parcourir par le faisceau, dans son sens de rotation, entre 0 et 2π.
      let gap = wrapAngle(polar - angle) * game.dir;
      if (gap < 0) gap += TWO_PI;
      const time = gap / Math.max(game.speed, 0.01);
      // Passé le changement de phase, l'allure change : la prévision n'est plus fiable.
      if (time > LOOKAHEAD_S || time * 1000 > game.phaseLeftMs) continue;
      if (!best || time < best.time) {
        best = { kind: beam.kind, time, key: `${game.phase}:${index}:${Math.round(game.angle / TWO_PI)}` };
      }
    }
    return best;
  }

  #radialHeading(self) {
    const distance = Math.hypot(self.x, self.z);
    const towardCenter = normalize(-self.x, -self.z);
    const inward = distance > 10;
    if (inward) return towardCenter;
    return { x: -towardCenter.x, z: -towardCenter.z };
  }

  #tileIndex(x, z) {
    const { rings, sectors, inner, outer } = this.#arena.tiles;
    const distance = Math.hypot(x, z);
    if (distance < inner || distance >= outer) return -1;
    const width = (outer - inner) / rings;
    const ring = Math.min(rings - 1, Math.floor((distance - inner) / width));
    const angle = (Math.atan2(z, x) + TWO_PI) % TWO_PI;
    const sector = Math.min(sectors - 1, Math.floor(angle / (TWO_PI / sectors)));
    return ring * sectors + sector;
  }

  #isSafe(x, z, tiles) {
    const index = this.#tileIndex(x, z);
    return index < 0 || tiles[index] === '.' || tiles[index] === undefined;
  }

  // Promenade autour du pilier ; une dalle en alerte ou électrifiée se quitte aussitôt.
  #wander(self, tiles) {
    const standingOnDanger = !this.#isSafe(self.x, self.z, tiles);
    const goalDanger = this.#goal && !this.#isSafe(this.#goal.x, this.#goal.z, tiles);
    if (!this.#goal || this.#replan <= 0 || goalDanger || standingOnDanger) {
      this.#goal = this.#pickGoal(self, tiles, standingOnDanger || goalDanger);
      this.#replan = between(this.#random, WANDER_S);
    }
    const dx = this.#goal.x - self.x;
    const dz = this.#goal.z - self.z;
    if (Math.hypot(dx, dz) < ARRIVED) {
      this.#replan = Math.min(this.#replan, 0.2);
      return { x: 0, z: 0 };
    }
    return normalize(dx, dz);
  }

  #pickGoal(self, tiles, urgent) {
    const limit = this.#arena.radius - 1.5;
    const candidates = [];
    for (let attempt = 0; attempt < 14; attempt += 1) {
      const angle = this.#random() * TWO_PI;
      const radius = clamp(this.#preferredRadius + (this.#random() - 0.5) * 6, 4, limit);
      const point = { x: Math.cos(angle) * radius, z: Math.sin(angle) * radius };
      if (!this.#isSafe(point.x, point.z, tiles)) continue;
      const travel = Math.hypot(point.x - self.x, point.z - self.z);
      candidates.push({ point, travel });
    }
    if (candidates.length === 0) return { x: self.x, z: self.z };
    // En urgence, la sortie la plus proche ; sinon une destination plutôt proche et au hasard.
    candidates.sort((a, b) => a.travel - b.travel);
    const pool = urgent ? candidates.slice(0, 1) : candidates.slice(0, Math.min(5, candidates.length));
    return pool[Math.floor(this.#random() * pool.length)].point;
  }
}

export function createPilot(options) {
  return new LaserPilot(options);
}
