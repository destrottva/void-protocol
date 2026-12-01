// Trajectoires et contacts des orbes de « Bombardement Orbital ». Le serveur s'en sert pour
// juger les tirs, et le pilote des bots pour les anticiper et viser.

import { PLATFORM, halfWidthAt, toLocal } from './OrbitalArena.js';
import { rayCylinder, traceScenery } from './shared/boxPhysics.js';

export const ORB = Object.freeze({
  radius: 0.25,
  gravity: 5,
  // Vitesse d'un tir sans charge, d'un tir presque chargé et d'un Super Tir.
  minSpeed: 26,
  maxSpeed: 36,
  superSpeed: 52,
  // Une orbe est perdue dans le vide sous cette hauteur, au-delà de cette distance hors du
  // cercle des plateformes, ou après ce temps de vol (secondes).
  voidHeight: -10,
  voidMargin: 25,
  maxFlight: 4,
});

// Volume englobant bien plus grand que l'arène, pour tester une boîte isolée.
const EVERYWHERE = Object.freeze({ x0: -1e4, x1: 1e4, y0: -1e4, y1: 1e4, z0: -1e4, z1: 1e4 });
// Le trapèze d'une plateforme est approché par des tranches de cette profondeur.
const SLICES = 8;

// charge : fraction de la charge complète, de 0 à 1. Une charge complète fait un Super Tir.
export function throwSpeed(charge) {
  if (charge >= 1) return ORB.superSpeed;
  return ORB.minSpeed + (ORB.maxSpeed - ORB.minSpeed) * Math.max(0, charge);
}

// Position et vitesse d'une orbe après dt secondes de vol libre.
export function advanceOrb({ x, y, z, vx, vy, vz }, dt) {
  return {
    x: x + vx * dt,
    y: y + vy * dt - (ORB.gravity * dt * dt) / 2,
    z: z + vz * dt,
    vx,
    vy: vy - ORB.gravity * dt,
    vz,
  };
}

export function isLost({ x, y, z }, arenaRadius) {
  return y < ORB.voidHeight || Math.hypot(x, z) > arenaRadius + ORB.voidMargin;
}

// Segment parcouru pendant un pas : origine, direction unitaire et longueur.
function segment(from, to) {
  const x = to.x - from.x;
  const y = to.y - from.y;
  const z = to.z - from.z;
  const length = Math.hypot(x, y, z);
  if (length < 1e-9) return null;
  return { origin: from, direction: { x: x / length, y: y / length, z: z / length }, length };
}

// Fraction du segment (de 0 à 1) où il entre dans un cylindre vertical, ou null.
export function cylinderContact(from, to, cylinder) {
  const path = segment(from, to);
  if (!path) return null;
  const distance = rayCylinder(path.origin, path.direction, cylinder);
  return distance !== null && distance <= path.length ? distance / path.length : null;
}

// Même chose pour une boîte alignée sur les axes, élargie du rayon de l'orbe.
function boxContact(from, to, box) {
  const path = segment(from, to);
  if (!path) return null;
  const grown = {
    x0: box.x0 - ORB.radius,
    x1: box.x1 + ORB.radius,
    y0: box.y0 - ORB.radius,
    y1: box.y1 + ORB.radius,
    z0: box.z0 - ORB.radius,
    z1: box.z1 + ORB.radius,
  };
  const distance = traceScenery(path.origin, path.direction, [grown], EVERYWHERE);
  return distance <= path.length ? distance / path.length : null;
}

// Premier élément du décor rencontré entre deux positions (repère du monde) :
// { fraction, surface: 'cover' | 'platform', cover } (cover : indice du muret), ou null.
// shape : forme des plateformes (voir shapeFor) ; disk : rayon du disque central (0 : absent) ;
// covers : les murets (repère de leur plateforme) ; isStanding(indice) écarte les détruits ;
// isUp(indice) écarte les plateformes tombées.
export function sceneryContact(from, to, { shape, disk = 0, platforms, covers, isStanding, isUp = () => true }) {
  let first = null;
  const keep = (fraction, surface, cover) => {
    if (fraction !== null && (first === null || fraction < first.fraction)) {
      first = { fraction, surface, cover };
    }
  };

  const step = (2 * shape.halfDepth) / SLICES;
  const slabs = Array.from({ length: SLICES }, (_, slice) => {
    const z0 = -shape.halfDepth + slice * step;
    const half = halfWidthAt(shape, z0 + step / 2);
    return { x0: -half, x1: half, y0: -PLATFORM.thickness, y1: 0, z0, z1: z0 + step };
  });
  // Une plateforme trop éloignée du segment ne peut pas être touchée.
  const platformReach = Math.hypot(shape.halfBack + ORB.radius, shape.halfDepth + ORB.radius);
  const reach = platformReach + Math.hypot(to.x - from.x, to.z - from.z);
  platforms.forEach((platform, index) => {
    if (!isUp(index)) return;
    if (Math.hypot(from.x - platform.x, from.z - platform.z) > reach) return;
    const a = toLocal(platform, from);
    const b = toLocal(platform, to);
    for (const slab of slabs) keep(boxContact(a, b, slab), 'platform', null);
    for (let cover = index * 2; cover < index * 2 + 2; cover += 1) {
      if (isStanding(cover)) keep(boxContact(a, b, covers[cover]), 'cover', cover);
    }
  });
  if (disk > 0) {
    const path = segment(from, to);
    const body = { x: 0, z: 0, y0: -PLATFORM.thickness - ORB.radius, y1: ORB.radius, radius: disk + ORB.radius };
    const distance = path ? rayCylinder(path.origin, path.direction, body) : null;
    if (distance !== null && distance <= path.length) keep(distance / path.length, 'platform', null);
  }
  return first;
}

// Orientation du regard pour atteindre, avec un tir de vitesse speed parti de origin, une
// cible située en target et animée de la vitesse velocity.
export function solveAim(origin, target, velocity, speed) {
  let time = Math.hypot(target.x - origin.x, target.y - origin.y, target.z - origin.z) / speed;
  let x = 0;
  let y = 0;
  let z = 0;
  // Le temps de vol dépend du point visé, qui dépend du temps de vol : quelques itérations
  // suffisent à les accorder.
  for (let pass = 0; pass < 4; pass += 1) {
    x = target.x + velocity.x * time - origin.x;
    z = target.z + velocity.z * time - origin.z;
    y = target.y - origin.y + (ORB.gravity * time * time) / 2;
    time = Math.hypot(x, y, z) / speed;
  }
  return { yaw: Math.atan2(-x, -z), pitch: Math.atan2(y, Math.hypot(x, z)) };
}
