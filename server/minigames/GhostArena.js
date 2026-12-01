// Labyrinthe de coursives et de salles de serveurs de « Protocole Fantôme ». Le plan est tiré
// au hasard à chaque manche : un labyrinthe parfait (tous les points sont reliés), auquel on
// ajoute des boucles pour qu'on puisse contourner, et quelques salles de serveurs. Repère : y
// vers le haut ; le centre du plan est en (0, 0). Les boîtes servent aux collisions et à
// l'affichage.

// 8 x 8 cellules, chacune séparée de sa voisine par une tuile de mur ou de passage : le plan
// compte donc 17 x 17 tuiles.
export const GRID = Object.freeze({ cells: 8, tile: 3.5, wallHeight: 4.2 });

export const SIZE = GRID.cells * 2 + 1;
export const HALF = (SIZE * GRID.tile) / 2;

// Limites du centre d'un avatar.
export const BOUNDS = Object.freeze({
  minX: -HALF + 0.5,
  maxX: HALF - 0.5,
  minZ: -HALF + 0.5,
  maxZ: HALF - 0.5,
});

const LOOPS = 20;
const ROOMS = 3;
const DIRECTIONS = Object.freeze([
  [0, -2],
  [2, 0],
  [0, 2],
  [-2, 0],
]);

function shuffled(items, random) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

// Creuse un labyrinthe parfait par parcours en profondeur depuis la cellule (1, 1).
function carveMaze(open, random) {
  const stack = [[1, 1]];
  open[1][1] = true;
  while (stack.length > 0) {
    const [column, row] = stack[stack.length - 1];
    const next = shuffled(DIRECTIONS, random).find(([dc, dr]) => {
      const c = column + dc;
      const r = row + dr;
      return c > 0 && r > 0 && c < SIZE - 1 && r < SIZE - 1 && !open[r][c];
    });
    if (!next) {
      stack.pop();
      continue;
    }
    const [dc, dr] = next;
    open[row + dr / 2][column + dc / 2] = true;
    open[row + dr][column + dc] = true;
    stack.push([column + dc, row + dr]);
  }
}

// Perce des murs entre deux couloirs voisins : le labyrinthe n'a plus d'impasse unique.
function addLoops(open, random) {
  let added = 0;
  for (let attempt = 0; attempt < 400 && added < LOOPS; attempt += 1) {
    const column = 1 + Math.floor(random() * (SIZE - 2));
    const row = 1 + Math.floor(random() * (SIZE - 2));
    if (open[row][column] || column % 2 === row % 2) continue;
    const horizontal = row % 2 === 1;
    const before = horizontal ? open[row][column - 1] : open[row - 1][column];
    const after = horizontal ? open[row][column + 1] : open[row + 1][column];
    if (!before || !after) continue;
    open[row][column] = true;
    added += 1;
  }
}

// Salles de serveurs : 3 x 3 tuiles dégagées, sauf le pilier central (une tuile de mur
// qui sert de couverture).
function carveRooms(open, random) {
  const spots = Math.floor((SIZE - 3) / 2);
  const taken = new Set();
  for (let index = 0; index < ROOMS; index += 1) {
    let spot = null;
    for (let attempt = 0; attempt < 20 && !spot; attempt += 1) {
      const column = 1 + 2 * Math.floor(random() * spots);
      const row = 1 + 2 * Math.floor(random() * spots);
      if (!taken.has(`${column},${row}`)) spot = { column, row };
    }
    if (!spot) continue;
    taken.add(`${spot.column},${spot.row}`);
    for (let dr = 0; dr < 3; dr += 1) {
      for (let dc = 0; dc < 3; dc += 1) {
        if (dc === 1 && dr === 1) continue;
        open[spot.row + dr][spot.column + dc] = true;
      }
    }
  }
}

// Fusionne les tuiles de mur d'une même ligne en boîtes.
function buildBoxes(open) {
  const boxes = [];
  const { tile, wallHeight } = GRID;
  for (let row = 0; row < SIZE; row += 1) {
    let start = -1;
    for (let column = 0; column <= SIZE; column += 1) {
      const wall = column < SIZE && !open[row][column];
      if (wall && start < 0) start = column;
      if (!wall && start >= 0) {
        boxes.push(
          Object.freeze({
            kind: 'wall',
            x0: -HALF + start * tile,
            x1: -HALF + column * tile,
            y0: 0,
            y1: wallHeight,
            z0: -HALF + row * tile,
            z1: -HALF + (row + 1) * tile,
          }),
        );
        start = -1;
      }
    }
  }
  return boxes;
}

// Nouveau plan : { open, tiles, boxes }. `tiles` est une liste de chaînes, '#' pour un mur et
// '.' pour un sol libre.
export function generateArena(random = Math.random) {
  const open = Array.from({ length: SIZE }, () => new Array(SIZE).fill(false));
  carveMaze(open, random);
  addLoops(open, random);
  carveRooms(open, random);
  return Object.freeze({
    open,
    tiles: open.map((line) => line.map((value) => (value ? '.' : '#')).join('')),
    boxes: Object.freeze(buildBoxes(open)),
  });
}

export function tileCenter(column, row) {
  return {
    x: -HALF + (column + 0.5) * GRID.tile,
    z: -HALF + (row + 0.5) * GRID.tile,
  };
}

// Points de départ : les cellules les plus éloignées les unes des autres, dans un ordre
// aléatoire pour le premier choix.
export function pickSpawns(arena, count, random = Math.random) {
  const cells = [];
  for (let row = 1; row < SIZE; row += 2) {
    for (let column = 1; column < SIZE; column += 2) {
      if (arena.open[row][column]) cells.push(tileCenter(column, row));
    }
  }
  const chosen = [cells[Math.floor(random() * cells.length)]];
  while (chosen.length < count) {
    let best = null;
    let bestDistance = -1;
    for (const cell of cells) {
      const distance = Math.min(...chosen.map((spawn) => Math.hypot(spawn.x - cell.x, spawn.z - cell.z)));
      if (distance > bestDistance) {
        best = cell;
        bestDistance = distance;
      }
    }
    chosen.push(best);
  }
  return chosen;
}

// Description envoyée au client (affichage du labyrinthe).
export function describeArena(arena) {
  return {
    half: HALF,
    tile: GRID.tile,
    size: SIZE,
    height: GRID.wallHeight,
    tiles: [...arena.tiles],
    boxes: arena.boxes.map((item) => ({ ...item })),
  };
}
