// « Traversée sous Haute Surveillance » : décor du hangar d'évacuation. La carte vient du
// serveur (setup.map) : les obstacles affichés sont exactement ceux des collisions et des
// tirs.

import * as THREE from '../engine/three.js';
import { createHangarView } from './HangarView.js';

const NEON = Object.freeze({
  cyan: '#2fe6ff',
  green: '#3dffb0',
  amber: '#ffb52b',
  red: '#ff3355',
});

// Cadrages hors vue subjective : vue d'ensemble depuis un flanc, à travers les parois
// (visibles de l'intérieur seulement), puis suivi d'un Fuyard.
const VIEWPOINTS = Object.freeze({
  shadowExtent: 36,
  follow: Object.freeze([0, 8, 9]),
  overview: Object.freeze({
    position: Object.freeze([36, 38, 6]),
    target: Object.freeze([0, 0, -1]),
    sway: 3,
  }),
});

function canvasTexture(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

// Plaques métalliques répétées. line : couleur des joints.
function panelTexture(base, line, repeatX, repeatY) {
  const texture = canvasTexture(256, 256, (context, size) => {
    context.fillStyle = base;
    context.fillRect(0, 0, size, size);
    for (let i = 0; i < 260; i += 1) {
      context.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'}, 0.06)`;
      context.fillRect(Math.random() * size, Math.random() * size, 4 + Math.random() * 36, 2);
    }
    context.strokeStyle = line;
    context.lineWidth = 6;
    context.strokeRect(0, 0, size, size);
    context.fillStyle = 'rgba(190, 205, 230, 0.5)';
    for (const x of [16, size - 16]) {
      for (const y of [16, size - 16]) context.fillRect(x - 3, y - 3, 6, 6);
    }
  });
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  return texture;
}

function crateTexture() {
  return canvasTexture(256, 256, (context, size) => {
    context.fillStyle = '#4b4437';
    context.fillRect(0, 0, size, size);
    context.strokeStyle = '#221e18';
    context.lineWidth = 18;
    context.strokeRect(9, 9, size - 18, size - 18);
    context.beginPath();
    context.moveTo(18, 18);
    context.lineTo(size - 18, size - 18);
    context.moveTo(size - 18, 18);
    context.lineTo(18, size - 18);
    context.stroke();
    context.fillStyle = '#d99a22';
    context.fillRect(56, 104, size - 112, 48);
    context.fillStyle = '#1b1710';
    context.font = '700 32px Bahnschrift, "Segoe UI", sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText('FRET Σ-7', size / 2, 130);
  });
}

function stripeTexture(first, second, repeatX) {
  const texture = canvasTexture(128, 128, (context, size) => {
    context.fillStyle = first;
    context.fillRect(0, 0, size, size);
    context.fillStyle = second;
    for (let x = -size; x < size * 2; x += 64) {
      context.beginPath();
      context.moveTo(x, 0);
      context.lineTo(x + 32, 0);
      context.lineTo(x + 32 - size, size);
      context.lineTo(x - size, size);
      context.fill();
    }
  });
  texture.wrapS = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, 1);
  return texture;
}

function signTexture(text, color) {
  return canvasTexture(512, 128, (context, width, height) => {
    context.fillStyle = '#04120d';
    context.fillRect(0, 0, width, height);
    context.strokeStyle = color;
    context.lineWidth = 8;
    context.strokeRect(6, 6, width - 12, height - 12);
    context.fillStyle = color;
    context.font = '700 66px Bahnschrift, "Segoe UI", sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(text, width / 2, height / 2 + 4);
  });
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

function createScene({ map }) {
  const group = new THREE.Group();
  const { halfWidth, halfLength, height, booth, exit, startZone } = map;
  const bay = map.window;
  const width = halfWidth * 2;
  const length = halfLength * 2;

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

  // Sol quadrillé et zone de départ.
  slab(
    width,
    length,
    metal({ map: panelTexture('#333b4c', '#10141f', width / 4, length / 4) }),
    0,
    0,
    0,
    true,
  ).receiveShadow = true;
  const gridLine = veil(NEON.cyan, 0.16);
  for (let x = -halfWidth + 4; x < halfWidth; x += 4) slab(0.05, length, gridLine, x, 0.012, 0, true);
  for (let z = -halfLength + 5; z < halfLength; z += 5) slab(width, 0.05, gridLine, 0, 0.013, z, true);
  const startDepth = halfLength - startZone.minZ;
  slab(width, startDepth, veil(NEON.amber, 0.1), 0, 0.02, startZone.minZ + startDepth / 2, true);
  slab(width, 0.25, glow(NEON.amber), 0, 0.025, startZone.minZ, true);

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
    for (const x of [-6, 6]) slab(0.6, 4, lamp, x, height - 0.04, z, false);
  }
  for (const side of [-1, 1]) {
    wall(length, 0.12, strip, side * (halfWidth - 0.05), 0.35, 0, -side * (Math.PI / 2));
  }
  wall(width, 0.12, glow(NEON.amber), 0, 0.35, halfLength - 0.05, Math.PI);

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
  };
  const edges = {
    buttress: new THREE.LineBasicMaterial({ color: NEON.green, toneMapped: false }),
    lowWall: new THREE.LineBasicMaterial({ color: NEON.cyan, toneMapped: false }),
    crate: new THREE.LineBasicMaterial({ color: NEON.amber, toneMapped: false }),
    conduit: new THREE.LineBasicMaterial({ color: NEON.cyan, toneMapped: false }),
  };
  const hazard = glow('#ffffff', { map: stripeTexture('#14110c', '#c98a12', 6) });
  const ring = glow(NEON.cyan);
  const rings = [];

  for (const box of map.boxes) {
    // Le haut et les flancs du poste de tir sont dessinés vus de l'intérieur, plus bas.
    if (box.kind === 'booth' && box.y1 > booth.floor) continue;
    const size = [box.x1 - box.x0, box.y1 - box.y0, box.z1 - box.z0];
    const center = [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2, (box.z0 + box.z1) / 2];
    const geometry = new THREE.BoxGeometry(...size);
    const mesh = add(geometry, materials[box.kind], ...center);
    mesh.receiveShadow = true;
    mesh.castShadow = box.kind !== 'hull' && box.kind !== 'booth';

    if (edges[box.kind]) {
      const outline = new THREE.LineSegments(new THREE.EdgesGeometry(geometry), edges[box.kind]);
      mesh.add(outline);
    }
    if (box.kind === 'lowWall') {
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
  wall(bayWidth, bayHeight, veil(NEON.cyan, 0.06), 0, bayMiddle, -halfLength, 0);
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
  // Flèches au sol qui guident vers le sas.
  const arrow = veil(NEON.green, 0.55);
  const arrows = [-24, -25.2, -26.4].map((z) => {
    const mesh = add(new THREE.CircleGeometry(0.5, 3), arrow.clone(), 0, 0.035, z);
    mesh.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
    return mesh;
  });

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

  const exitLight = new THREE.PointLight(NEON.green, 26, 14);
  exitLight.position.set(0, 2.6, exitMiddle);
  const boothLight = new THREE.PointLight('#ff6a7c', 14, 12);
  boothLight.position.set(0, booth.ceiling - 0.8, boothMiddle);
  const hallLight = new THREE.PointLight('#8fc8ff', 160, 40);
  hallLight.position.set(0, height - 2, 4);
  group.add(exitLight, boothLight, hallLight);

  return {
    group,
    viewpoints: VIEWPOINTS,
    update(delta, time) {
      for (const { material, phase } of rings) {
        material.color.setHSL(0.52, 1, 0.34 + Math.sin(time * 3 - phase) * 0.22);
      }
      const pulse = Math.sin(time * 4);
      exitFloor.opacity = 0.4 + pulse * 0.14;
      doorway.opacity = 0.28 + pulse * 0.1;
      exitLight.intensity = 26 + pulse * 8;
      arrows.forEach((mesh, index) => {
        mesh.material.opacity = 0.35 + Math.max(0, Math.sin(time * 5 - index * 1.2)) * 0.55;
      });
      curtain.opacity = 0.2 + Math.sin(time * 6) * 0.05;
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
  controlsHint: 'ZQSD / flèches : bouger · Espace : sauter · Échap : libérer la souris',
  hitbox: Object.freeze({ radius: 0.5, height: 1.9, crouchedHeight: 1.1 }),
  createScene,
  createView: createHangarView,
});
