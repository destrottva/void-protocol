// Carte du Hangar d'évacuation, propre à « Traversée sous Haute Surveillance ».
// Les mêmes boîtes servent aux collisions, aux tirs et à l'affichage (elles sont envoyées
// au client). Repère : y vers le haut, la baie vitrée est au nord (z négatif), la zone de
// départ au sud (z positif).

// Boîte alignée sur les axes, posée à la hauteur y0.
function box(kind, x0, x1, z0, z1, height, y0 = 0) {
  return Object.freeze({ kind, x0, x1, y0, y1: y0 + height, z0, z1 });
}

// Boîte définie par son centre au sol et ses dimensions.
function block(kind, x, z, width, depth, height) {
  return box(kind, x - width / 2, x + width / 2, z - depth / 2, z + depth / 2, height);
}

const HALF_WIDTH = 14;
const HALF_LENGTH = 30;
const HEIGHT = 14;

const BOOTH = Object.freeze({ floor: 6.3, ceiling: 10.4, halfWidth: 9, back: -33 });
const WINDOW = Object.freeze({ halfWidth: 9, bottom: 6.9, top: 9.8 });
// Épaisseur du bord de la baie : le mur nord est mince pour ne pas masquer le pied du mur
// davantage que la vitre elle-même.
const FRAME = 0.02;
const NORTH = -HALF_LENGTH;

const LOW_WALL_HEIGHT = 1.45;
const LOW_WALL_DEPTH = 0.6;
const PILLAR_SIZE = 2.4;

const lowWall = (x, z, width) => block('lowWall', x, z, width, LOW_WALL_DEPTH, LOW_WALL_HEIGHT);
const crate = (x, z, width, depth, height) => block('crate', x, z, width, depth, height);
const pillar = (x, z) => block('pillar', x, z, PILLAR_SIZE, PILLAR_SIZE, HEIGHT);

// Conduit orienté nord-sud : deux parois et un toit. Intérieur de 1,6 de large et 1,35 de
// haut : il faut s'accroupir pour y entrer.
const conduit = (x, z0, z1) => [
  box('conduit', x - 1.1, x - 0.8, z0, z1, 1.35),
  box('conduit', x + 0.8, x + 1.1, z0, z1, 1.35),
  box('conduit', x - 1.1, x + 1.1, z0, z1, 0.35, 1.35),
];

// Structure : mur nord autour de la baie et parois du poste de tir.
const HULL = [
  box('hull', -HALF_WIDTH, HALF_WIDTH, NORTH - FRAME, NORTH, WINDOW.bottom),
  box('hull', -HALF_WIDTH, HALF_WIDTH, NORTH - FRAME, NORTH, HEIGHT - WINDOW.top, WINDOW.top),
  box('hull', -HALF_WIDTH, -WINDOW.halfWidth, NORTH - FRAME, NORTH, HEIGHT),
  box('hull', WINDOW.halfWidth, HALF_WIDTH, NORTH - FRAME, NORTH, HEIGHT),
  box('booth', -BOOTH.halfWidth, BOOTH.halfWidth, BOOTH.back, NORTH - FRAME, BOOTH.floor),
  box(
    'booth',
    -BOOTH.halfWidth,
    BOOTH.halfWidth,
    BOOTH.back,
    NORTH - FRAME,
    HEIGHT - BOOTH.ceiling,
    BOOTH.ceiling,
  ),
  box('booth', -HALF_WIDTH, -BOOTH.halfWidth, BOOTH.back, NORTH - FRAME, HEIGHT),
  box('booth', BOOTH.halfWidth, HALF_WIDTH, BOOTH.back, NORTH - FRAME, HEIGHT),
];

const OBSTACLES = [
  // Contreforts encadrant le sas.
  box('buttress', -4.4, -3, NORTH, -26, 2.2),
  box('buttress', 3, 4.4, NORTH, -26, 2.2),

  lowWall(-9.5, 20, 5),
  lowWall(-1.5, 19, 4),
  lowWall(7, 20.5, 5),
  crate(2.5, 16, 2, 2, 3),
  crate(12, 17, 2, 2, 1.5),
  pillar(-6, 13),
  pillar(6, 13),
  lowWall(0, 12, 4),
  ...conduit(-11.5, 4, 15),
  crate(-3, 6, 3, 2, 1.5),
  lowWall(3.5, 5, 4),
  crate(10, 7, 2, 3, 3),
  lowWall(-8, 1, 4),
  crate(0, -1, 2, 2, 3),
  crate(7, -2, 2, 2, 1.5),
  pillar(-7, -6),
  ...conduit(11.5, -13, -2),
  lowWall(-1.5, -8, 4),
  lowWall(5, -10, 3),
  crate(-11, -12, 3, 2, 1.5),
  pillar(6.5, -17),
  crate(-4, -15, 2, 2, 3),
  lowWall(1, -16, 3),
  lowWall(-9, -20, 4),
  lowWall(-1, -22, 3.5),
  crate(10, -22, 2, 2, 1.5),
];

export const HANGAR = Object.freeze({
  halfWidth: HALF_WIDTH,
  halfLength: HALF_LENGTH,
  height: HEIGHT,
  booth: BOOTH,
  window: WINDOW,
  // Volume que ni les tirs ni les lasers ne quittent, poste de tir compris.
  volume: Object.freeze({
    x0: -HALF_WIDTH,
    x1: HALF_WIDTH,
    y0: 0,
    y1: HEIGHT,
    z0: BOOTH.back,
    z1: HALF_LENGTH,
  }),
  // Limites du centre d'un Sniper : il ne peut pas quitter la salle vitrée.
  sniperArea: Object.freeze({ minX: -8.5, maxX: 8.5, minZ: -32.6, maxZ: -30.3 }),
  // Le sas : un Fuyard est sauvé dès que son centre y entre, sous la hauteur maxY.
  exit: Object.freeze({ minX: -3, maxX: 3, minZ: NORTH, maxZ: -27.6, maxY: 2.2 }),
  // Zone de départ, fermée par une barrière pendant la préparation.
  startZone: Object.freeze({ minZ: 24, spawnZ: 27 }),
  boxes: Object.freeze([...HULL, ...OBSTACLES]),
});
