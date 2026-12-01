// Longue salle des machines surveillée par la Sentinelle, une tourelle IA géante fixée au mur
// du fond. Les joueurs partent à l'opposé et doivent franchir la ligne du terminal d'arrêt.
// Repère : y vers le haut ; la salle s'étend sur z de -40 (Sentinelle) à +40 (départ).
// Les boîtes servent aux collisions, aux lignes de vue de la Sentinelle et à l'affichage.

export const HALL = Object.freeze({ halfX: 12, z0: -40, z1: 40, height: 12 });

// Limites du centre d'un avatar.
export const BOUNDS = Object.freeze({
  minX: -HALL.halfX + 0.5,
  maxX: HALL.halfX - 0.5,
  minZ: HALL.z0 + 0.5,
  maxZ: HALL.z1 - 0.5,
});

// Œil de la Sentinelle, au fond de la salle.
export const SENTINEL = Object.freeze({ x: 0, y: 7, z: -39 });

// Ligne de départ des joueurs, et ligne du terminal : la franchir met à l'abri.
export const START_Z = 35;
export const FINISH_Z = -33;

// Volume de la salle, pour le lancer de rayon.
export const VOLUME = Object.freeze({
  x0: -HALL.halfX,
  x1: HALL.halfX,
  y0: 0,
  y1: HALL.height,
  z0: HALL.z0,
  z1: HALL.z1,
});

const box = (kind, x, z, halfX, halfZ, height) =>
  Object.freeze({
    kind,
    x0: x - halfX,
    x1: x + halfX,
    y0: 0,
    y1: height,
    z0: z - halfZ,
    z1: z + halfZ,
  });

const crate = (x, z) => box('crate', x, z, 1.2, 1.2, 2.6);
const column = (x, z) => box('column', x, z, 1, 1, HALL.height);

export const BOXES = Object.freeze([
  // Colonnes pleine hauteur : un abri total contre l'œil.
  column(-6, 24),
  column(6, 24),
  column(-6, -8),
  column(6, -8),
  column(-6, -24),
  column(6, -24),
  // Caisses de maintenance empilées.
  crate(-4, 28),
  crate(5, 28),
  crate(-9, 20),
  crate(0, 20),
  crate(9, 20),
  crate(-5, 12),
  crate(6, 12),
  crate(-9, 4),
  crate(3, 4),
  crate(10, 4),
  crate(-3, -4),
  crate(7, -4),
  crate(-8, -12),
  crate(1, -12),
  crate(9, -12),
  crate(-5, -20),
  crate(5, -20),
  crate(-9, -28),
  crate(-1, -28),
  crate(8, -28),
  // Console du terminal d'arrêt, derrière la ligne d'arrivée.
  box('console', 0, -37.2, 3, 0.8, 1.4),
]);

// Description envoyée au client (affichage de la salle).
export function describeArena() {
  return {
    halfX: HALL.halfX,
    z0: HALL.z0,
    z1: HALL.z1,
    height: HALL.height,
    startZ: START_Z,
    finishZ: FINISH_Z,
    sentinel: { ...SENTINEL },
    boxes: BOXES.map((item) => ({ ...item })),
  };
}
