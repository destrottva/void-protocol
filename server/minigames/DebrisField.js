// Champ de débris de « Gravité Zéro » : 13 morceaux de coque flottant dans le vide, tous à
// la hauteur 0, séparés par des écarts de 2,5 unités qu'un saut franchit sous n'importe
// quelle gravité. Aucune rambarde : tout ce qui n'est pas un morceau est du vide.
// Repère : y vers le haut, la position d'un avatar est celle de ses pieds.

// Rectangles alignés sur les axes : { x0, x1, z0, z1 }.
const rect = (x0, x1, z0, z1) => Object.freeze({ x0, x1, z0, z1 });

export const PIECES = Object.freeze([
  // Noyau central.
  rect(-5, 5, -5, 5),
  // Anneau intérieur : quatre morceaux en croix, quatre en diagonale.
  rect(7.5, 14, -4, 4),
  rect(-14, -7.5, -4, 4),
  rect(-4, 4, -14, -7.5),
  rect(-4, 4, 7.5, 14),
  rect(6.5, 13, -13, -6.5),
  rect(-13, -6.5, -13, -6.5),
  rect(6.5, 13, 6.5, 13),
  rect(-13, -6.5, 6.5, 13),
  // Anneau extérieur : quatre îlots isolés au bout de la croix.
  rect(16.5, 22, -3, 3),
  rect(-22, -16.5, -3, 3),
  rect(-3, 3, -22, -16.5),
  rect(-3, 3, 16.5, 22),
]);

// Les huit morceaux de l'anneau intérieur accueillent les joueurs au départ.
export const SPAWN_PIECES = Object.freeze([1, 2, 3, 4, 5, 6, 7, 8]);

// Hauteur sous laquelle un avatar est perdu dans le vide.
export const KILL_HEIGHT = -12;

export const HALF_EXTENT = 24;

export function isSupported(x, z) {
  return PIECES.some((piece) => x >= piece.x0 && x <= piece.x1 && z >= piece.z0 && z <= piece.z1);
}

export function pieceCenter(index) {
  const piece = PIECES[index];
  return { x: (piece.x0 + piece.x1) / 2, z: (piece.z0 + piece.z1) / 2 };
}

// Indice du morceau qui porte le point (x, z), ou -1 dans le vide.
export function pieceAt(x, z) {
  return PIECES.findIndex(
    (piece) => x >= piece.x0 && x <= piece.x1 && z >= piece.z0 && z <= piece.z1,
  );
}

export function describeField() {
  return {
    pieces: PIECES.map((piece) => ({ ...piece })),
    spawnPieces: [...SPAWN_PIECES],
    killHeight: KILL_HEIGHT,
    extent: HALF_EXTENT,
  };
}
