// Carte du Hangar d'évacuation, propre à « Traversée sous Haute Surveillance ».
// Les mêmes boîtes servent aux collisions, aux tirs et à l'affichage (elles sont envoyées
// au client). Repère : y vers le haut, la baie vitrée est au nord (z négatif), la zone de
// départ au sud (z positif).
//
// Du sud au nord : zone 1 (entrée et conteneurs), premier goulot, zone 2 (passerelles,
// piliers de réacteurs et conduits), second goulot, zone 3 (approche finale à découvert)
// et sas au pied de la baie.

// Boîte alignée sur les axes, posée à la hauteur y0.
function box(kind, x0, x1, z0, z1, height, y0 = 0) {
  return Object.freeze({ kind, x0, x1, y0, y1: y0 + height, z0, z1 });
}

// Boîte définie par son centre au sol et ses dimensions.
function block(kind, x, z, width, depth, height) {
  return box(kind, x - width / 2, x + width / 2, z - depth / 2, z + depth / 2, height);
}

const HALF_WIDTH = 14;
const HALF_LENGTH = 60;
const HEIGHT = 14;
const NORTH = -HALF_LENGTH;

const BOOTH = Object.freeze({ floor: 7.2, ceiling: 11.3, halfWidth: 9, back: NORTH - 3 });
const WINDOW = Object.freeze({ halfWidth: 9, bottom: 7.8, top: 10.7 });
// Épaisseur du bord de la baie : le mur nord est mince pour ne pas masquer le pied du mur
// davantage que la vitre elle-même.
const FRAME = 0.02;

const LOW_WALL_HEIGHT = 1.45;
const LOW_WALL_DEPTH = 0.6;
const PILLAR_SIZE = 2.4;
const CONTAINER_HEIGHT = 2.8;
// Plus haute qu'un saut depuis le sol.
const BULKHEAD_HEIGHT = 2.6;
const BULKHEAD_DEPTH = 0.8;
// Hauteur sous une passerelle (on y passe debout) et épaisseur de son tablier.
const WALKWAY_BOTTOM = 2.6;
const WALKWAY_THICKNESS = 0.3;
const POST_SIZE = 0.4;
// Toit d'un conduit : hauteur libre dessous et épaisseur.
const DUCT_CLEARANCE = 1.35;
const DUCT_ROOF = 0.35;

// Positions des deux goulots d'étranglement.
const FIRST_CHOKE_Z = 19.6;
const SECOND_CHOKE_Z = -24;

const lowWall = (x, z, width) => block('lowWall', x, z, width, LOW_WALL_DEPTH, LOW_WALL_HEIGHT);
const crate = (x, z, width, depth, height) => block('crate', x, z, width, depth, height);
const pillar = (x, z) => block('pillar', x, z, PILLAR_SIZE, PILLAR_SIZE, HEIGHT);
const container = (x, z, width, depth) =>
  block('container', x, z, width, depth, CONTAINER_HEIGHT);

// Conduit orienté nord-sud : deux parois et un toit. Intérieur de 1,6 de large et 1,35 de
// haut : il faut s'accroupir pour y entrer.
const conduit = (x, z0, z1) => [
  box('conduit', x - 1.1, x - 0.8, z0, z1, DUCT_CLEARANCE),
  box('conduit', x + 0.8, x + 1.1, z0, z1, DUCT_CLEARANCE),
  box('conduit', x - 1.1, x + 1.1, z0, z1, DUCT_ROOF, DUCT_CLEARANCE),
];

// Passerelle est-ouest de x0 à x1, portée par des poteaux placés aux abscisses posts.
const walkway = (x0, x1, z0, z1, posts) => [
  box('walkway', x0, x1, z0, z1, WALKWAY_THICKNESS, WALKWAY_BOTTOM),
  ...posts.map((x) => block('post', x, (z0 + z1) / 2, POST_SIZE, POST_SIZE, WALKWAY_BOTTOM)),
];

// Cloison en travers du hangar, percée des passages [x0, x1] donnés d'ouest en est.
function bulkhead(z, gaps) {
  const edges = [-HALF_WIDTH, ...gaps.flat(), HALF_WIDTH];
  const walls = [];
  for (let index = 0; index < edges.length; index += 2) {
    walls.push(
      box(
        'bulkhead',
        edges[index],
        edges[index + 1],
        z - BULKHEAD_DEPTH / 2,
        z + BULKHEAD_DEPTH / 2,
        BULKHEAD_HEIGHT,
      ),
    );
  }
  return walls;
}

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

// Zone 1 : des conteneurs hauts et des murets, de quoi avancer d'abri en abri.
const ENTRY_ZONE = [
  lowWall(-2, 47, 4),
  lowWall(6.5, 46, 4),
  container(-9.5, 45, 2.6, 6),
  container(11.2, 41, 2.6, 5),
  crate(-6, 40, 2, 2, 1.5),
  container(2.5, 39.5, 6, 2.6),
  crate(12.5, 36, 2, 2, 1.5),
  lowWall(-11, 35, 4),
  crate(5, 33, 2, 2, 1.5),
  container(-4.5, 32, 2.6, 6),
  // Second conteneur empilé sur le premier.
  box('container', -5.8, -3.2, 29, 33, 2.6, CONTAINER_HEIGHT),
  lowWall(9.5, 31, 5),
  container(8.5, 25.5, 6, 2.6),
  lowWall(-9, 25.5, 4),
  crate(0, 25, 2.4, 2.4, 1.5),
];

// Zone 2 : piliers de réacteurs, passerelles et conduits.
const REACTOR_ZONE = [
  lowWall(1.5, 15, 4),
  pillar(-6, 13),
  pillar(6, 13),
  ...walkway(-HALF_WIDTH, 4, 7.5, 10, [-9, -2, 3.6]),
  ...conduit(-12, -2, 12),
  crate(10, 8, 2, 3, 3),
  lowWall(-3.5, 5, 3.5),
  lowWall(5, 4, 4),
  pillar(0, 3),
  crate(-8.5, 1, 2, 2, 1.5),
  crate(3.5, -1, 3, 2, 1.2),
  pillar(-6.5, -2),
  pillar(6.5, -4),
  ...walkway(-4, HALF_WIDTH, -9, -6.5, [-3.6, 3, 8.8]),
  ...conduit(11.5, -17, -3),
  lowWall(-8, -11, 4),
  pillar(-2.5, -12),
  lowWall(2.5, -14.5, 4),
  crate(-10.5, -17, 2, 3, 3),
  lowWall(-4, -19, 4),
  pillar(5.5, -19),
  crate(3, -21, 2, 2, 1.5),
];

// Zone 3 : presque rien pour se cacher, juste sous les yeux des Chasseurs.
const APPROACH_ZONE = [
  lowWall(-8.5, -31, 3),
  lowWall(4, -34, 3),
  crate(-2.5, -39, 1.6, 1.6, 1.5),
  lowWall(9, -42, 3),
  lowWall(-7, -45, 3),
  lowWall(1.5, -50, 2.5),
  crate(-11.5, -52, 2, 2, 1.5),
  crate(11, -52, 2, 2, 1.5),
  // Contreforts encadrant le sas.
  box('buttress', -4.4, -3, NORTH, NORTH + 4, 2.2),
  box('buttress', 3, 4.4, NORTH, NORTH + 4, 2.2),
];

// Goulots : deux ou trois passages étroits. Au second, un conduit traverse la cloison.
const CHOKES = [
  ...bulkhead(FIRST_CHOKE_Z, [
    [-9.5, -6.5],
    [-1.5, 1.5],
    [7, 10],
  ]),
  ...bulkhead(SECOND_CHOKE_Z, [
    [-9, -6],
    [-1.1, 1.1],
    [6, 9],
  ]),
  ...conduit(0, -28, -20),
  box(
    'bulkhead',
    -1.1,
    1.1,
    SECOND_CHOKE_Z - BULKHEAD_DEPTH / 2,
    SECOND_CHOKE_Z + BULKHEAD_DEPTH / 2,
    BULKHEAD_HEIGHT - DUCT_CLEARANCE - DUCT_ROOF,
    DUCT_CLEARANCE + DUCT_ROOF,
  ),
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
  // Limites du centre d'un Chasseur : il ne peut pas quitter la salle vitrée.
  sniperArea: Object.freeze({ minX: -8.5, maxX: 8.5, minZ: NORTH - 2.6, maxZ: NORTH - 0.3 }),
  // Le sas : un Fuyard est sauvé dès que son centre y entre, sous la hauteur maxY.
  exit: Object.freeze({ minX: -3, maxX: 3, minZ: NORTH, maxZ: NORTH + 2.4, maxY: 2.2 }),
  // Zone de départ, fermée par une barrière pendant la préparation.
  startZone: Object.freeze({ minZ: 52, spawnZ: 55 }),
  // Les trois zones de la traversée, du départ au sas, pour la signalisation du client.
  zones: Object.freeze([
    Object.freeze({
      name: 'Entrée',
      z0: FIRST_CHOKE_Z + BULKHEAD_DEPTH / 2,
      z1: HALF_LENGTH,
    }),
    Object.freeze({
      name: 'Réacteurs',
      z0: SECOND_CHOKE_Z + BULKHEAD_DEPTH / 2,
      z1: FIRST_CHOKE_Z - BULKHEAD_DEPTH / 2,
    }),
    Object.freeze({
      name: 'Approche finale',
      z0: NORTH,
      z1: SECOND_CHOKE_Z - BULKHEAD_DEPTH / 2,
    }),
  ]),
  boxes: Object.freeze([
    ...HULL,
    ...ENTRY_ZONE,
    ...REACTOR_ZONE,
    ...APPROACH_ZONE,
    ...CHOKES,
  ]),
});
