// Pilote des bots de « Zone de Quarantaine ». Il ne lit que l'état diffusé aux joueurs et le
// décor de la manche. Le bot rejoint en permanence le centre mobile du dôme, saute les murets
// qui le bloquent, et déclenche l'onde répulsive quand un adversaire proche du bord du dôme
// se trouve devant lui.

import { clamp, normalize, wrapAngle, worldToView, yawToward } from './shared/fpsMath.js';

const TURN_RATE = 7;
const AIM_TURN_RATE = 11;
const WAVE_RANGE_FACTOR = 0.9;
const AIM_TOLERANCE = 0.28;
const REACTION_S = Object.freeze([0.3, 0.6]);
const STUCK_CHECK_S = 0.5;
const STUCK_DISTANCE = 0.4;
const UNSTICK_S = 0.5;
// Un bot se tient à une fraction du rayon du dôme, pour ne pas tous se superposer.
const HOLD_FRACTION = Object.freeze([0.1, 0.55]);

const between = (random, [low, high]) => low + random() * (high - low);

class QuarantinePilot {
  #id;
  #waveRange;
  #random;
  #yaw;
  // Position de repos propre au bot, dans le repère du dôme.
  #holdAngle;
  #holdFraction;
  #reaction = 0;
  #actionPulse = false;
  #stuckTimer = 0;
  #stuckFrom = null;
  #unstick = 0;
  #unstickSign = 1;

  constructor({ playerId, setup, random = Math.random }) {
    this.#id = playerId;
    this.#waveRange = setup.wave.range;
    this.#random = random;
    this.#yaw = setup.spawns.find((spawn) => spawn.id === playerId)?.yaw ?? 0;
    this.#holdAngle = random() * Math.PI * 2;
    this.#holdFraction = between(random, HOLD_FRACTION);
  }

  think(state, dt) {
    const self = state.players.find((player) => player.id === this.#id);
    const idle = { x: 0, z: 0, jump: false, action: false, yaw: this.#yaw, pitch: 0 };
    const dome = state.game;
    if (!self?.alive || !dome) return idle;

    const hold = {
      x: dome.x + Math.cos(this.#holdAngle) * dome.radius * this.#holdFraction,
      z: dome.z + Math.sin(this.#holdAngle) * dome.radius * this.#holdFraction,
    };
    const toHold = { x: hold.x - self.x, z: hold.z - self.z };
    const outside = !self.inDome;
    // Dehors, ou loin de sa place : en route. Une fois arrivé, il reste en place.
    let heading = Math.hypot(toHold.x, toHold.z) > 1 ? normalize(toHold.x, toHold.z) : { x: 0, z: 0 };

    const target = outside ? null : this.#waveTarget(self, state.players, dome);
    let aimYaw = null;
    let wantsWave = false;
    if (target) {
      aimYaw = yawToward(target.x - self.x, target.z - self.z);
      const aligned = Math.abs(wrapAngle(aimYaw - this.#yaw)) < AIM_TOLERANCE;
      this.#reaction += dt;
      wantsWave = aligned && self.cooldown === 0 && this.#reaction >= between(this.#random, REACTION_S);
    } else {
      this.#reaction = 0;
    }

    const blocked = this.#checkStuck(self, heading, dt);
    const jump = blocked.jump;
    heading = blocked.heading;

    const desiredYaw = aimYaw ?? (heading.x !== 0 || heading.z !== 0 ? yawToward(heading.x, heading.z) : this.#yaw);
    const rate = (aimYaw === null ? TURN_RATE : AIM_TURN_RATE) * dt;
    this.#yaw = wrapAngle(this.#yaw + clamp(wrapAngle(desiredYaw - this.#yaw), -rate, rate));

    const view = worldToView(heading, this.#yaw);
    const action = wantsWave && !this.#actionPulse;
    this.#actionPulse = wantsWave;
    if (action) this.#reaction = 0;
    return {
      x: clamp(view.x, -1, 1),
      z: clamp(view.z, -1, 1),
      jump,
      action,
      yaw: this.#yaw,
      pitch: 0,
    };
  }

  // L'adversaire à repousser : à portée, et plus près du bord du dôme que du centre.
  #waveTarget(self, players, dome) {
    let best = null;
    let bestScore = -Infinity;
    for (const other of players) {
      if (other.id === this.#id || !other.alive) continue;
      const distance = Math.hypot(other.x - self.x, other.z - self.z);
      if (distance > this.#waveRange * WAVE_RANGE_FACTOR || distance < 0.3) continue;
      const fromCenter = Math.hypot(other.x - dome.x, other.z - dome.z);
      if (fromCenter < dome.radius * 0.45) continue;
      // Un adversaire déjà dehors n'a plus besoin d'être poussé vers l'extérieur.
      const score = fromCenter - distance * 0.5;
      if (score > bestScore) {
        best = other;
        bestScore = score;
      }
    }
    return best;
  }

  // Bloqué contre un obstacle : saut, puis détour latéral.
  #checkStuck(self, heading, dt) {
    if (this.#unstick > 0) {
      this.#unstick -= dt;
      return {
        jump: this.#unstick > UNSTICK_S - 0.1,
        heading: normalize(
          heading.x * 0.3 - heading.z * this.#unstickSign,
          heading.z * 0.3 + heading.x * this.#unstickSign,
        ),
      };
    }
    if (heading.x === 0 && heading.z === 0) {
      this.#stuckFrom = null;
      this.#stuckTimer = 0;
      return { jump: false, heading };
    }
    this.#stuckTimer += dt;
    this.#stuckFrom ??= { x: self.x, z: self.z };
    let jump = false;
    if (this.#stuckTimer >= STUCK_CHECK_S) {
      const moved = Math.hypot(self.x - this.#stuckFrom.x, self.z - this.#stuckFrom.z);
      if (moved < STUCK_DISTANCE) {
        this.#unstick = UNSTICK_S;
        this.#unstickSign = this.#random() < 0.5 ? 1 : -1;
        jump = true;
      }
      this.#stuckTimer = 0;
      this.#stuckFrom = null;
    }
    return { jump, heading };
  }
}

export function createPilot(options) {
  return new QuarantinePilot(options);
}
