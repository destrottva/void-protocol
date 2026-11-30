// Grille de déplacement du hangar, utilisée par les pilotes des bots : cases praticables
// debout ou accroupi, exposition à la baie, abris derrière les murets et chemins jusqu'au
// sas. Tout est déduit de la carte envoyée au client.

import { BODY, traceScenery } from './shared/boxPhysics.js';

const CELL = 0.5;
// Distance au décor gardée par les chemins, un peu plus que le rayon d'un avatar.
const CLEARANCE = BODY.radius + 0.05;
export const BLOCKED = 0;
export const STANDING = 1;
export const CROUCHING = 2;
// Profondeur de l'abri derrière un muret, côté opposé à la baie.
const COVER_DEPTH = 1.5;
// Abscisses des points de la baie d'où l'exposition d'une case est mesurée.
const WATCH_X = Object.freeze([-6, 0, 6]);
// Hauteurs testées sur un Fuyard : debout et accroupi.
const WATCHED_HEIGHTS = Object.freeze([1.4, 0.8]);
// L'exposition est mesurée une fois par carré de ce nombre de cases de côté.
const EXPOSURE_BLOCK = 2;
// Marge de recherche autour d'un avatar dont la case est jugée impraticable.
const SEARCH_RINGS = 4;

const grids = new WeakMap();

// Vrai si un avatar de cette hauteur, posé au sol en (x, z), ne touche aucun obstacle.
function fits(map, x, z, height) {
  return !map.boxes.some(
    (box) =>
      x + CLEARANCE > box.x0 &&
      x - CLEARANCE < box.x1 &&
      z + CLEARANCE > box.z0 &&
      z - CLEARANCE < box.z1 &&
      box.y0 < height,
  );
}

// Vrai si rien ne coupe la ligne droite entre deux points.
export function isVisible(map, from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const distance = Math.hypot(dx, dy, dz);
  if (distance === 0) return true;
  const direction = { x: dx / distance, y: dy / distance, z: dz / distance };
  return traceScenery(from, direction, map.boxes, map.volume) >= distance - 0.05;
}

class HangarGrid {
  constructor(map) {
    const margin = BODY.radius;
    this.originX = -map.halfWidth + margin;
    this.originZ = -map.halfLength + margin;
    this.columns = Math.floor((2 * (map.halfWidth - margin)) / CELL) + 1;
    this.rows = Math.floor((2 * (map.halfLength - margin)) / CELL) + 1;
    const size = this.columns * this.rows;

    this.type = new Uint8Array(size);
    // Part de la baie d'où un Fuyard placé là est visible, de 0 à 1.
    this.exposure = new Float32Array(size);
    // Indice du muret qui abrite la case, ou -1.
    this.cover = new Int16Array(size).fill(-1);
    this.goals = [];

    const eyeY = map.booth.floor + BODY.standingEye;
    const eyeZ = map.sniperArea.maxZ - CELL;
    const lowWalls = map.boxes.filter((box) => box.kind === 'lowWall');
    const { exit } = map;
    // Exposition déjà mesurée, par carré et par type de case.
    const measured = new Map();

    for (let index = 0; index < size; index += 1) {
      const { x, z } = this.center(index);
      if (fits(map, x, z, BODY.standingHeight)) this.type[index] = STANDING;
      else if (fits(map, x, z, BODY.crouchedHeight)) this.type[index] = CROUCHING;
      else continue;

      const column = Math.floor((index % this.columns) / EXPOSURE_BLOCK);
      const row = Math.floor(Math.floor(index / this.columns) / EXPOSURE_BLOCK);
      const key = `${column},${row},${this.type[index]}`;
      let exposure = measured.get(key);
      if (exposure === undefined) {
        let seen = 0;
        for (const eyeX of WATCH_X) {
          const eye = { x: eyeX, y: eyeY, z: eyeZ };
          for (const y of WATCHED_HEIGHTS) {
            // Dans un conduit, on ne peut pas être debout.
            const height = this.type[index] === CROUCHING ? WATCHED_HEIGHTS[1] : y;
            if (isVisible(map, eye, { x, y: height, z })) seen += 1;
          }
        }
        exposure = seen / (WATCH_X.length * WATCHED_HEIGHTS.length);
        measured.set(key, exposure);
      }
      this.exposure[index] = exposure;
      this.cover[index] = lowWalls.findIndex(
        (wall) => x >= wall.x0 && x <= wall.x1 && z > wall.z1 && z <= wall.z1 + COVER_DEPTH,
      );
      // Cases bien à l'intérieur du sas.
      if (x >= exit.minX + margin && x <= exit.maxX - margin && z <= exit.maxZ - CELL) {
        this.goals.push(index);
      }
    }
  }

  center(index) {
    return {
      x: this.originX + (index % this.columns) * CELL,
      z: this.originZ + Math.floor(index / this.columns) * CELL,
    };
  }

  // Indice de la case la plus proche d'un point.
  indexAt(x, z) {
    const clamp = (value, max) => Math.max(0, Math.min(max, value));
    const column = clamp(Math.round((x - this.originX) / CELL), this.columns - 1);
    const row = clamp(Math.round((z - this.originZ) / CELL), this.rows - 1);
    return row * this.columns + column;
  }

  // Case d'où partir : la praticable la plus proche d'un avatar qui mène au sas.
  startCell(x, z, route) {
    const center = this.indexAt(x, z);
    if (Number.isFinite(route.distance[center])) return center;
    const column = center % this.columns;
    const row = Math.floor(center / this.columns);
    let best = null;
    let bestDistance = Infinity;
    for (let dr = -SEARCH_RINGS; dr <= SEARCH_RINGS; dr += 1) {
      for (let dc = -SEARCH_RINGS; dc <= SEARCH_RINGS; dc += 1) {
        const r = row + dr;
        const c = column + dc;
        if (r < 0 || c < 0 || r >= this.rows || c >= this.columns) continue;
        const index = r * this.columns + c;
        if (!Number.isFinite(route.distance[index])) continue;
        const cell = this.center(index);
        const distance = Math.hypot(cell.x - x, cell.z - z);
        if (distance < bestDistance) {
          best = index;
          bestDistance = distance;
        }
      }
    }
    return best;
  }

  // Vrai si on peut aller tout droit d'un point à un autre ; crouched autorise les
  // passages bas.
  isClear(from, to, crouched) {
    const length = Math.hypot(to.x - from.x, to.z - from.z);
    const steps = Math.ceil(length / (CELL / 2));
    for (let step = 1; step <= steps; step += 1) {
      const alpha = step / steps;
      const type = this.type[
        this.indexAt(from.x + (to.x - from.x) * alpha, from.z + (to.z - from.z) * alpha)
      ];
      if (type === BLOCKED || (!crouched && type === CROUCHING)) return false;
    }
    return true;
  }

  // Plus courts chemins de toutes les cases vers le sas, selon cellCost(index), le prix
  // d'une unité parcourue dans la case. next[i] est la case qui suit i (-1 au sas).
  routeToExit(cellCost) {
    const size = this.type.length;
    const distance = new Float64Array(size).fill(Infinity);
    const next = new Int32Array(size).fill(-1);
    const queue = new MinQueue();
    for (const goal of this.goals) {
      distance[goal] = 0;
      queue.push(goal, 0);
    }

    while (queue.size > 0) {
      const { item: current, priority } = queue.pop();
      if (priority > distance[current]) continue;
      const column = current % this.columns;
      const row = Math.floor(current / this.columns);
      const cost = cellCost(current);
      for (let dr = -1; dr <= 1; dr += 1) {
        for (let dc = -1; dc <= 1; dc += 1) {
          if ((dr === 0 && dc === 0) || !this.#isOpen(row + dr, column + dc)) continue;
          // Pas de diagonale qui rase un coin.
          if (dr !== 0 && dc !== 0) {
            if (!this.#isOpen(row, column + dc) || !this.#isOpen(row + dr, column)) continue;
          }
          const neighbor = (row + dr) * this.columns + column + dc;
          const total = priority + Math.hypot(dr, dc) * CELL * cost;
          if (total < distance[neighbor]) {
            distance[neighbor] = total;
            next[neighbor] = current;
            queue.push(neighbor, total);
          }
        }
      }
    }
    return { distance, next };
  }

  #isOpen(row, column) {
    return (
      row >= 0 &&
      column >= 0 &&
      row < this.rows &&
      column < this.columns &&
      this.type[row * this.columns + column] !== BLOCKED
    );
  }
}

// File de priorité (tas binaire).
class MinQueue {
  #entries = [];

  get size() {
    return this.#entries.length;
  }

  push(item, priority) {
    const entries = this.#entries;
    let index = entries.length;
    entries.push({ item, priority });
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (entries[parent].priority <= priority) break;
      entries[index] = entries[parent];
      index = parent;
    }
    entries[index] = { item, priority };
  }

  pop() {
    const entries = this.#entries;
    const top = entries[0];
    const last = entries.pop();
    if (entries.length === 0) return top;
    let index = 0;
    for (;;) {
      let child = 2 * index + 1;
      if (child >= entries.length) break;
      if (child + 1 < entries.length && entries[child + 1].priority < entries[child].priority) {
        child += 1;
      }
      if (entries[child].priority >= last.priority) break;
      entries[index] = entries[child];
      index = child;
    }
    entries[index] = last;
    return top;
  }
}

// La grille d'une carte est calculée une fois, puis partagée par tous les pilotes.
export function getGrid(map) {
  let grid = grids.get(map);
  if (!grid) {
    grid = new HangarGrid(map);
    grids.set(map, grid);
  }
  return grid;
}
