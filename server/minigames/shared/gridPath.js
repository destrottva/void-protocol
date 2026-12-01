// Recherche de chemin sur une grille de tuiles, pour les pilotes de bots des mini-jeux dont
// le décor est un quadrillage (labyrinthe, plateforme à dalles). Les déplacements se font
// dans les quatre directions ; le chemin le plus court en nombre de tuiles est renvoyé.

const STEPS = Object.freeze([
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
]);

// isOpen(column, row) dit si une tuile est praticable (hors grille : jamais).
// Renvoie les tuiles à traverser, départ exclu et arrivée incluse, ou null si aucun chemin
// n'existe. Un départ égal à l'arrivée donne un chemin vide.
export function findPath(isOpen, columns, rows, from, to) {
  if (from.column === to.column && from.row === to.row) return [];
  if (!isOpen(to.column, to.row)) return null;

  const key = (column, row) => row * columns + column;
  const previous = new Map([[key(from.column, from.row), null]]);
  const queue = [from];
  for (let head = 0; head < queue.length; head += 1) {
    const current = queue[head];
    for (const [dc, dr] of STEPS) {
      const column = current.column + dc;
      const row = current.row + dr;
      if (column < 0 || row < 0 || column >= columns || row >= rows) continue;
      if (previous.has(key(column, row)) || !isOpen(column, row)) continue;
      previous.set(key(column, row), current);
      if (column === to.column && row === to.row) return rebuild(previous, key, to, from);
      queue.push({ column, row });
    }
  }
  return null;
}

function rebuild(previous, key, to, from) {
  const path = [];
  let cursor = to;
  while (cursor && !(cursor.column === from.column && cursor.row === from.row)) {
    path.push({ column: cursor.column, row: cursor.row });
    cursor = previous.get(key(cursor.column, cursor.row));
  }
  return path.reverse();
}

// Tuile (colonne, ligne) qui contient le point (x, z) d'une grille centrée en (0, 0).
export function tileOf(x, z, half, tile) {
  return { column: Math.floor((x + half) / tile), row: Math.floor((z + half) / tile) };
}

export function tileCenterOf(column, row, half, tile) {
  return { x: -half + (column + 0.5) * tile, z: -half + (row + 0.5) * tile };
}
