// Plateforme de « Pluie de Météores » : un disque de rayon 20 découpé en plaques carrées de
// 3 × 3 que les impacts détruisent définitivement. Repère : y vers le haut, la position d'un
// avatar est celle de ses pieds ; la plateforme est à la hauteur 0.

export const RADIUS = 20;
export const PLATE_SIZE = 3;
export const GRID = 14;
// Hauteur sous laquelle un avatar est perdu dans le vide.
export const KILL_HEIGHT = -12;

const ORIGIN = -(GRID * PLATE_SIZE) / 2;

// Les plaques dont le centre est dans le disque : indice = ligne * GRID + colonne.
const PLATES = [];
for (let row = 0; row < GRID; row += 1) {
  for (let column = 0; column < GRID; column += 1) {
    const x = ORIGIN + (column + 0.5) * PLATE_SIZE;
    const z = ORIGIN + (row + 0.5) * PLATE_SIZE;
    if (Math.hypot(x, z) <= RADIUS) PLATES.push({ index: row * GRID + column, column, row, x, z });
  }
}

export const PLATE_COUNT = PLATES.length;

export function plateList() {
  return PLATES;
}

// Indice (dans la grille) de la plaque qui porte (x, z), ou -1 hors de la grille.
export function plateIndexAt(x, z) {
  const column = Math.floor((x - ORIGIN) / PLATE_SIZE);
  const row = Math.floor((z - ORIGIN) / PLATE_SIZE);
  if (column < 0 || row < 0 || column >= GRID || row >= GRID) return -1;
  return row * GRID + column;
}

export function plateCenter(index) {
  const column = index % GRID;
  const row = Math.floor(index / GRID);
  return { x: ORIGIN + (column + 0.5) * PLATE_SIZE, z: ORIGIN + (row + 0.5) * PLATE_SIZE };
}

// `alive` : Uint8Array de GRID × GRID (1 = plaque en place).
export function isSupportedBy(alive, x, z) {
  const index = plateIndexAt(x, z);
  return index >= 0 && alive[index] === 1;
}

export function initialPlates() {
  const alive = new Uint8Array(GRID * GRID);
  for (const plate of PLATES) alive[plate.index] = 1;
  return alive;
}

export function encodePlates(alive) {
  return PLATES.map((plate) => (alive[plate.index] ? '1' : '0')).join('');
}

export function describeArena() {
  return {
    radius: RADIUS,
    plateSize: PLATE_SIZE,
    grid: GRID,
    killHeight: KILL_HEIGHT,
    plates: PLATES.map((plate) => ({
      index: plate.index,
      x: plate.x,
      z: plate.z,
    })),
  };
}
