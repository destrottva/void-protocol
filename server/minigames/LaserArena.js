// Anneau de confinement de « Balayage Laser » : un disque de sol entouré d'un champ d'énergie,
// un pilier central qui émet les faisceaux, et des dalles électrifiables réparties en
// couronnes et en secteurs. Repère : y vers le haut ; le centre de l'arène est en (0, 0).

import { wrapAngle } from './shared/fpsMath.js';

export const ARENA = Object.freeze({
  radius: 18,
  // Le centre d'un avatar reste à 0,5 du champ d'énergie.
  walkRadius: 17.5,
  height: 12,
  pillarHalf: 1.5,
  pillarHeight: 6,
});

export const BOUNDS = Object.freeze({
  minX: -ARENA.walkRadius,
  maxX: ARENA.walkRadius,
  minZ: -ARENA.walkRadius,
  maxZ: ARENA.walkRadius,
});

// Le pilier central, seule boîte de collision.
export const BOXES = Object.freeze([
  Object.freeze({
    kind: 'pillar',
    x0: -ARENA.pillarHalf,
    x1: ARENA.pillarHalf,
    y0: 0,
    y1: ARENA.pillarHeight,
    z0: -ARENA.pillarHalf,
    z1: ARENA.pillarHalf,
  }),
]);

// Faisceaux : un faisceau bas rase le sol (on le saute), un faisceau haut balaie le buste
// et la tête (on le passe accroupi ou en glissade, la taille accroupie étant de 1,1).
export const BEAM = Object.freeze({
  halfWidth: 0.25,
  low: Object.freeze({ y0: 0, y1: 0.6 }),
  high: Object.freeze({ y0: 1.2, y1: 2.3 }),
});

export const TILES = Object.freeze({
  rings: 3,
  sectors: 12,
  inner: 2.4,
  outer: ARENA.radius,
});
export const TILE_COUNT = TILES.rings * TILES.sectors;

const RING_WIDTH = (TILES.outer - TILES.inner) / TILES.rings;
const SECTOR_ANGLE = (Math.PI * 2) / TILES.sectors;

// Dalle sous le point (x, z), ou -1 hors des dalles. Les secteurs sont comptés depuis l'axe
// des x positifs, dans le sens de l'angle atan2(z, x).
export function tileAt(x, z) {
  const distance = Math.hypot(x, z);
  if (distance < TILES.inner || distance >= TILES.outer) return -1;
  const ring = Math.min(TILES.rings - 1, Math.floor((distance - TILES.inner) / RING_WIDTH));
  const angle = (Math.atan2(z, x) + Math.PI * 2) % (Math.PI * 2);
  const sector = Math.min(TILES.sectors - 1, Math.floor(angle / SECTOR_ANGLE));
  return ring * TILES.sectors + sector;
}

export const PHASE_MS = 10_000;
export const START_DELAY_MS = 3_000;
export const ALARM_MS = 1_500;
export const MAX_SPEED = 2.6;

const PI = Math.PI;
const beam = (offset, kind) => Object.freeze({ offset, kind });

// Motifs de faisceaux, repris en boucle (une phase de plus accélère la rotation).
const PATTERNS = Object.freeze([
  Object.freeze([beam(0, 'low')]),
  Object.freeze([beam(0, 'high')]),
  Object.freeze([beam(0, 'low'), beam(PI, 'high')]),
  // Croisés : quatre bras en croix, alternant bas et haut.
  Object.freeze([beam(0, 'low'), beam(PI / 2, 'high'), beam(PI, 'low'), beam(PI * 1.5, 'high')]),
  Object.freeze([beam(0, 'low'), beam(PI / 3, 'low'), beam(PI, 'high')]),
]);

// Sens de rotation : il s'inverse au début des phases 2, 5, 8…
export function directionOf(phase) {
  return Math.floor((phase + 1) / 3) % 2 === 0 ? 1 : -1;
}

// Réglages de la phase `phase` (0 pour la première).
export function phaseSpec(phase) {
  return {
    phase,
    speed: Math.min(MAX_SPEED, 0.8 + 0.3 * phase),
    dir: directionOf(phase),
    beams: PATTERNS[phase % PATTERNS.length],
  };
}

// Nombre de dalles électrifiées par salve, et instants des salves dans une phase (ms).
export function volleysOf(phase) {
  if (phase < 1) return [];
  const count = Math.min(3 + 2 * phase, 14);
  return phase === 1 ? [{ atMs: 2_500, count }] : [{ atMs: 2_500, count }, { atMs: 7_500, count }];
}

export const TILE_WARN_MS = 1_500;
export const TILE_LIVE_MS = 700;

// Écart angulaire (rad) entre le faisceau d'angle `beamAngle` et la direction (x, z), dans
// [-π, π]. Le faisceau est un demi-plan de rayon partant du centre, dans le plan horizontal.
export function angleGap(beamAngle, x, z) {
  return wrapAngle(Math.atan2(z, x) - beamAngle);
}

// Description envoyée au client (affichage de l'anneau).
export function describeArena() {
  return {
    radius: ARENA.radius,
    height: ARENA.height,
    pillarHalf: ARENA.pillarHalf,
    pillarHeight: ARENA.pillarHeight,
    tiles: { ...TILES },
    beam: { halfWidth: BEAM.halfWidth, low: { ...BEAM.low }, high: { ...BEAM.high } },
  };
}
