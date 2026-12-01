// Salle de réacteur de « Noyau Instable » : deux niveaux, des rampes, des tremplins et des
// piliers qui brisent les lignes de vue. Repère : y vers le haut. Le sol est à 0, les
// passerelles sont à 4. Les boîtes servent aux collisions et à l'affichage.

export const HALL = Object.freeze({ halfX: 22, halfZ: 22, height: 14 });

// Limites du centre d'un avatar.
export const BOUNDS = Object.freeze({
  minX: -HALL.halfX + 0.5,
  maxX: HALL.halfX - 0.5,
  minZ: -HALL.halfZ + 0.5,
  maxZ: HALL.halfZ - 0.5,
});

export const UPPER_LEVEL = 4;
const SLAB = 0.4;

const box = (kind, x0, x1, z0, z1, y0, y1) => ({ kind, x0, x1, y0, y1, z0, z1 });
const deck = (x0, x1, z0, z1) => box('deck', x0, x1, z0, z1, UPPER_LEVEL - SLAB, UPPER_LEVEL);
const around = (kind, x, z, halfX, halfZ, height) =>
  box(kind, x - halfX, x + halfX, z - halfZ, z + halfZ, 0, height);

// Passerelles : deux galeries latérales reliées par un pont qui enjambe le cœur du réacteur.
export const DECKS = Object.freeze([
  deck(-21.5, -15, -12, 12),
  deck(15, 21.5, -12, 12),
  deck(-15, 15, -1.5, 1.5),
]);

export const BOXES = Object.freeze([
  ...DECKS,
  // Cœur du réacteur, sous le pont.
  around('core', 0, 0, 2, 2, UPPER_LEVEL - SLAB - 0.1),
  // Piliers pleine hauteur.
  around('pillar', -7, -10, 1, 1, 12),
  around('pillar', 7, -10, 1, 1, 12),
  around('pillar', -7, 10, 1, 1, 12),
  around('pillar', 7, 10, 1, 1, 12),
  // Caisses de couverture.
  around('crate', -6, -14, 1.2, 1.2, 1.6),
  around('crate', 6, -14, 1.2, 1.2, 1.6),
  around('crate', -6, 14, 1.2, 1.2, 1.6),
  around('crate', 6, 14, 1.2, 1.2, 1.6),
  around('crate', -11, 0, 1, 1, 1.4),
  around('crate', 11, 0, 1, 1, 1.4),
]);

// Rampes : le sol monte de 0 (en zLow) à `height` (en zHigh), puis reste à `height` jusqu'à
// zTop, qui touche le bord de la passerelle. Le palier évite que la passerelle ne bloque
// l'avatar avant qu'il n'ait atteint sa hauteur.
export const RAMPS = Object.freeze([
  { x0: -21.5, x1: -17.5, zLow: -20, zHigh: -13, zTop: -12, height: UPPER_LEVEL },
  { x0: -21.5, x1: -17.5, zLow: 20, zHigh: 13, zTop: 12, height: UPPER_LEVEL },
  { x0: 17.5, x1: 21.5, zLow: -20, zHigh: -13, zTop: -12, height: UPPER_LEVEL },
  { x0: 17.5, x1: 21.5, zLow: 20, zHigh: 13, zTop: 12, height: UPPER_LEVEL },
]);

// Tremplins lumineux : propulsent un avatar qui marche dessus, avec une poussée horizontale
// vers la passerelle voisine.
export const PADS = Object.freeze([
  { x: -12, z: -7, radius: 1.3, pushX: -6, pushZ: 0 },
  { x: 12, z: -7, radius: 1.3, pushX: 6, pushZ: 0 },
  { x: -12, z: 7, radius: 1.3, pushX: -6, pushZ: 0 },
  { x: 12, z: 7, radius: 1.3, pushX: 6, pushZ: 0 },
]);

export const PAD_LAUNCH = 17;

// Points de départ, regardant vers le centre.
export const SPAWNS = Object.freeze([
  { x: -12, z: -14 },
  { x: 12, z: 14 },
  { x: 12, z: -14 },
  { x: -12, z: 14 },
  { x: 0, z: -15 },
  { x: 0, z: 15 },
  { x: -14, z: 0 },
  { x: 14, z: 0 },
]);

function rampHeight(ramp, x, z) {
  if (x < ramp.x0 || x > ramp.x1) return null;
  const direction = Math.sign(ramp.zHigh - ramp.zLow);
  const along = (z - ramp.zLow) * direction;
  const length = Math.abs(ramp.zHigh - ramp.zLow);
  const landing = Math.abs(ramp.zTop - ramp.zHigh);
  if (along < 0 || along > length + landing) return null;
  return Math.min(1, along / length) * ramp.height;
}

// Hauteur du sol (rampes comprises) sous le point (x, z). Les boîtes sont gérées à part.
export function floorAt(x, z) {
  let height = 0;
  for (const ramp of RAMPS) {
    const value = rampHeight(ramp, x, z);
    if (value !== null && value > height) height = value;
  }
  return height;
}

// Le tremplin sous le point (x, z), ou null.
export function padAt(x, z) {
  return (
    PADS.find((pad) => Math.hypot(x - pad.x, z - pad.z) < pad.radius) ?? null
  );
}

// Description envoyée au client (affichage de la salle).
export function describeArena() {
  return {
    halfX: HALL.halfX,
    halfZ: HALL.halfZ,
    height: HALL.height,
    upperLevel: UPPER_LEVEL,
    boxes: BOXES.map((item) => ({ ...item })),
    ramps: RAMPS.map((ramp) => ({ ...ramp })),
    pads: PADS.map((pad) => ({ ...pad })),
  };
}
