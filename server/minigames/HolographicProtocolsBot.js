// Pilote des bots de « Protocoles Holographiques ». Il ne lit que l'état diffusé aux joueurs
// (game:state) et ne produit que des entrées de joueur : la manche lui applique les mêmes
// collisions, recharges et blocages qu'à un humain.

import { PUSH } from './HolographicProtocols.js';
import { PHYSICS } from './shared/avatarPhysics.js';

// Temps de réaction après l'annonce de la forme cible, en secondes.
const REACTION_S = Object.freeze([0.4, 0.8]);
// Chance de choisir une dalle cible moins bonne que la meilleure, parmi les suivantes.
const MISTAKE_CHANCE = 0.1;
const MISTAKE_CHOICES = 3;
// Écart maximal, sur chaque axe, entre le point visé et le centre de la dalle.
const AIM_OFFSET = 0.65;
// Distance ajoutée à une dalle pour chaque joueur qui l'occupe déjà.
const CROWD_COST = 2.5;
// Longueur d'un pas en diagonale, en nombre de dalles : le passage par un seul coin, sans
// dalle voisine des deux côtés, est évité tant qu'un détour existe.
const DIAGONAL_STEP = Math.SQRT2;
const CORNER_STEP = 2.2;
const ARRIVED = 0.25;
const SLOWING = 1.2;
const MIN_STRENGTH = 0.35;
// Demi-côté de la zone d'une dalle dans laquelle le bot se contente de rester s'il est gêné.
const INNER_HALF = 0.9;
const STUCK_SPEED = 1.5;
const STUCK_S = 0.5;
const FALLING_Y = -0.1;
// Poussée : uniquement un joueur juste devant, un peu en deçà de la portée, après un délai.
const PUSH_REACH = PUSH.range * 0.9;
const PUSH_ALIGNMENT = Math.cos((35 * Math.PI) / 180);
const PUSH_DELAY_S = Object.freeze([0.2, 0.6]);
const PUSH_REST_S = Object.freeze([0.8, 2]);
// Entrée minuscule qui oriente le bot vers un joueur à portée sans presque le déplacer.
const TURN_STRENGTH = 0.03;

const STILL = Object.freeze({ x: 0, z: 0 });

class HolographicPilot {
  #id;
  #grid;
  #pitch;
  #random;
  #wave = 0;
  #reaction = 0;
  // Point à rejoindre : { tile, x, z }.
  #goal = null;
  #previous = null;
  #stuck = 0;
  #pushDelay = null;
  #pushRest = 0;

  constructor({ playerId, setup, random = Math.random }) {
    this.#id = playerId;
    this.#grid = setup.grid;
    this.#pitch = setup.pitch;
    this.#random = random;
  }

  think(state, dt) {
    const self = state.players.find((player) => player.id === this.#id);
    if (!self?.alive || self.stun > 0 || self.y < FALLING_Y) {
      this.#previous = null;
      this.#pushDelay = null;
      return { ...STILL, jump: false, action: false };
    }
    let move = this.#steer(self, state.players, this.#readBoard(state.game), dt);
    // Immobile après sa réaction, il se tourne vers un joueur à portée pour le pousser.
    if (move === STILL && this.#reaction <= 0) move = this.#turnToTarget(self, state.players);
    return { ...move, jump: false, action: this.#wantsPush(self, state.players, dt) };
  }

  #between([min, max]) {
    return min + this.#random() * (max - min);
  }

  // Les dalles qui portent encore un avatar. Pendant la chute et la remontée, seules les
  // dalles de la forme cible sont en place.
  #readBoard({ wave, stage, target, tiles }) {
    const dropped = stage === 'fall' || stage === 'rise';
    const symbols = [...tiles];
    return {
      wave,
      stage,
      isTarget: (index) => symbols[index] === String(target),
      solid: symbols.map(
        (symbol) => symbol !== '-' && symbol !== 'v' && (!dropped || symbol === String(target)),
      ),
    };
  }

  #center(index) {
    const offset = (this.#grid - 1) / 2;
    return {
      x: ((index % this.#grid) - offset) * this.#pitch,
      z: (Math.floor(index / this.#grid) - offset) * this.#pitch,
    };
  }

  #isOn(player, index, half) {
    const { x, z } = this.#center(index);
    return Math.abs(player.x - x) <= half && Math.abs(player.z - z) <= half;
  }

  #nearestSolid(self, board) {
    let best = null;
    let bestDistance = Infinity;
    board.solid.forEach((solid, index) => {
      if (!solid) return;
      const { x, z } = this.#center(index);
      const distance = Math.hypot(x - self.x, z - self.z);
      if (distance < bestDistance) {
        best = index;
        bestDistance = distance;
      }
    });
    return best;
  }

  // Plus courts chemins depuis une dalle, en ne passant que par des dalles en place.
  // parent[i] est la dalle qui suit i sur le chemin vers la dalle de départ.
  #explore(from, board) {
    const distance = board.solid.map(() => Infinity);
    const parent = board.solid.map(() => null);
    const open = new Set([from]);
    distance[from] = 0;
    const grid = this.#grid;
    const isSolid = (row, column) =>
      row >= 0 && column >= 0 && row < grid && column < grid && board.solid[row * grid + column];

    while (open.size > 0) {
      let current = null;
      for (const index of open) {
        if (current === null || distance[index] < distance[current]) current = index;
      }
      open.delete(current);
      const row = Math.floor(current / grid);
      const column = current % grid;
      for (let dr = -1; dr <= 1; dr += 1) {
        for (let dc = -1; dc <= 1; dc += 1) {
          if ((dr === 0 && dc === 0) || !isSolid(row + dr, column + dc)) continue;
          let step = 1;
          if (dr !== 0 && dc !== 0) {
            const bothSides = isSolid(row, column + dc) && isSolid(row + dr, column);
            step = bothSides ? DIAGONAL_STEP : CORNER_STEP;
          }
          const next = (row + dr) * grid + column + dc;
          const length = distance[current] + step * this.#pitch;
          if (length < distance[next]) {
            distance[next] = length;
            parent[next] = current;
            open.add(next);
          }
        }
      }
    }
    return { distance, parent };
  }

  // Une dalle cible accessible à pied, proche et peu occupée. Renvoie null s'il n'y en a pas.
  #chooseGoal(self, players, board) {
    const start = this.#nearestSolid(self, board);
    if (start === null) return null;
    const { distance } = this.#explore(start, board);
    const others = players.filter((player) => player.id !== this.#id && player.alive);
    const half = this.#pitch / 2;
    const ranked = board.solid
      .map((solid, tile) => ({ solid, tile }))
      .filter(({ solid, tile }) => solid && board.isTarget(tile) && Number.isFinite(distance[tile]))
      .map(({ tile }) => ({
        tile,
        cost:
          distance[tile] +
          CROWD_COST * others.filter((other) => this.#isOn(other, tile, half)).length,
      }))
      .sort((a, b) => a.cost - b.cost);
    if (ranked.length === 0) return null;

    let choice = 0;
    if (ranked.length > 1 && this.#random() < MISTAKE_CHANCE) {
      choice = 1 + Math.floor(this.#random() * Math.min(MISTAKE_CHOICES, ranked.length - 1));
    }
    const { tile } = ranked[choice];
    const { x, z } = this.#center(tile);
    const offset = () => this.#between([-AIM_OFFSET, AIM_OFFSET]);
    return { tile, x: x + offset(), z: z + offset() };
  }

  // Direction voulue : rien avant d'avoir réagi, puis le chemin jusqu'à la dalle choisie,
  // sur laquelle le bot se maintient jusqu'à la vague suivante.
  #steer(self, players, board, dt) {
    if (board.stage === 'announce' && board.wave !== this.#wave) {
      this.#wave = board.wave;
      this.#reaction = this.#between(REACTION_S);
      this.#goal = null;
    }
    if (this.#reaction > 0) {
      this.#reaction -= dt;
      this.#previous = null;
      return STILL;
    }
    if (board.stage === 'announce' && !this.#goal) {
      this.#goal = this.#chooseGoal(self, players, board);
    }
    if (!this.#goal || !board.solid[this.#goal.tile]) return STILL;

    const current = this.#nearestSolid(self, board);
    const { parent } = this.#explore(this.#goal.tile, board);
    const next = parent[current];
    const isLast = current === this.#goal.tile || next === this.#goal.tile || next === null;
    const aim = isLast ? this.#goal : this.#center(next);
    const dx = aim.x - self.x;
    const dz = aim.z - self.z;
    const distance = Math.hypot(dx, dz);
    if (isLast && distance < ARRIVED) {
      this.#previous = null;
      return STILL;
    }
    if (this.#isStuck(self, dt)) {
      // Bloqué par un autre avatar : rester là si c'est déjà la bonne dalle, sinon choisir
      // un autre point.
      if (this.#isOn(self, this.#goal.tile, INNER_HALF)) {
        this.#goal = { tile: this.#goal.tile, x: self.x, z: self.z };
        return STILL;
      }
      if (board.stage === 'announce') this.#goal = this.#chooseGoal(self, players, board);
    }
    const strength = isLast ? Math.min(1, Math.max(MIN_STRENGTH, distance / SLOWING)) : 1;
    return { x: (dx / distance) * strength, z: (dz / distance) * strength };
  }

  // Vrai quand le bot avance à peine depuis un moment alors qu'il veut se déplacer.
  #isStuck(self, dt) {
    const previous = this.#previous;
    this.#previous = { x: self.x, z: self.z };
    if (!previous) {
      this.#stuck = 0;
      return false;
    }
    const speed = Math.hypot(self.x - previous.x, self.z - previous.z) / dt;
    this.#stuck = speed < STUCK_SPEED ? this.#stuck + dt : 0;
    if (this.#stuck < STUCK_S) return false;
    this.#stuck = 0;
    return true;
  }

  // Joueurs qu'une poussée peut toucher, orientation mise à part : proches et debout.
  #targetsInReach(self, players) {
    return players.filter((other) => {
      if (other.id === this.#id || !other.alive || other.stun > 0) return false;
      if (other.y < FALLING_Y || Math.abs(other.y - self.y) >= PHYSICS.height) return false;
      const distance = Math.hypot(other.x - self.x, other.z - self.z);
      return distance > 0 && distance <= PUSH_REACH;
    });
  }

  #isAhead(self, other) {
    const dx = other.x - self.x;
    const dz = other.z - self.z;
    const forward = dx * Math.sin(self.ry) + dz * Math.cos(self.ry);
    return forward / Math.hypot(dx, dz) >= PUSH_ALIGNMENT;
  }

  #turnToTarget(self, players) {
    if (self.cooldown > 0 || this.#pushRest > 0) return STILL;
    const targets = this.#targetsInReach(self, players);
    if (targets.length === 0 || targets.some((other) => this.#isAhead(self, other))) return STILL;
    const dx = targets[0].x - self.x;
    const dz = targets[0].z - self.z;
    const distance = Math.hypot(dx, dz);
    return { x: (dx / distance) * TURN_STRENGTH, z: (dz / distance) * TURN_STRENGTH };
  }

  // Un seul pas avec action à vrai déclenche la poussée, dans la direction déjà regardée.
  #wantsPush(self, players, dt) {
    this.#pushRest = Math.max(0, this.#pushRest - dt);
    const someoneAhead =
      self.cooldown === 0 &&
      this.#pushRest === 0 &&
      this.#targetsInReach(self, players).some((other) => this.#isAhead(self, other));
    if (!someoneAhead) {
      this.#pushDelay = null;
      return false;
    }
    this.#pushDelay ??= this.#between(PUSH_DELAY_S);
    this.#pushDelay -= dt;
    if (this.#pushDelay > 0) return false;
    this.#pushDelay = null;
    this.#pushRest = this.#between(PUSH_REST_S);
    return true;
  }
}

export function createPilot(options) {
  return new HolographicPilot(options);
}
