// Pilote des bots de « Gravité Zéro » : ils sautent de débris en débris par le chemin le plus
// court vers l'adversaire le plus proche, adaptent le départ de leurs sauts à la gravité en
// cours et tirent le canon à impulsion quand un adversaire est aligné devant eux. Le pilote
// ne lit que l'état diffusé aux joueurs et le `setup`.

import { clamp, wrapAngle, worldToView, yawToward } from './shared/fpsMath.js';

const TURN_RATE = 5.5;
// Deux morceaux séparés de moins que cela sont reliés par un saut.
const LINK_GAP = 3.2;
const EDGE_MARGIN = 1.3;
const HOLD_DISTANCE = 5;
const FIRE_RANGE = 8.2;
const FIRE_AIM = 0.2;

const gapBetween = (a, b) =>
  Math.hypot(Math.max(0, a.x0 - b.x1, b.x0 - a.x1), Math.max(0, a.z0 - b.z1, b.z0 - a.z1));

class ZeroGravityPilot {
  #id;
  #random;
  #pieces;
  #links;
  #yaw = 0;
  #press = false;
  #fireIn;
  #aggression;
  #strafe = 1;
  #strafeIn = 0;

  constructor({ playerId, setup, random = Math.random }) {
    this.#id = playerId;
    this.#random = random;
    this.#pieces = setup.field.pieces;
    this.#links = this.#pieces.map((piece, index) =>
      this.#pieces.flatMap((other, otherIndex) =>
        otherIndex !== index && gapBetween(piece, other) <= LINK_GAP ? [otherIndex] : [],
      ),
    );
    this.#yaw = setup.spawns.find((item) => item.id === playerId)?.yaw ?? 0;
    this.#fireIn = 0.8 + random() * 1.5;
    this.#aggression = 0.5 + random() * 0.5;
  }

  think(state, dt) {
    const self = state.players.find((player) => player.id === this.#id);
    const idle = { x: 0, z: 0, jump: false, action: false, sprint: false, yaw: this.#yaw, pitch: 0 };
    if (!self?.alive) return idle;

    this.#fireIn -= dt;
    this.#strafeIn -= dt;
    const gravity = state.game?.gravity ?? 1;
    const target = this.#nearestOpponent(state, self);
    const stunned = self.stun > 0;

    let goal = null;
    let jump = false;
    let cross = false;
    if (target) {
      const distance = Math.hypot(target.x - self.x, target.z - self.z);
      if (distance > HOLD_DISTANCE || this.#random() > this.#aggression + 0.45) {
        ({ goal, jump, cross } = this.#route(self, target, gravity));
      } else {
        goal = this.#hold(self, target);
      }
    } else {
      goal = this.#centerOf(this.#pieceOf(self.x, self.z));
    }
    if (!cross && !jump) goal = this.#safeGoal(self, goal);

    const heading = goal ? this.#toward(self, goal) : { x: 0, z: 0 };
    this.#turn(self, target, heading, dt);
    const view = worldToView(heading, this.#yaw);
    const moving = heading.x !== 0 || heading.z !== 0;
    return {
      x: moving && !stunned ? view.x : 0,
      z: moving && !stunned ? view.z : 0,
      jump: jump && self.grounded,
      action: this.#chooseAction(self, target),
      sprint: false,
      yaw: this.#yaw,
      pitch: 0,
    };
  }

  #nearestOpponent(state, self) {
    let best = null;
    let bestDistance = Infinity;
    for (const other of state.players) {
      if (other.id === this.#id || !other.alive || other.y < -1) continue;
      const distance = Math.hypot(other.x - self.x, other.z - self.z);
      if (distance < bestDistance) {
        best = other;
        bestDistance = distance;
      }
    }
    return best;
  }

  // Une impulsion d'action à la fois : le serveur ne compte que les fronts montants.
  #chooseAction(self, target) {
    if (this.#press) {
      this.#press = false;
      return false;
    }
    if (!target || this.#fireIn > 0 || self.cooldown > 0 || self.stun > 0) return false;
    const dx = target.x - self.x;
    const dz = target.z - self.z;
    const distance = Math.hypot(dx, dz);
    if (distance > FIRE_RANGE || distance < 1) return false;
    if (Math.abs(wrapAngle(yawToward(dx, dz) - this.#yaw)) > FIRE_AIM) return false;
    this.#fireIn = 0.6 + this.#random() * 1.2;
    this.#press = true;
    return true;
  }

  // Indice du morceau qui porte (x, z), sinon du morceau le plus proche.
  #pieceOf(x, z) {
    let best = 0;
    let bestGap = Infinity;
    this.#pieces.forEach((piece, index) => {
      const gap = gapBetween(piece, { x0: x, x1: x, z0: z, z1: z });
      if (gap < bestGap) {
        best = index;
        bestGap = gap;
      }
    });
    return best;
  }

  #centerOf(index) {
    const piece = this.#pieces[index];
    return { x: (piece.x0 + piece.x1) / 2, z: (piece.z0 + piece.z1) / 2 };
  }

  // Objectif et saut éventuel pour rejoindre la cible, morceau par morceau.
  #route(self, target, gravity) {
    const from = this.#pieceOf(self.x, self.z);
    const to = this.#pieceOf(target.x, target.z);
    if (from === to) return { goal: { x: target.x, z: target.z }, jump: false };

    const next = this.#nextPiece(from, to);
    if (next === null) return { goal: this.#centerOf(from), jump: false };
    const piece = this.#pieces[next];
    // Point du morceau voisin le plus proche : on marche jusqu'au bord, puis on saute.
    const goal = {
      x: clamp(self.x, piece.x0 + 0.8, piece.x1 - 0.8),
      z: clamp(self.z, piece.z0 + 0.8, piece.z1 - 0.8),
    };
    const here = this.#pieces[from];
    if (goal.x === self.x && goal.z === self.z) {
      goal.x = (piece.x0 + piece.x1) / 2;
      goal.z = (piece.z0 + piece.z1) / 2;
    } else {
      goal.x = clamp(goal.x, piece.x0 + 0.8, piece.x1 - 0.8);
    }
    const edge = gapBetween(piece, { x0: self.x, x1: self.x, z0: self.z, z1: self.z });
    const onHere = gapBetween(here, { x0: self.x, x1: self.x, z0: self.z, z1: self.z }) < 0.05;
    // Plus la gravité est forte, plus le saut doit partir tard, au ras du bord.
    const trigger = gravity >= 1.5 ? 0.3 : gravity >= 1 ? 0.7 : 1.4;
    return { goal, jump: onHere ? edge - gapBetween(here, piece) <= trigger : edge > 0, cross: true };
  }

  // Premier morceau d'un plus court chemin (en nombre de sauts) de `from` vers `to`.
  #nextPiece(from, to) {
    const previous = new Map([[from, null]]);
    const queue = [from];
    for (let head = 0; head < queue.length; head += 1) {
      const current = queue[head];
      if (current === to) break;
      for (const neighbor of this.#links[current]) {
        if (previous.has(neighbor)) continue;
        previous.set(neighbor, current);
        queue.push(neighbor);
      }
    }
    if (!previous.has(to)) return null;
    let step = to;
    while (previous.get(step) !== from && previous.get(step) !== null) step = previous.get(step);
    return step;
  }

  // À portée de canon, le bot tourne autour de sa cible sans s'approcher du bord.
  #hold(self, target) {
    if (this.#strafeIn <= 0) {
      this.#strafe = this.#random() < 0.5 ? -1 : 1;
      this.#strafeIn = 1 + this.#random() * 1.5;
    }
    const dx = target.x - self.x;
    const dz = target.z - self.z;
    const length = Math.hypot(dx, dz) || 1;
    return {
      x: self.x - (dz / length) * this.#strafe * 2,
      z: self.z + (dx / length) * this.#strafe * 2,
    };
  }

  // Un objectif qui longerait le vide est ramené vers le centre du morceau.
  #safeGoal(self, goal) {
    if (!goal) return null;
    const index = this.#pieceOf(self.x, self.z);
    const piece = this.#pieces[index];
    const inside =
      self.x >= piece.x0 && self.x <= piece.x1 && self.z >= piece.z0 && self.z <= piece.z1;
    if (!inside) return goal;
    const margin = Math.min(
      self.x - piece.x0,
      piece.x1 - self.x,
      self.z - piece.z0,
      piece.z1 - self.z,
    );
    const goalOnPiece =
      goal.x >= piece.x0 + 0.5 &&
      goal.x <= piece.x1 - 0.5 &&
      goal.z >= piece.z0 + 0.5 &&
      goal.z <= piece.z1 - 0.5;
    if (margin < EDGE_MARGIN && !goalOnPiece) return this.#centerOf(index);
    return {
      x: clamp(goal.x, piece.x0 + 0.5, piece.x1 - 0.5),
      z: clamp(goal.z, piece.z0 + 0.5, piece.z1 - 0.5),
    };
  }

  #toward(self, point) {
    const dx = point.x - self.x;
    const dz = point.z - self.z;
    const length = Math.hypot(dx, dz);
    return length < 0.3 ? { x: 0, z: 0 } : { x: dx / length, z: dz / length };
  }

  // Le regard suit la cible quand elle est à portée de canon, sinon le sens de la marche.
  #turn(self, target, heading, dt) {
    let wanted = this.#yaw;
    if (target && Math.hypot(target.x - self.x, target.z - self.z) < FIRE_RANGE + 2) {
      wanted = yawToward(target.x - self.x, target.z - self.z);
    } else if (heading.x !== 0 || heading.z !== 0) {
      wanted = yawToward(heading.x, heading.z);
    }
    const limit = TURN_RATE * dt;
    this.#yaw = wrapAngle(this.#yaw + clamp(wrapAngle(wanted - this.#yaw), -limit, limit));
  }
}

export function createPilot(options) {
  return new ZeroGravityPilot(options);
}
