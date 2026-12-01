// Pilote des bots de « Protocole Fantôme » : embuscade immobile dans un coin sombre, sonar
// régulier, puis ruée sur la silhouette révélée la plus proche. Le pilote ne lit que l'état
// diffusé aux joueurs et le `setup` : il ne voit un adversaire que si celui-ci est révélé,
// bruyant ou tout proche.

import { findPath, tileCenterOf, tileOf } from './shared/gridPath.js';
import { clamp, forwardOf, wrapAngle, worldToView, yawToward } from './shared/fpsMath.js';

const TURN_RATE = 5;
const WAYPOINT_REACH = 0.9;
const REPATH_S = 0.6;
// Distances de détection d'un adversaire qui n'est pas révélé.
const HEARD_RANGE = 15;
const CLOSE_RANGE = 3.5;
// Mémoire d'une cible qui vient de disparaître.
const MEMORY_S = 1.5;
const DASH_RANGE = 8;
const DASH_AIM = 0.14;

class GhostPilot {
  #id;
  #yaw = 0;
  #random;
  #arena;
  #open;
  #deadEnds;
  #press = false;
  #sonarIn;
  // Embuscade : tuile visée et temps d'attente restant une fois arrivé.
  #ambush = null;
  #waitS = 0;
  #path = [];
  #pathGoal = null;
  #repathIn = 0;
  #target = null;
  #targetAge = Infinity;

  constructor({ playerId, setup, random = Math.random }) {
    this.#id = playerId;
    this.#random = random;
    this.#arena = setup.arena;
    this.#open = (column, row) => this.#arena.tiles[row]?.[column] === '.';
    this.#deadEnds = this.#findDeadEnds();
    const spawn = setup.spawns.find((item) => item.id === playerId);
    this.#yaw = spawn?.yaw ?? 0;
    this.#sonarIn = 1 + random() * 3;
  }

  think(state, dt) {
    const self = state.players.find((player) => player.id === this.#id);
    const idle = { x: 0, z: 0, jump: false, action: false, sprint: true, yaw: this.#yaw, pitch: 0 };
    if (!self?.alive) return idle;

    this.#sonarIn -= dt;
    this.#repathIn -= dt;
    this.#targetAge += dt;
    const target = this.#senseTarget(state, self);
    if (target) {
      this.#target = { x: target.x, z: target.z, id: target.id };
      this.#targetAge = 0;
    } else if (this.#targetAge > MEMORY_S) {
      this.#target = null;
    }

    const action = this.#chooseAction(self);
    const hunting = this.#target !== null;
    let goal = null;
    if (hunting) {
      goal = { x: this.#target.x, z: this.#target.z };
    } else {
      goal = this.#ambushGoal(self, dt);
    }

    let heading = { x: 0, z: 0 };
    let sprint = true;
    if (goal) {
      const distance = Math.hypot(goal.x - self.x, goal.z - self.z);
      const direct = hunting && self.ability === 'armed' && distance < DASH_RANGE + 2;
      heading = direct ? this.#straight(self, goal) : this.#follow(self, goal);
      // En chasse, le bot court ; en embuscade, il se faufile.
      sprint = !hunting;
    }

    this.#turn(self, goal, heading, dt);
    const view = worldToView(heading, this.#yaw);
    const moving = heading.x !== 0 || heading.z !== 0;
    return {
      x: moving ? view.x : 0,
      z: moving ? view.z : 0,
      jump: false,
      action,
      sprint,
      yaw: this.#yaw,
      pitch: 0,
    };
  }

  // Adversaire le plus proche que le bot a de quoi repérer.
  #senseTarget(state, self) {
    let best = null;
    let bestDistance = Infinity;
    for (const other of state.players) {
      if (other.id === this.#id || !other.alive) continue;
      const distance = Math.hypot(other.x - self.x, other.z - self.z);
      const known =
        other.revealed > 0.05 || (other.noisy && distance < HEARD_RANGE) || distance < CLOSE_RANGE;
      if (known && distance < bestDistance) {
        best = other;
        bestDistance = distance;
      }
    }
    return best;
  }

  // Une impulsion d'action à la fois : le serveur ne compte que les fronts montants.
  #chooseAction(self) {
    if (this.#press) {
      this.#press = false;
      return false;
    }
    if (self.ability === 'armed' && this.#target) {
      const distance = Math.hypot(this.#target.x - self.x, this.#target.z - self.z);
      const error = Math.abs(
        wrapAngle(yawToward(this.#target.x - self.x, this.#target.z - self.z) - this.#yaw),
      );
      if (this.#targetAge < 0.3 && distance < DASH_RANGE && error < DASH_AIM) {
        this.#press = true;
        return true;
      }
      return false;
    }
    if (self.ability === 'idle' && self.cooldown === 0 && this.#sonarIn <= 0) {
      this.#sonarIn = 4 + this.#random() * 3;
      this.#press = true;
      return true;
    }
    return false;
  }

  // Cap vers l'objectif en suivant le labyrinthe, tuile par tuile.
  #follow(self, goal) {
    const { half, tile, size } = this.#arena;
    const from = tileOf(self.x, self.z, half, tile);
    const to = tileOf(goal.x, goal.z, half, tile);
    const goalKey = `${to.column},${to.row}`;
    if (this.#pathGoal !== goalKey || this.#repathIn <= 0) {
      this.#path = findPath(this.#open, size, size, from, to) ?? [];
      this.#pathGoal = goalKey;
      this.#repathIn = REPATH_S;
    }
    while (this.#path.length > 0) {
      const next = tileCenterOf(this.#path[0].column, this.#path[0].row, half, tile);
      if (Math.hypot(next.x - self.x, next.z - self.z) > WAYPOINT_REACH) break;
      this.#path.shift();
    }
    if (this.#path.length === 0) {
      return Math.hypot(goal.x - self.x, goal.z - self.z) < 0.5 ? { x: 0, z: 0 } : this.#straight(self, goal);
    }
    const next = tileCenterOf(this.#path[0].column, this.#path[0].row, half, tile);
    return this.#straight(self, next);
  }

  #straight(self, point) {
    const dx = point.x - self.x;
    const dz = point.z - self.z;
    const length = Math.hypot(dx, dz);
    return length < 1e-6 ? { x: 0, z: 0 } : { x: dx / length, z: dz / length };
  }

  // Le regard suit la cible quand la ruée est armée, sinon le sens de la marche.
  #turn(self, goal, heading, dt) {
    let wanted = this.#yaw;
    if (this.#target && (self.ability === 'armed' || self.ability === 'sonar')) {
      wanted = yawToward(this.#target.x - self.x, this.#target.z - self.z);
    } else if (heading.x !== 0 || heading.z !== 0) {
      const forward = forwardOf(this.#yaw);
      wanted = yawToward(heading.x * 0.9 + forward.x * 0.1, heading.z * 0.9 + forward.z * 0.1);
    }
    const limit = TURN_RATE * dt;
    this.#yaw = wrapAngle(this.#yaw + clamp(wrapAngle(wanted - this.#yaw), -limit, limit));
  }

  // Va à un coin sombre, y reste immobile quelques secondes, puis en change.
  #ambushGoal(self, dt) {
    const { half, tile } = this.#arena;
    if (!this.#ambush || this.#waitS < 0) {
      this.#ambush = this.#pickAmbush(self);
      this.#waitS = 0;
    }
    const point = tileCenterOf(this.#ambush.column, this.#ambush.row, half, tile);
    if (Math.hypot(point.x - self.x, point.z - self.z) < 1.2) {
      if (this.#waitS === 0) this.#waitS = 5 + this.#random() * 4;
      this.#waitS -= dt;
      if (this.#waitS <= 0) this.#waitS = -1;
      return null;
    }
    return point;
  }

  #pickAmbush(self) {
    const { half, tile } = this.#arena;
    const here = tileOf(self.x, self.z, half, tile);
    const pool = this.#deadEnds.filter((spot) => spot.column !== here.column || spot.row !== here.row);
    return pool[Math.floor(this.#random() * pool.length)] ?? here;
  }

  // Les impasses (une seule tuile libre voisine) font les meilleurs affûts ; à défaut, les
  // coins de couloir.
  #findDeadEnds() {
    const { size } = this.#arena;
    const around = (column, row) =>
      [
        [0, -1],
        [1, 0],
        [0, 1],
        [-1, 0],
      ].filter(([dc, dr]) => this.#open(column + dc, row + dr)).length;
    const deadEnds = [];
    const corners = [];
    for (let row = 0; row < size; row += 1) {
      for (let column = 0; column < size; column += 1) {
        if (!this.#open(column, row)) continue;
        const count = around(column, row);
        if (count === 1) deadEnds.push({ column, row });
        else if (count === 2) corners.push({ column, row });
      }
    }
    return deadEnds.length >= 3 ? deadEnds : [...deadEnds, ...corners];
  }
}

export function createPilot(options) {
  return new GhostPilot(options);
}
