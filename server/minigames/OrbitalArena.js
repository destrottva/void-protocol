// Géométrie de « Bombardement Orbital » : autant de plateformes que de joueurs, disposées en
// cercle au-dessus du vide et tournées vers le centre, chacune avec ses deux murets
// d'énergie.
//
// Chaque plateforme a son repère local : x vers la droite d'un joueur tourné vers le centre,
// z vers l'extérieur du cercle (l'arrière), y vers le haut, 0 sur le plancher. Les joueurs
// sont simulés dans ce repère, où murets et bords sont alignés sur les axes.

export const PLATFORM = Object.freeze({
  halfWidth: 4,
  halfDepth: 3,
  thickness: 0.6,
  // Distance minimale entre le centre d'un joueur et le bord (parois invisibles).
  margin: 0.5,
});

export const COVER = Object.freeze({
  offsetX: 2.3,
  z: -1.8,
  width: 1.8,
  height: 1.1,
  depth: 0.35,
  health: 2,
});

// Position de départ dans le repère de la plateforme.
export const SPAWN = Object.freeze({ x: 0, z: 0.5 });

// Rayon minimal du cercle au départ, et écart visé entre les centres de deux plateformes
// voisines.
const MIN_RADIUS = 14;
const NEIGHBOUR_SPACING = 16;

// Rapprochement des plateformes : le cercle se resserre pendant la manche.
export const APPROACH = Object.freeze({
  // Rayon d'un duel : environ 10 d'un bord à l'autre entre deux plateformes opposées.
  duelRadius: 8,
  // Écart minimal entre les centres de deux plateformes voisines encore en jeu.
  minSpacing: 9.5,
  // Vitesse de rapprochement du rayon (unités par seconde), puis gain par joueur éliminé.
  speed: 0.1,
  speedPerElimination: 0.12,
});

export function arenaRadius(count) {
  if (count < 2) return MIN_RADIUS;
  return Math.max(MIN_RADIUS, NEIGHBOUR_SPACING / (2 * Math.sin(Math.PI / count)));
}

// Une plateforme par propriétaire, dans l'ordre donné. angle est aussi le lacet d'un joueur
// qui regarde le centre.
export function createPlatforms(ownerIds) {
  const radius = arenaRadius(ownerIds.length);
  return ownerIds.map((owner, index) => {
    const angle = (index / ownerIds.length) * Math.PI * 2;
    return { owner, angle, x: Math.sin(angle) * radius, z: Math.cos(angle) * radius };
  });
}

// Deux murets par plateforme, dans son repère : celui de gauche puis celui de droite.
export function createCovers(platformCount) {
  return Array.from({ length: platformCount * 2 }, (_, index) => {
    const x = (index % 2 === 0 ? -1 : 1) * COVER.offsetX;
    return {
      platform: Math.floor(index / 2),
      x0: x - COVER.width / 2,
      x1: x + COVER.width / 2,
      y0: 0,
      y1: COVER.height,
      z0: COVER.z - COVER.depth / 2,
      z1: COVER.z + COVER.depth / 2,
    };
  });
}

// Limites du centre d'un joueur sur sa plateforme.
export function boundsAt() {
  const x = PLATFORM.halfWidth - PLATFORM.margin;
  const z = PLATFORM.halfDepth - PLATFORM.margin;
  return { minX: -x, maxX: x, minZ: -z, maxZ: z };
}

// Place une plateforme sur le cercle de rayon radius.
export function placePlatform(platform, radius) {
  platform.x = Math.sin(platform.angle) * radius;
  platform.z = Math.cos(platform.angle) * radius;
}

// Rayon que le cercle peut atteindre au plus près, d'après les angles des plateformes encore
// en jeu : celui d'un duel, ou davantage pour que deux voisines gardent leur écart. null
// quand il reste moins de deux plateformes (le cercle ne bouge plus).
export function closestRadius(angles) {
  if (angles.length < 2) return null;
  const sorted = [...angles].sort((a, b) => a - b);
  let smallest = Infinity;
  sorted.forEach((angle, index) => {
    const next = index + 1 < sorted.length ? sorted[index + 1] : sorted[0] + Math.PI * 2;
    smallest = Math.min(smallest, next - angle);
  });
  const spacing = APPROACH.minSpacing / (2 * Math.sin(Math.min(smallest, Math.PI) / 2));
  return Math.max(APPROACH.duelRadius, spacing);
}

// Rotation d'un vecteur horizontal d'un angle autour de la verticale. Les entrées d'un joueur
// (x vers la droite, z vers l'arrière) passent ainsi dans le repère du monde avec son lacet.
export function turn({ x, z }, angle) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return { x: x * cos + z * sin, z: z * cos - x * sin };
}

// Point du repère d'une plateforme -> repère du monde.
export function toWorld(platform, { x, y, z }) {
  const offset = turn({ x, z }, platform.angle);
  return { x: platform.x + offset.x, y, z: platform.z + offset.z };
}

// Point du repère du monde -> repère d'une plateforme.
export function toLocal(platform, { x, y, z }) {
  const local = turn({ x: x - platform.x, z: z - platform.z }, -platform.angle);
  return { x: local.x, y, z: local.z };
}

// Lacet 0 : regard vers les z négatifs. Tangage positif : regard vers le haut.
export function aimDirection(yaw, pitch) {
  return {
    x: -Math.sin(yaw) * Math.cos(pitch),
    y: Math.sin(pitch),
    z: -Math.cos(yaw) * Math.cos(pitch),
  };
}
