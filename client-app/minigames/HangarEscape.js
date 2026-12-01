// « Traversée sous Haute Surveillance » : décor du hangar d'évacuation. La carte vient du
// serveur (setup.map) : les obstacles affichés sont exactement ceux des collisions et des
// tirs. Tout ce qui s'y ajoute (inscriptions, balises, faisceaux) est plaqué sur le décor,
// hors d'atteinte ou translucide : rien de décoratif ne cache une cible.

import * as THREE from '../engine/three.js';
import { createHangarLights } from './HangarLights.js';
import {
  containerTexture,
  crateTexture,
  decalTexture,
  gratingTexture,
  panelTexture,
  signTexture,
  stripeTexture,
} from './HangarTextures.js';
import { createHangarView } from './HangarView.js';

const NEON = Object.freeze({
  cyan: '#2fe6ff',
  green: '#3dffb0',
  amber: '#ffb52b',
  orange: '#ff8a3d',
  red: '#ff3355',
});
// Teinte de la signalisation de chaque zone, du départ au sas.
const ZONE_COLORS = Object.freeze([NEON.cyan, '#b58cff', NEON.red]);
const CONTAINER_COLORS = Object.freeze(['#8a3b2e', '#1f5c78', '#6e5a1e']);
// Côté (en unités) d'un motif répété sur les faces de ces obstacles.
const TILE_SIZES = Object.freeze({ container: 2.8, bulkhead: 2.6, walkway: 1.6 });

// Cadrages hors vue subjective : vue d'ensemble depuis un flanc, à travers les parois
// (visibles de l'intérieur seulement), puis suivi d'un Fuyard.
function viewpointsFor({ halfLength }) {
  return {
    shadowExtent: halfLength + 4,
    follow: [0, 8, 9],
    overview: {
      position: [halfLength * 1.05, halfLength, halfLength * 0.1],
      target: [0, 0, 0],
      sway: 4,
    },
  };
}

const metal = (options) =>
  new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0.55, ...options });

const glow = (color, options) =>
  new THREE.MeshBasicMaterial({ color, toneMapped: false, ...options });

const veil = (color, opacity, options) =>
  glow(color, {
    transparent: true,
    opacity,
    depthWrite: false,
    side: THREE.DoubleSide,
    ...options,
  });

// Répète la texture d'une boîte selon la taille de chaque face au lieu de l'étirer. Les faces
// d'un BoxGeometry se suivent dans l'ordre +x, -x, +y, -y, +z, -z, avec 4 sommets chacune.
function tileUV(geometry, [width, height, depth], tile) {
  const faces = [
    [depth, height],
    [depth, height],
    [width, depth],
    [width, depth],
    [width, height],
    [width, height],
  ];
  const { uv } = geometry.attributes;
  faces.forEach(([across, along], face) => {
    for (let corner = 0; corner < 4; corner += 1) {
      const index = face * 4 + corner;
      uv.setXY(index, (uv.getX(index) * across) / tile, (uv.getY(index) * along) / tile);
    }
  });
}

function createScene({ map }) {
  const group = new THREE.Group();
  const { halfWidth, halfLength, height, booth, exit, startZone, zones } = map;
  const bay = map.window;
  const width = halfWidth * 2;
  const length = halfLength * 2;
  const zoneTitle = (index) => `ZONE ${index + 1} · ${zones[index].name.toUpperCase()}`;

  function add(geometry, material, x, y, z) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  }

  // Surface visible d'un seul côté. yaw : direction de sa face (0 : vers z positif).
  function wall(planeWidth, planeHeight, material, x, y, z, yaw) {
    const mesh = add(new THREE.PlaneGeometry(planeWidth, planeHeight), material, x, y, z);
    mesh.rotation.y = yaw;
    mesh.receiveShadow = true;
    return mesh;
  }

  // Surface horizontale : tournée vers le haut (up) ou vers le bas.
  function slab(planeWidth, planeDepth, material, x, y, z, up) {
    const mesh = add(new THREE.PlaneGeometry(planeWidth, planeDepth), material, x, y, z);
    mesh.rotation.x = up ? -Math.PI / 2 : Math.PI / 2;
    return mesh;
  }

  // Inscription au sol, lisible en marchant vers la baie.
  function decal(text, color, decalWidth, x, z, y = 0.032) {
    const material = veil('#ffffff', 0.85, { map: decalTexture(text, color) });
    slab(decalWidth, decalWidth / 4, material, x, y, z, true);
  }

  // Chevron au sol, pointe vers la baie.
  const arrowMaterial = veil(NEON.green, 0.55);
  const arrows = [];
  function arrow(x, z, step, color) {
    const material = arrowMaterial.clone();
    material.color.set(color);
    const mesh = add(new THREE.CircleGeometry(0.5, 3), material, x, 0.036, z);
    mesh.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
    arrows.push({ material, step });
  }

  // Sol quadrillé, zone de départ et zone exposée.
  slab(
    width,
    length,
    metal({ map: panelTexture('#333b4c', '#10141f', width / 4, length / 4) }),
    0,
    0,
    0,
    true,
  ).receiveShadow = true;
  const gridLine = veil(NEON.cyan, 0.14);
  for (let x = -halfWidth + 4; x < halfWidth; x += 4) slab(0.05, length, gridLine, x, 0.012, 0, true);
  for (let z = -halfLength + 5; z < halfLength; z += 5) slab(width, 0.05, gridLine, 0, 0.013, z, true);
  const startDepth = halfLength - startZone.minZ;
  slab(width, startDepth, veil(NEON.amber, 0.1), 0, 0.02, startZone.minZ + startDepth / 2, true);
  slab(width, 0.25, glow(NEON.amber), 0, 0.025, startZone.minZ, true);
  const approach = zones[zones.length - 1];
  const approachDepth = approach.z1 - approach.z0;
  slab(width, approachDepth, veil(NEON.red, 0.055), 0, 0.018, approach.z0 + approachDepth / 2, true);

  // Parois latérales et sud, plafond : tournés vers l'intérieur.
  const sideWall = metal({ map: panelTexture('#2b3143', '#0e111b', length / 5, height / 3.5) });
  const endWall = metal({ map: panelTexture('#2b3143', '#0e111b', width / 5, height / 3.5) });
  wall(length, height, sideWall, -halfWidth, height / 2, 0, Math.PI / 2);
  wall(length, height, sideWall, halfWidth, height / 2, 0, -Math.PI / 2);
  wall(width, height, endWall, 0, height / 2, halfLength, Math.PI);
  slab(
    width,
    length,
    metal({ map: panelTexture('#1a1f2d', '#080a12', width / 4, length / 4) }),
    0,
    height,
    0,
    false,
  );

  // Nervures, poutres et rampes lumineuses, plaquées sur les parois.
  const rib = metal({ color: '#141926' });
  const strip = glow(NEON.cyan);
  const lamp = glow('#ffd9a0');
  for (let z = -halfLength + 5; z < halfLength; z += 10) {
    for (const side of [-1, 1]) {
      const yaw = -side * (Math.PI / 2);
      wall(0.9, height, rib, side * (halfWidth - 0.02), height / 2, z, yaw);
      wall(0.1, 5, strip, side * (halfWidth - 0.04), 4, z, yaw);
    }
    slab(width, 0.8, rib, 0, height - 0.02, z, false);
  }
  for (let z = -halfLength + 10; z < halfLength; z += 10) {
    for (const x of [-9.5, 9.5]) slab(0.6, 4, lamp, x, height - 0.04, z, false);
  }
  for (const side of [-1, 1]) {
    wall(length, 0.12, strip, side * (halfWidth - 0.05), 0.35, 0, -side * (Math.PI / 2));
  }
  wall(width, 0.12, glow(NEON.amber), 0, 0.35, halfLength - 0.05, Math.PI);

  // Signalisation des zones : bandeaux sur les deux flancs et inscriptions au sol.
  zones.forEach((zone, index) => {
    const color = ZONE_COLORS[index % ZONE_COLORS.length];
    const banner = glow('#ffffff', { map: signTexture(zoneTitle(index), color) });
    const middle = (zone.z0 + zone.z1) / 2;
    for (const side of [-1, 1]) {
      wall(14, 3.5, banner, side * (halfWidth - 0.08), 8.6, middle, -side * (Math.PI / 2));
    }
    // La première zone est celle du départ : seules les suivantes s'annoncent au sol.
    if (index > 0) decal(zoneTitle(index), color, 9, 0, zone.z1 - 5.5);
  });
  decal('ZONE EXPOSÉE', NEON.red, 8, 0, approach.z0 + approachDepth * 0.62);

  // Gaines techniques le long de la paroi ouest et du mur sud.
  const pipe = metal({ color: '#46506a', metalness: 0.85, roughness: 0.35 });
  for (const [y, radius] of [[12.4, 0.45], [11.3, 0.22], [5.2, 0.16]]) {
    add(
      new THREE.CylinderGeometry(radius, radius, length, 14),
      pipe,
      -halfWidth + radius + 0.05,
      y,
      0,
    ).rotation.x = Math.PI / 2;
    add(
      new THREE.CylinderGeometry(radius, radius, width, 14),
      pipe,
      0,
      y,
      halfLength - radius - 0.05,
    ).rotation.z = Math.PI / 2;
  }

  // Obstacles et structure.
  const materials = {
    hull: metal({ map: panelTexture('#303749', '#0e111b', 3, 2) }),
    booth: metal({ map: panelTexture('#262d40', '#0b0e17', 4, 2) }),
    buttress: metal({ map: panelTexture('#274038', '#0a1612', 1, 1) }),
    lowWall: metal({ map: panelTexture('#566078', '#161b28', 2, 1) }),
    crate: metal({ map: crateTexture(), metalness: 0.25, roughness: 0.75 }),
    pillar: metal({ map: panelTexture('#222a3d', '#080b13', 1, 5), metalness: 0.75 }),
    conduit: metal({ map: panelTexture('#3a4054', '#10141f', 4, 1), metalness: 0.8 }),
    bulkhead: metal({ map: panelTexture('#454c62', '#0b0e17', 1, 1), metalness: 0.7 }),
    walkway: metal({ map: gratingTexture(), metalness: 0.75, roughness: 0.45 }),
    post: metal({ map: stripeTexture('#14110c', '#c98a12', 1) }),
  };
  const containers = CONTAINER_COLORS.map((color, index) =>
    metal({
      map: containerTexture(color, `LOT ${417 + index * 136}`),
      metalness: 0.45,
      roughness: 0.55,
    }),
  );
  const outline = (color) => new THREE.LineBasicMaterial({ color, toneMapped: false });
  const edges = {
    buttress: outline(NEON.green),
    lowWall: outline(NEON.cyan),
    crate: outline(NEON.amber),
    conduit: outline(NEON.cyan),
    container: outline(NEON.orange),
    bulkhead: outline(NEON.amber),
    walkway: outline(NEON.cyan),
  };
  const hazard = glow('#ffffff', { map: stripeTexture('#14110c', '#c98a12', 6) });
  const gapLight = glow(NEON.amber);
  const ring = glow(NEON.cyan);
  const rings = [];
  let containerCount = 0;

  for (const box of map.boxes) {
    // Le haut et les flancs du poste de tir sont dessinés vus de l'intérieur, plus bas.
    if (box.kind === 'booth' && box.y1 > booth.floor) continue;
    const size = [box.x1 - box.x0, box.y1 - box.y0, box.z1 - box.z0];
    const center = [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2, (box.z0 + box.z1) / 2];
    const geometry = new THREE.BoxGeometry(...size);
    if (TILE_SIZES[box.kind]) tileUV(geometry, size, TILE_SIZES[box.kind]);
    let material = materials[box.kind];
    if (box.kind === 'container') {
      material = containers[containerCount % containers.length];
      containerCount += 1;
    }
    const mesh = add(geometry, material, ...center);
    mesh.receiveShadow = true;
    mesh.castShadow = box.kind !== 'hull' && box.kind !== 'booth';

    if (edges[box.kind]) {
      mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geometry), edges[box.kind]));
    }
    const grounded = box.y0 === 0;
    if (box.kind === 'lowWall' || (box.kind === 'bulkhead' && grounded)) {
      // Bande de danger sur les deux grandes faces, juste sous l'arête.
      for (const side of [-1, 1]) {
        wall(
          size[0] - 0.1,
          0.2,
          hazard,
          center[0],
          box.y1 - 0.18,
          center[2] + side * (size[2] / 2 + 0.006),
          side > 0 ? 0 : Math.PI,
        );
      }
    }
    if (box.kind === 'bulkhead' && grounded) {
      // Montants lumineux de chaque côté d'un passage.
      for (const [edge, inward] of [[box.x0, 1], [box.x1, -1]]) {
        if (Math.abs(edge) > halfWidth - 0.01) continue;
        for (const side of [-1, 1]) {
          wall(
            0.14,
            size[1] - 0.5,
            gapLight,
            edge + inward * 0.14,
            (size[1] - 0.5) / 2,
            center[2] + side * (size[2] / 2 + 0.008),
            side > 0 ? 0 : Math.PI,
          );
        }
      }
      // Nom de la zone suivante sur la face tournée vers le départ.
      const next = zones.findIndex((zone) => Math.abs(zone.z1 - box.z0) < 0.01);
      if (next >= 0 && size[0] >= 4.5) {
        const title = `▲ ${zones[next].name.toUpperCase()}`;
        const sign = glow('#ffffff', { map: signTexture(title, ZONE_COLORS[next]) });
        wall(4, 1, sign, center[0], 1.5, box.z1 + 0.012, 0);
      }
    }
    if (box.kind === 'conduit' && !grounded) {
      // Rappel au sol devant l'entrée d'un conduit.
      decal('E · BAISSEZ-VOUS', NEON.cyan, 2.4, center[0], box.z1 + 0.7, 0.04);
    }
    if (box.kind === 'pillar') {
      for (let y = 1; y < height - 1; y += 2.6) {
        const band = add(
          new THREE.BoxGeometry(size[0] + 0.08, 0.14, size[2] + 0.08),
          ring.clone(),
          center[0],
          y,
          center[2],
        );
        rings.push({ material: band.material, phase: y * 0.7 + center[2] });
      }
    }
  }

  // Chevrons qui mènent aux passages des goulots, puis au sas.
  const walls = map.boxes.filter((box) => box.kind === 'bulkhead' && box.y0 === 0);
  for (const z1 of new Set(walls.map((box) => box.z1))) {
    const row = walls.filter((box) => box.z1 === z1).sort((a, b) => a.x0 - b.x0);
    for (let index = 1; index < row.length; index += 1) {
      const x = (row[index - 1].x1 + row[index].x0) / 2;
      for (let step = 0; step < 2; step += 1) arrow(x, z1 + 2.8 - step * 1.2, step, NEON.amber);
    }
  }
  for (let step = 0; step < 3; step += 1) arrow(0, exit.maxZ + 5.8 - step * 1.4, step, NEON.green);

  // Poste de tir : plafond, flancs et fond visibles de l'intérieur.
  const boothDepth = -halfLength - booth.back;
  const boothMiddle = booth.back + boothDepth / 2;
  const boothHeight = booth.ceiling - booth.floor;
  const boothWall = metal({ map: panelTexture('#1f2535', '#07090f', 3, 1) });
  slab(booth.halfWidth * 2, boothDepth, boothWall, 0, booth.ceiling - 0.01, boothMiddle, false);
  for (const side of [-1, 1]) {
    wall(
      boothDepth,
      boothHeight,
      boothWall,
      side * (booth.halfWidth - 0.01),
      booth.floor + boothHeight / 2,
      boothMiddle,
      -side * (Math.PI / 2),
    );
  }
  wall(booth.halfWidth * 2, boothHeight, boothWall, 0, booth.floor + boothHeight / 2, booth.back + 0.01, 0);
  wall(booth.halfWidth * 2, 0.12, glow(NEON.red), 0, booth.floor + 0.3, booth.back + 0.03, 0);

  // Baie vitrée panoramique et son cadre, placé autour de l'ouverture.
  const bayWidth = bay.halfWidth * 2;
  const bayHeight = bay.top - bay.bottom;
  const bayMiddle = bay.bottom + bayHeight / 2;
  wall(bayWidth, bayHeight, veil(NEON.cyan, 0.04), 0, bayMiddle, -halfLength, 0);
  const frame = glow(NEON.red);
  for (const y of [bay.bottom - 0.09, bay.top + 0.09]) {
    add(new THREE.BoxGeometry(bayWidth + 0.36, 0.16, 0.16), frame, 0, y, -halfLength + 0.06);
  }
  for (const side of [-1, 1]) {
    add(
      new THREE.BoxGeometry(0.16, bayHeight, 0.16),
      frame,
      side * (bay.halfWidth + 0.09),
      bayMiddle,
      -halfLength + 0.06,
    );
  }

  // Sas de sortie sous la baie.
  const exitWidth = exit.maxX - exit.minX;
  const exitDepth = exit.maxZ - exit.minZ;
  const exitMiddle = exit.minZ + exitDepth / 2;
  const exitFloor = veil(NEON.green, 0.45);
  slab(exitWidth, exitDepth, exitFloor, 0, 0.03, exitMiddle, true);
  const doorway = veil(NEON.cyan, 0.3);
  wall(exitWidth - 0.4, exit.maxY, doorway, 0, exit.maxY / 2, exit.minZ + 0.03, 0);
  const exitFrame = glow(NEON.green);
  for (const side of [-1, 1]) {
    add(
      new THREE.BoxGeometry(0.2, exit.maxY + 0.2, 0.12),
      exitFrame,
      side * (exitWidth / 2 - 0.1),
      (exit.maxY + 0.2) / 2,
      exit.minZ + 0.08,
    );
    slab(0.14, exitDepth, exitFrame, side * (exitWidth / 2 - 0.07), 0.04, exitMiddle, true);
  }
  add(new THREE.BoxGeometry(exitWidth, 0.2, 0.12), exitFrame, 0, exit.maxY + 0.2, exit.minZ + 0.08);
  slab(exitWidth, 0.14, exitFrame, 0, 0.04, exit.maxZ - 0.07, true);
  wall(
    4.4,
    1.1,
    glow('#ffffff', { map: signTexture('▲ SAS ▲', NEON.green) }),
    0,
    exit.maxY + 1.4,
    exit.minZ + 0.04,
    0,
  );

  // Barrière qui retient les Fuyards pendant la préparation.
  const barrier = new THREE.Group();
  const curtain = veil(NEON.amber, 0.22);
  const barrierPane = new THREE.Mesh(new THREE.PlaneGeometry(width, 3), curtain);
  barrierPane.position.set(0, 1.5, startZone.minZ);
  barrier.add(barrierPane);
  for (const y of [0.25, 1.5, 3]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(width, 0.07, 0.07), glow(NEON.amber));
    bar.position.set(0, y, startZone.minZ);
    barrier.add(bar);
  }
  barrier.visible = false;
  group.add(barrier);

  const lights = createHangarLights(map);
  group.add(lights.group);

  return {
    group,
    viewpoints: viewpointsFor(map),
    update(delta, time) {
      for (const { material, phase } of rings) {
        material.color.setHSL(0.52, 1, 0.34 + Math.sin(time * 3 - phase) * 0.22);
      }
      const pulse = Math.sin(time * 4);
      exitFloor.opacity = 0.4 + pulse * 0.14;
      doorway.opacity = 0.28 + pulse * 0.1;
      for (const { material, step } of arrows) {
        material.opacity = 0.3 + Math.max(0, Math.sin(time * 5 - step * 1.2)) * 0.55;
      }
      curtain.opacity = 0.2 + Math.sin(time * 6) * 0.05;
      lights.update(time);
    },
    // La barrière n'est affichée que pendant la préparation.
    setPrep(prep) {
      barrier.visible = prep;
    },
    // L'anneau au sol des avatars est inutile au-dessus du poste de tir.
    isOverGround: (x, z) => z > -halfLength,
  };
}

export default Object.freeze({
  id: 'hangar-escape',
  controlsHint: 'ZQSD / flèches : bouger · Maj : sprint · Espace : sauter · Échap : libérer la souris',
  hitbox: Object.freeze({ radius: 0.5, height: 1.9, crouchedHeight: 1.1 }),
  createScene,
  createView: createHangarView,
});
