// Pont extérieur endommagé d'un croiseur spatial, balayé par une tempête de radiations.
// Un dôme énergétique se déplace et rétrécit : seul son intérieur protège. Repère : y vers le
// haut ; le centre du pont est en (0, 0). Les boîtes servent aux collisions et à l'affichage.

export const DECK = Object.freeze({ halfX: 32, halfZ: 22, height: 16 });

// Limites du centre d'un avatar (le pont est ceint de garde-corps invisibles).
export const BOUNDS = Object.freeze({
  minX: -DECK.halfX + 0.5,
  maxX: DECK.halfX - 0.5,
  minZ: -DECK.halfZ + 0.5,
  maxZ: DECK.halfZ - 0.5,
});

const box = (kind, x, z, halfX, halfZ, height) => ({
  kind,
  x0: x - halfX,
  x1: x + halfX,
  y0: 0,
  y1: height,
  z0: z - halfZ,
  z1: z + halfZ,
});

export const BOXES = Object.freeze([
  // Caisses de cargaison.
  box('crate', -16, -8, 1.2, 1.2, 1.6),
  box('crate', 16, 8, 1.2, 1.2, 1.6),
  box('crate', -20, 10, 1, 1, 1.4),
  box('crate', 21, -11, 1, 1, 1.4),
  box('crate', 0, -15, 1.2, 1.2, 1.8),
  box('crate', 0, 15, 1.2, 1.2, 1.8),
  // Murets bas : on les franchit d'un saut.
  box('wall', -10, -13, 2.5, 0.3, 1.1),
  box('wall', 10, 13, 2.5, 0.3, 1.1),
  box('wall', -11, 12, 0.3, 2.5, 1.1),
  box('wall', 11, -12, 0.3, 2.5, 1.1),
  box('wall', -24, -3, 0.3, 3, 1.1),
  box('wall', 24, 3, 0.3, 3, 1.1),
  // Gros débris de coque.
  box('debris', -26, 16, 2, 2, 2.6),
  box('debris', 26, -16, 2, 2, 2.6),
  box('debris', -27, -16, 1.6, 1.6, 2.2),
  box('debris', 27, 16, 1.6, 1.6, 2.2),
].map((item) => Object.freeze(item)));

export const DOME = Object.freeze({
  startRadius: 12,
  minRadius: 2.2,
  // Instants (ms depuis le « GO ») où le dôme commence puis finit de rétrécir.
  shrinkStartMs: 6_000,
  shrinkEndMs: 105_000,
  // Déplacement du dôme.
  speed: 1.8,
  turnRate: 0.9,
  waypointReach: 1.5,
  margin: 6,
});

// Départs : un anneau de rayon 9 autour du centre, tourné vers lui.
export const SPAWN_RING = 9;

// Rayon du dôme au temps de jeu `timeMs`.
export function domeRadiusAt(timeMs) {
  if (timeMs <= DOME.shrinkStartMs) return DOME.startRadius;
  if (timeMs >= DOME.shrinkEndMs) return DOME.minRadius;
  const alpha = (timeMs - DOME.shrinkStartMs) / (DOME.shrinkEndMs - DOME.shrinkStartMs);
  return DOME.startRadius + (DOME.minRadius - DOME.startRadius) * alpha;
}

// Description envoyée au client (affichage du pont).
export function describeArena() {
  return {
    halfX: DECK.halfX,
    halfZ: DECK.halfZ,
    height: DECK.height,
    boxes: BOXES.map((item) => ({ ...item })),
  };
}
