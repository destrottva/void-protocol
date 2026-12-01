// Géométrie de « Bombardement Orbital » : autant de plateformes que de joueurs, disposées en
// cercle au-dessus du vide et tournées vers le centre, chacune avec ses deux murets
// d'énergie.
//
// Chaque plateforme est un trapèze (étroit côté centre, large à l'arrière) taillé pour que
// deux voisines se juxtaposent quand elles se touchent. Elle a son repère local : x vers la
// droite d'un joueur tourné vers le centre, z vers l'extérieur du cercle (l'arrière), y vers
// le haut, 0 sur le plancher. Les joueurs sont simulés dans ce repère, où murets et bords
// sont alignés sur les axes.

export const PLATFORM = Object.freeze({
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

// Rapprochement des plateformes : elles avancent sans s'arrêter jusqu'à se toucher.
export const APPROACH = Object.freeze({
  // Distance parcourue avant le contact (le rayon de départ dépasse celui du contact de cette valeur).
  travel: 6,
  // Vitesse de rapprochement du rayon (unités par seconde), puis gain par joueur éliminé.
  speed: 0.1,
  speedPerElimination: 0.12,
});

// Disque central : il apparaît quelque temps après le contact des plateformes, puis grandit.
export const DISK = Object.freeze({
  delayS: 2,
  growS: 2,
});

// Nombre minimal de secteurs du polygone formé par les plateformes.
const MIN_SIDES = 5;
// Distance du centre au bord avant du trou central, au moins.
const MIN_HOLE = 5;
// Largeur minimale du bord avant d'une plateforme (demi-largeur).
const MIN_HALF_FRONT = 3.6;
const EPSILON = 1e-6;

// Forme commune à toutes les plateformes d'une manche de count joueurs.
export function shapeFor(count) {
  const sides = Math.max(MIN_SIDES, count);
  const theta = Math.PI / sides;
  const tan = Math.tan(theta);
  const hole = Math.max(MIN_HOLE, MIN_HALF_FRONT / tan);
  const touchRadius = hole + PLATFORM.halfDepth;
  return {
    sides,
    tan,
    cos: Math.cos(theta),
    halfDepth: PLATFORM.halfDepth,
    halfFront: hole * tan,
    halfBack: (hole + 2 * PLATFORM.halfDepth) * tan,
    hole,
    touchRadius,
    diskRadius: hole / Math.cos(theta),
    // Vrai quand les plateformes voisines se jouxtent réellement au contact.
    ringClosed: count === sides,
    startRadius: touchRadius + APPROACH.travel,
  };
}

// Demi-largeur du trapèze à la profondeur z de son repère.
export function halfWidthAt(shape, z) {
  return (shape.touchRadius + z) * shape.tan;
}

export function arenaRadius(count) {
  return shapeFor(count).startRadius;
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

// Limites du rectangle où le centre d'un joueur est toujours sur sa plateforme.
export function boundsAt(shape) {
  const x = shape.halfFront - PLATFORM.margin;
  const z = PLATFORM.halfDepth - PLATFORM.margin;
  return { minX: -x, maxX: x, minZ: -z, maxZ: z };
}

// Place une plateforme sur le cercle de rayon radius.
export function placePlatform(platform, radius) {
  platform.x = Math.sin(platform.angle) * radius;
  platform.z = Math.cos(platform.angle) * radius;
}

// Vrai quand le point local (x, z) est dans le trapèze, élargi de slack.
export function inTrapezoid(shape, x, z, slack = 0) {
  return Math.abs(z) <= shape.halfDepth + slack && Math.abs(x) <= halfWidthAt(shape, z) + slack;
}

// Vrai quand le centre d'un joueur peut se tenir en (x, z) (repère du monde). ring :
// { linked, disk } : les plateformes se touchent (leurs parois latérales tombent si l'anneau
// est fermé) et le disque central a grandi de la fraction disk (0 à 1 : à 1, les parois
// avant tombent aussi). Tout le reste est interdit : on ne tombe jamais dans le vide.
export function isWalkable(shape, platforms, ring, x, z) {
  const side = ring.linked && shape.ringClosed ? 0 : PLATFORM.margin / shape.cos;
  const front = ring.disk >= 1 ? 0 : PLATFORM.margin;
  for (const platform of platforms) {
    const local = toLocal(platform, { x, y: 0, z });
    if (local.z > shape.halfDepth - PLATFORM.margin + EPSILON || local.z < -shape.halfDepth + front - EPSILON) continue;
    if (Math.abs(local.x) <= halfWidthAt(shape, local.z) - side + EPSILON) return true;
  }
  if (ring.disk > 0) {
    const reach = shape.diskRadius * Math.min(1, ring.disk) - (shape.ringClosed ? 0 : PLATFORM.margin);
    if (Math.hypot(x, z) <= reach + EPSILON) return true;
  }
  return false;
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
