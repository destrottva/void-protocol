// Pilote des bots de « Pluie de Météores » : ils fuient les cercles d'alerte, contournent les
// trous de la plateforme (en sautant les plus étroits) et lèvent la bulle quand un adversaire
// proche menace de les pousser vers un trou. Le pilote ne lit que l'état diffusé aux joueurs
// et le `setup`.

import { clamp, wrapAngle, worldToView, yawToward } from './shared/fpsMath.js';

const TURN_RATE = 6;
const SAMPLES = 24;
const REACH = 8;
const SAFETY = 1.6;
const EDGE_MARGIN = 3;
const BUBBLE_RANGE = 3.2;

class MeteorPilot {
  #id;
  #random;
  #radius;
  #plateSize;
  #grid;
  #origin;
  #listed;
  #yaw = 0;
  #press = false;
  #reaction = 0;
  #wander;

  constructor({ playerId, setup, random = Math.random }) {
    this.#id = playerId;
    this.#random = random;
    this.#radius = setup.arena.radius;
    this.#plateSize = setup.arena.plateSize;
    this.#grid = setup.arena.grid;
    this.#origin = -(setup.arena.grid * setup.arena.plateSize) / 2;
    // Rang de chaque indice de plaque dans la chaîne `plates`.
    this.#listed = new Map(setup.arena.plates.map((plate, rank) => [plate.index, rank]));
    this.#yaw = setup.spawns.find((item) => item.id === playerId)?.yaw ?? 0;
    this.#wander = random() * Math.PI * 2;
  }

  think(state, dt) {
    const self = state.players.find((player) => player.id === this.#id);
    const idle = { x: 0, z: 0, jump: false, action: false, sprint: false, yaw: this.#yaw, pitch: 0 };
    if (!self?.alive) return idle;

    const plates = state.game?.plates ?? '';
    const meteors = state.game?.meteors ?? [];
    const danger = meteors.filter((meteor) => this.#threatens(meteor, self));
    this.#reaction = danger.length > 0 ? this.#reaction + dt : 0;
    const stunned = self.stun > 0;

    const standing = this.#plateUnder(plates, self.x, self.z);
    const heading = this.#chooseHeading(plates, meteors, self, standing);
    let jump = false;
    if (heading.move && self.grounded) jump = this.#gapAhead(plates, self, heading);

    if (heading.move) {
      const wanted = yawToward(heading.x, heading.z);
      const limit = TURN_RATE * dt;
      this.#yaw = wrapAngle(this.#yaw + clamp(wrapAngle(wanted - this.#yaw), -limit, limit));
    }
    const view = worldToView(heading, this.#yaw);
    const moving = heading.move && !stunned && (danger.length === 0 || this.#reaction > 0.25);
    return {
      x: moving ? view.x : 0,
      z: moving ? view.z : 0,
      jump,
      action: this.#chooseAction(state, self, plates),
      sprint: false,
      yaw: this.#yaw,
      pitch: 0,
    };
  }

  // Un cercle menace le bot s'il est dans le rayon augmenté d'une marge de sécurité.
  #threatens(meteor, self) {
    return Math.hypot(self.x - meteor.x, self.z - meteor.z) < meteor.radius + SAFETY;
  }

  #plateUnder(plates, x, z) {
    const column = Math.floor((x - this.#origin) / this.#plateSize);
    const row = Math.floor((z - this.#origin) / this.#plateSize);
    if (column < 0 || row < 0 || column >= this.#grid || row >= this.#grid) return false;
    const rank = this.#listed.get(row * this.#grid + column);
    return rank !== undefined && plates[rank] === '1';
  }

  // Meilleur point d'arrivée parmi des échantillons autour du bot : hors des cercles, sur une
  // plaque, loin du bord, atteignable par un segment sans trou large.
  #chooseHeading(plates, meteors, self, standing) {
    let best = null;
    let bestScore = -Infinity;
    for (let index = 0; index < SAMPLES; index += 1) {
      const angle = this.#wander + (index / SAMPLES) * Math.PI * 2;
      const reach = index % 2 === 0 ? REACH : REACH / 2;
      const x = self.x + Math.cos(angle) * reach;
      const z = self.z + Math.sin(angle) * reach;
      if (!this.#plateUnder(plates, x, z)) continue;
      const clearance = this.#clearance(meteors, x, z);
      if (clearance < SAFETY && meteors.length > 0) continue;
      const holes = this.#holesAlong(plates, self, x, z);
      if (holes > 1) continue;
      const fromCenter = Math.hypot(x, z);
      const edgePenalty = Math.max(0, fromCenter - (this.#radius - EDGE_MARGIN));
      const score =
        Math.min(clearance, 8) * 2 - holes * 3 - edgePenalty * 2 - fromCenter * 0.15 - reach * 0.1;
      if (score > bestScore) {
        bestScore = score;
        best = { x, z };
      }
    }
    const here = this.#clearance(meteors, self.x, self.z);
    const safeHere = here >= SAFETY || meteors.length === 0;
    if (!best) {
      // Aucune issue : rejoindre le centre de la plateforme.
      if (standing && safeHere) return { x: 0, z: 0, move: false };
      return { x: -self.x, z: -self.z, move: true };
    }
    if (safeHere && standing && Math.hypot(self.x, self.z) < this.#radius - EDGE_MARGIN - 2) {
      // En sécurité et loin du bord : on reste en place, avec une petite dérive.
      if (this.#random() < 0.02) this.#wander = this.#random() * Math.PI * 2;
      return { x: 0, z: 0, move: false };
    }
    const dx = best.x - self.x;
    const dz = best.z - self.z;
    const length = Math.hypot(dx, dz) || 1;
    return { x: dx / length, z: dz / length, move: true };
  }

  // Distance au bord du cercle d'alerte le plus proche (grande si aucun).
  #clearance(meteors, x, z) {
    let best = 99;
    for (const meteor of meteors) {
      best = Math.min(best, Math.hypot(x - meteor.x, z - meteor.z) - meteor.radius);
    }
    return best;
  }

  // Nombre de pas du segment sans plaque sous les pieds.
  #holesAlong(plates, self, x, z) {
    const length = Math.hypot(x - self.x, z - self.z);
    const steps = Math.ceil(length / 1);
    let holes = 0;
    for (let step = 1; step <= steps; step += 1) {
      const alpha = step / steps;
      if (!this.#plateUnder(plates, self.x + (x - self.x) * alpha, self.z + (z - self.z) * alpha)) {
        holes += 1;
      }
    }
    return holes;
  }

  // Un trou étroit devant le bot : un saut le franchit.
  #gapAhead(plates, self, heading) {
    const ahead = (distance) =>
      this.#plateUnder(plates, self.x + heading.x * distance, self.z + heading.z * distance);
    return ahead(0.9) === false || (ahead(0.4) && !ahead(1.2));
  }

  // Impulsion unique : le serveur ne compte que les fronts montants.
  #chooseAction(state, self, plates) {
    if (this.#press) {
      this.#press = false;
      return false;
    }
    if (self.cooldown > 0 || self.stun > 0) return false;
    const near = state.players.some((other) => {
      if (other.id === this.#id || !other.alive) return false;
      return Math.hypot(other.x - self.x, other.z - self.z) < BUBBLE_RANGE;
    });
    if (!near || this.#random() > 0.08) return false;
    // La bulle ne sert que si le bot est près d'un trou ou du bord.
    const edge = Math.hypot(self.x, self.z) > this.#radius - EDGE_MARGIN - 3;
    const around = [0, 1, 2, 3].some((index) => {
      const angle = (index * Math.PI) / 2;
      return !this.#plateUnder(plates, self.x + Math.cos(angle) * 3, self.z + Math.sin(angle) * 3);
    });
    if (!edge && !around) return false;
    this.#press = true;
    return true;
  }
}

export function createPilot(options) {
  return new MeteorPilot(options);
}
