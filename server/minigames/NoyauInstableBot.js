// Pilote des bots de « Noyau Instable ». Il ne lit que l'état diffusé aux joueurs et le décor
// de la manche, et ne produit que des entrées de joueur. Avec le Noyau, le bot fonce sur le
// survivant le plus proche et dashe à portée. Sans lui, il fuit le porteur en empruntant
// rampes et tremplins, et esquive d'un bond quand le porteur arrive.

import { clamp, normalize, wrapAngle, worldToView, yawToward } from './shared/fpsMath.js';

const HIGH_LEVEL = 2;
const TURN_RATE = 7;
const CHASE_TURN_RATE = 12;
const ARRIVED = 1.2;
const DASH_RANGE = 3.4;
const DASH_ALIGNMENT = 0.28;
const LEAP_RANGE = 4.4;
const LEAP_CHANCE = 0.2;
const REPLAN_S = Object.freeze([1.2, 2.4]);
const STUCK_CHECK_S = 0.6;
const STUCK_DISTANCE = 0.45;
const UNSTICK_S = 0.6;
const HIGH_SPOTS = Object.freeze([
  { x: -18, z: -8 },
  { x: -18, z: 8 },
  { x: 18, z: -8 },
  { x: 18, z: 8 },
  { x: -8, z: 0 },
  { x: 8, z: 0 },
]);
const LOW_SPOTS = Object.freeze([
  { x: -14, z: -14 },
  { x: 14, z: -14 },
  { x: -14, z: 14 },
  { x: 14, z: 14 },
  { x: 0, z: -16 },
  { x: 0, z: 16 },
  { x: -15, z: 0 },
  { x: 15, z: 0 },
]);

const between = (random, [low, high]) => low + random() * (high - low);

class CorePilot {
  #id;
  #ramps;
  #pads;
  #random;
  #yaw;
  #goal = null;
  #replan = 0;
  #pressed = false;
  #leapReaction = 0;
  #stuckTimer = 0;
  #stuckFrom = null;
  #unstick = 0;
  #unstickSign = 1;

  constructor({ playerId, setup, random = Math.random }) {
    this.#id = playerId;
    this.#ramps = setup.arena.ramps;
    this.#pads = setup.arena.pads;
    this.#random = random;
    this.#yaw = setup.spawns.find((spawn) => spawn.id === playerId)?.yaw ?? 0;
  }

  think(state, dt) {
    const self = state.players.find((player) => player.id === this.#id);
    const idle = { x: 0, z: 0, jump: false, action: false, yaw: this.#yaw, pitch: 0 };
    if (!self?.alive) return idle;

    const others = state.players.filter((player) => player.id !== this.#id && player.alive);
    const carrierId = state.game?.carrier ?? null;
    const carrying = carrierId === this.#id;
    const carrier = others.find((player) => player.id === carrierId) ?? null;

    this.#replan -= dt;
    let heading = { x: 0, z: 0 };
    let urgent = false;
    let wantsAction = false;
    let actionHeading = null;

    if (carrying) {
      const target = this.#nearestTarget(self, others);
      if (target) {
        const dx = target.x - self.x;
        const dz = target.z - self.z;
        const distance = Math.hypot(dx, dz);
        const sameLevel = Math.abs(target.y - self.y) < 1.5;
        const point = sameLevel
          ? { x: target.x, z: target.z }
          : this.#route(self, { x: target.x, z: target.z, high: target.y > HIGH_LEVEL });
        heading = normalize(point.x - self.x, point.z - self.z);
        urgent = true;
        const aim = yawToward(dx, dz);
        const aligned = Math.abs(wrapAngle(aim - this.#yaw)) < DASH_ALIGNMENT;
        wantsAction = sameLevel && distance < DASH_RANGE && aligned && self.cooldown === 0;
      }
    } else if (carrier) {
      const dx = self.x - carrier.x;
      const dz = self.z - carrier.z;
      const distance = Math.hypot(dx, dz);
      if (!this.#goal || this.#replan <= 0 || this.#reached(self)) {
        this.#goal = this.#chooseRefuge(self, carrier);
        this.#replan = between(this.#random, REPLAN_S);
      }
      const point = this.#route(self, this.#goal);
      heading = normalize(point.x - self.x, point.z - self.z);
      urgent = distance < LEAP_RANGE;

      // Le porteur approche : bond de côté, avec un temps de réaction.
      if (distance < LEAP_RANGE && self.cooldown === 0) {
        this.#leapReaction += dt;
        if (this.#leapReaction > 0.15 && this.#random() < LEAP_CHANCE) {
          wantsAction = true;
          const side = this.#random() < 0.5 ? 1 : -1;
          const away = normalize(dx, dz);
          actionHeading = normalize(
            away.x * 0.5 - away.z * 0.87 * side,
            away.z * 0.5 + away.x * 0.87 * side,
          );
        }
      } else {
        this.#leapReaction = 0;
      }
    } else {
      this.#goal = null;
      heading = this.#wander(self);
    }

    heading = this.#avoidStuck(self, heading, dt);

    // Le bond part dans la direction demandée ; le dash, droit devant.
    const moveHeading = actionHeading ?? heading;
    const desiredYaw = wantsAction && carrying ? this.#yaw : yawToward(moveHeading.x, moveHeading.z);
    if (moveHeading.x !== 0 || moveHeading.z !== 0) {
      const rate = (urgent && carrying ? CHASE_TURN_RATE : TURN_RATE) * dt;
      this.#yaw = wrapAngle(this.#yaw + clamp(wrapAngle(desiredYaw - this.#yaw), -rate, rate));
    }

    const view = worldToView(moveHeading, this.#yaw);
    const action = wantsAction && !this.#pressed;
    this.#pressed = action;
    return {
      x: clamp(view.x, -1, 1),
      z: clamp(view.z, -1, 1),
      jump: this.#unstick > 0 && this.#random() < 0.2,
      action,
      yaw: this.#yaw,
      pitch: 0,
    };
  }

  // Cible : l'adversaire non protégé le plus proche, en pénalisant les écarts de hauteur.
  #nearestTarget(self, others) {
    let best = null;
    let bestCost = Infinity;
    for (const other of others) {
      if (other.immune) continue;
      const cost = Math.hypot(other.x - self.x, other.z - self.z) + 3 * Math.abs(other.y - self.y);
      if (cost < bestCost) {
        best = other;
        bestCost = cost;
      }
    }
    return best;
  }

  #reached(self) {
    return Math.hypot(this.#goal.x - self.x, this.#goal.z - self.z) < ARRIVED && !this.#goal.high;
  }

  // Refuge : loin du porteur, pas trop loin à rejoindre ; changer de niveau coûte un détour.
  #chooseRefuge(self, carrier) {
    const spots = [
      ...HIGH_SPOTS.map((spot) => ({ ...spot, high: true })),
      ...LOW_SPOTS.map((spot) => ({ ...spot, high: false })),
    ];
    const selfHigh = self.y > HIGH_LEVEL;
    let best = spots[0];
    let bestScore = -Infinity;
    for (const spot of spots) {
      const fromCarrier = Math.hypot(spot.x - carrier.x, spot.z - carrier.z);
      const travel = Math.hypot(spot.x - self.x, spot.z - self.z) + (spot.high && !selfHigh ? 12 : 0);
      const levelBonus = spot.high !== (carrier.y > HIGH_LEVEL) ? 6 : 0;
      const score = fromCarrier + levelBonus - 0.4 * travel + this.#random() * 4;
      if (score > bestScore) {
        best = spot;
        bestScore = score;
      }
    }
    return best;
  }

  #wander(self) {
    return normalize(-self.x, -self.z);
  }

  // Prochain point à viser pour atteindre `goal`, avec un détour par une rampe ou un
  // tremplin pour monter. Descendre se fait en marchant dans le vide.
  #route(self, goal) {
    const selfHigh = self.y > HIGH_LEVEL;
    if (!goal.high || selfHigh) return goal;
    // Déjà en l'air après un tremplin : cap sur le but.
    if (!self.grounded && self.y > 0.6) return goal;

    const onRamp = this.#ramps.find((ramp) => this.#isOnRamp(ramp, self));
    if (onRamp) return this.#rampTop(onRamp);

    let best = null;
    let bestCost = Infinity;
    for (const ramp of this.#ramps) {
      const bottom = this.#rampBottom(ramp);
      const top = this.#rampTop(ramp);
      const cost =
        Math.hypot(bottom.x - self.x, bottom.z - self.z) +
        Math.hypot(top.x - goal.x, top.z - goal.z);
      if (cost < bestCost) {
        best = { point: bottom };
        bestCost = cost;
      }
    }
    for (const pad of this.#pads) {
      const cost =
        Math.hypot(pad.x - self.x, pad.z - self.z) +
        Math.hypot(pad.x + pad.pushX * 1.3 - goal.x, pad.z - goal.z) +
        4;
      if (cost < bestCost) {
        best = { point: { x: pad.x, z: pad.z } };
        bestCost = cost;
      }
    }
    return best.point;
  }

  #isOnRamp(ramp, self) {
    const direction = Math.sign(ramp.zHigh - ramp.zLow);
    const along = (self.z - ramp.zLow) * direction;
    const length = Math.abs(ramp.zHigh - ramp.zLow) + Math.abs(ramp.zTop - ramp.zHigh);
    return self.x >= ramp.x0 && self.x <= ramp.x1 && along > -0.5 && along <= length;
  }

  #rampBottom(ramp) {
    const direction = Math.sign(ramp.zHigh - ramp.zLow);
    return { x: (ramp.x0 + ramp.x1) / 2, z: ramp.zLow - direction * 0.8 };
  }

  #rampTop(ramp) {
    const direction = Math.sign(ramp.zHigh - ramp.zLow);
    return { x: (ramp.x0 + ramp.x1) / 2, z: ramp.zTop + direction * 2.5 };
  }

  // Bloqué contre un obstacle : un détour latéral de quelques instants, avec des sauts.
  #avoidStuck(self, heading, dt) {
    if (this.#unstick > 0) {
      this.#unstick -= dt;
      return normalize(
        heading.x * 0.2 - heading.z * this.#unstickSign,
        heading.z * 0.2 + heading.x * this.#unstickSign,
      );
    }
    if (heading.x === 0 && heading.z === 0) {
      this.#stuckFrom = null;
      return heading;
    }
    this.#stuckTimer += dt;
    this.#stuckFrom ??= { x: self.x, z: self.z, y: self.y };
    if (this.#stuckTimer >= STUCK_CHECK_S) {
      const moved = Math.hypot(self.x - this.#stuckFrom.x, self.z - this.#stuckFrom.z);
      if (moved < STUCK_DISTANCE) {
        this.#unstick = UNSTICK_S;
        this.#unstickSign = this.#random() < 0.5 ? 1 : -1;
      }
      this.#stuckTimer = 0;
      this.#stuckFrom = null;
    }
    return heading;
  }
}

export function createPilot(options) {
  return new CorePilot(options);
}
