// Pilote des bots de « L'Œil de la Sentinelle » : ils avancent en phase verte par un chemin
// calculé sur une grille de 1 unité (décor gonflé de leur rayon), s'immobilisent net après un
// temps de réaction à l'alerte orange, et brouillent les joueurs placés devant eux pendant que
// la Sentinelle regarde. Le pilote ne lit que l'état diffusé aux joueurs et le `setup`.

import { findPath } from './shared/gridPath.js';
import { clamp, forwardOf, wrapAngle, worldToView, yawToward } from './shared/fpsMath.js';

const CELL = 1;
// Marge laissée autour du décor : rayon de l'avatar (0,5) plus un peu d'air.
const CLEARANCE = 0.65;
const TURN_RATE = 6;
const WAYPOINT_REACH = 0.55;
const REPATH_S = 0.5;
const JAM_RANGE = 12;
const JAM_COSINE = 0.975;
// Une alerte sur vingt est ratée : le bot tarde à se figer et se fait toucher.
const LATE_CHANCE = 0.05;

class SentinelPilot {
  #id;
  #random;
  #arena;
  #columns;
  #rows;
  #blocked;
  #yaw = 0;
  #path = [];
  #repathIn = 0;
  #phase = 'green';
  #phaseTime = 0;
  #reaction = 0.3;
  #goalColumn = null;
  #press = false;
  #restartIn = 0;
  #stuckTime = 0;
  #last = null;

  constructor({ playerId, setup, random = Math.random }) {
    this.#id = playerId;
    this.#random = random;
    this.#arena = setup.arena;
    this.#columns = Math.round(this.#arena.halfX * 2 / CELL);
    this.#rows = Math.round((this.#arena.z1 - this.#arena.z0) / CELL);
    this.#blocked = this.#buildGrid();
    this.#yaw = setup.spawns.find((item) => item.id === playerId)?.yaw ?? 0;
    this.#reaction = this.#rollReaction();
  }

  think(state, dt) {
    const self = state.players.find((player) => player.id === this.#id);
    const idle = { x: 0, z: 0, jump: false, action: false, sprint: false, yaw: this.#yaw, pitch: 0 };
    if (!self?.alive || self.saved) return idle;

    this.#trackPhase(state.game?.phase ?? 'green', dt);
    this.#repathIn -= dt;
    this.#restartIn -= dt;

    const frozen = this.#mustFreeze();
    const action = this.#chooseAction(state, self, frozen);

    let heading = { x: 0, z: 0 };
    if (!frozen && this.#restartIn <= 0) heading = this.#follow(self, dt);
    if (frozen) this.#path = [];

    // Le regard ne bouge jamais en phase rouge : un coup de caméra trahirait le bot.
    if (!frozen && (heading.x !== 0 || heading.z !== 0)) {
      const wanted = yawToward(heading.x, heading.z);
      const limit = TURN_RATE * dt;
      this.#yaw = wrapAngle(this.#yaw + clamp(wrapAngle(wanted - this.#yaw), -limit, limit));
    }
    const view = worldToView(heading, this.#yaw);
    const moving = heading.x !== 0 || heading.z !== 0;
    return {
      x: moving ? view.x : 0,
      z: moving ? view.z : 0,
      jump: false,
      action,
      sprint: false,
      yaw: this.#yaw,
      pitch: 0,
    };
  }

  #rollReaction() {
    return this.#random() < LATE_CHANCE ? 1.3 : 0.15 + this.#random() * 0.45;
  }

  #trackPhase(phase, dt) {
    if (phase !== this.#phase) {
      this.#phase = phase;
      this.#phaseTime = 0;
      if (phase === 'alert') this.#reaction = this.#rollReaction();
      // Reprise de la course après un petit temps de réaction au feu vert.
      if (phase === 'green') this.#restartIn = 0.1 + this.#random() * 0.4;
    }
    this.#phaseTime += dt;
  }

  // À l'alerte, le bot attend son temps de réaction puis se fige jusqu'au retour du vert.
  #mustFreeze() {
    if (this.#phase === 'red') return this.#phaseTime >= Math.max(0, this.#reaction - 1);
    if (this.#phase === 'alert') return this.#phaseTime >= this.#reaction;
    return false;
  }

  // Une impulsion d'action à la fois : le serveur ne compte que les fronts montants.
  #chooseAction(state, self, frozen) {
    if (this.#press) {
      this.#press = false;
      return false;
    }
    if (self.cooldown > 0) return false;
    const watched = this.#phase === 'alert' || this.#phase === 'red';
    if (!watched) return false;
    // En retard sur l'alerte : le micro-bouclier sauve un point de vie.
    if (this.#phase === 'red' && !frozen) {
      this.#press = true;
      return true;
    }
    if (!this.#hasTargetAhead(state, self)) return false;
    this.#press = true;
    return true;
  }

  #hasTargetAhead(state, self) {
    const forward = forwardOf(this.#yaw);
    return state.players.some((other) => {
      if (other.id === this.#id || !other.alive || other.saved) return false;
      const dx = other.x - self.x;
      const dz = other.z - self.z;
      const distance = Math.hypot(dx, dz);
      if (distance < 2 || distance > JAM_RANGE) return false;
      return (dx * forward.x + dz * forward.z) / distance > JAM_COSINE;
    });
  }

  // Cap vers le terminal en suivant le chemin, avec raccourcis en ligne droite.
  #follow(self, dt) {
    this.#watchStuck(self, dt);
    const from = this.#cellOf(self.x, self.z);
    if (this.#path.length === 0 || this.#repathIn <= 0) {
      this.#replan(from, self);
    }
    while (this.#path.length > 0) {
      const next = this.#centerOf(this.#path[0]);
      if (Math.hypot(next.x - self.x, next.z - self.z) > WAYPOINT_REACH) break;
      this.#path.shift();
    }
    if (this.#path.length === 0) return { x: 0, z: -1 };

    // Le plus lointain point du chemin visible en ligne droite.
    let target = this.#centerOf(this.#path[0]);
    for (let index = Math.min(this.#path.length - 1, 8); index > 0; index -= 1) {
      const candidate = this.#centerOf(this.#path[index]);
      if (this.#segmentFree(self, candidate)) {
        target = candidate;
        break;
      }
    }
    const dx = target.x - self.x;
    const dz = target.z - self.z;
    const length = Math.hypot(dx, dz);
    return length < 1e-6 ? { x: 0, z: 0 } : { x: dx / length, z: dz / length };
  }

  // Bloqué plus d'une seconde en phase verte : le chemin est recalculé depuis un autre point.
  #watchStuck(self, dt) {
    if (this.#last && Math.hypot(self.x - this.#last.x, self.z - this.#last.z) < dt * 1.5) {
      this.#stuckTime += dt;
    } else {
      this.#stuckTime = 0;
      this.#last = { x: self.x, z: self.z };
    }
    if (this.#stuckTime > 1) {
      this.#stuckTime = 0;
      this.#path = [];
      this.#goalColumn = null;
      this.#last = null;
    }
  }

  #replan(from, self) {
    // Colonne d'arrivée : la plus proche de la position, en choisissant un peu au hasard.
    if (this.#goalColumn === null) {
      const column = clamp(
        Math.round(self.x + this.#arena.halfX + (this.#random() - 0.5) * 6),
        1,
        this.#columns - 2,
      );
      this.#goalColumn = column;
    }
    const goalRow = Math.floor(this.#arena.finishZ - this.#arena.z0) - 1;
    let to = null;
    for (let offset = 0; offset < this.#columns && !to; offset += 1) {
      for (const sign of [1, -1]) {
        const column = this.#goalColumn + sign * offset;
        if (this.#isOpen(column, goalRow)) {
          to = { column, row: goalRow };
          break;
        }
      }
    }
    const start = this.#nearestOpen(from);
    this.#path = (start && to && findPath((c, r) => this.#isOpen(c, r), this.#columns, this.#rows, start, to)) || [];
    this.#repathIn = REPATH_S;
  }

  #nearestOpen(cell) {
    if (this.#isOpen(cell.column, cell.row)) return cell;
    for (let radius = 1; radius < 4; radius += 1) {
      for (let dc = -radius; dc <= radius; dc += 1) {
        for (let dr = -radius; dr <= radius; dr += 1) {
          if (this.#isOpen(cell.column + dc, cell.row + dr)) {
            return { column: cell.column + dc, row: cell.row + dr };
          }
        }
      }
    }
    return null;
  }

  #segmentFree(from, to) {
    const length = Math.hypot(to.x - from.x, to.z - from.z);
    const steps = Math.ceil(length / 0.4);
    for (let step = 1; step < steps; step += 1) {
      const alpha = step / steps;
      const cell = this.#cellOf(from.x + (to.x - from.x) * alpha, from.z + (to.z - from.z) * alpha);
      if (!this.#isOpen(cell.column, cell.row)) return false;
    }
    return true;
  }

  #cellOf(x, z) {
    return {
      column: Math.floor((x + this.#arena.halfX) / CELL),
      row: Math.floor((z - this.#arena.z0) / CELL),
    };
  }

  #centerOf({ column, row }) {
    return {
      x: -this.#arena.halfX + (column + 0.5) * CELL,
      z: this.#arena.z0 + (row + 0.5) * CELL,
    };
  }

  #isOpen(column, row) {
    if (column < 0 || row < 0 || column >= this.#columns || row >= this.#rows) return false;
    return !this.#blocked[row * this.#columns + column];
  }

  // Cellules interdites : à moins de CLEARANCE d'un obstacle ou d'un mur de la salle.
  #buildGrid() {
    const blocked = new Uint8Array(this.#columns * this.#rows);
    for (let row = 0; row < this.#rows; row += 1) {
      for (let column = 0; column < this.#columns; column += 1) {
        const { x, z } = this.#centerOf({ column, row });
        const wall =
          x < -this.#arena.halfX + CLEARANCE ||
          x > this.#arena.halfX - CLEARANCE ||
          z < this.#arena.z0 + CLEARANCE ||
          z > this.#arena.z1 - CLEARANCE;
        const hit = this.#arena.boxes.some(
          (box) =>
            x > box.x0 - CLEARANCE &&
            x < box.x1 + CLEARANCE &&
            z > box.z0 - CLEARANCE &&
            z < box.z1 + CLEARANCE,
        );
        blocked[row * this.#columns + column] = wall || hit ? 1 : 0;
      }
    }
    return blocked;
  }
}

export function createPilot(options) {
  return new SentinelPilot(options);
}
