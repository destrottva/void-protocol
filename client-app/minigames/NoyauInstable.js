// « Noyau Instable » : décor de la salle de réacteur (deux niveaux, rampes, tremplins, noyau
// central) et module client du mini-jeu. Le décor ne décide de rien : il affiche la géométrie
// envoyée par le serveur (`setup.arena`), identique à celle des collisions.

import { boxMesh, createCanvas, createDust, createRandom, toTexture } from '../engine/fpsKit.js';
import * as THREE from '../engine/three.js';
import { createNoyauView } from './NoyauView.js';

const CONTROLS_HINT =
  'ZQSD / flèches : bouger · Espace : sauter · E ou clic gauche : dash électrique (porteur) ou bond d’esquive · Échap : libérer la souris';
const CYAN = '#36e6ff';
const ORANGE = '#ff8a2a';
const THICKNESS = 0.3;

// Dalle hexagonale de métal sombre, avec rainures lumineuses discrètes.
function createFloorTexture() {
  const canvas = createCanvas(512, 512);
  const context = canvas.getContext('2d');
  const random = createRandom(31);
  context.fillStyle = '#1b2234';
  context.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 1800; i += 1) {
    context.fillStyle = `rgba(255,255,255,${0.015 + random() * 0.03})`;
    context.fillRect(random() * 512, random() * 512, 1 + random() * 3, 1 + random() * 3);
  }
  context.strokeStyle = '#2d3752';
  context.lineWidth = 3;
  for (let i = 0; i <= 512; i += 128) {
    context.beginPath();
    context.moveTo(i, 0);
    context.lineTo(i, 512);
    context.moveTo(0, i);
    context.lineTo(512, i);
    context.stroke();
  }
  context.strokeStyle = 'rgba(54,230,255,0.35)';
  context.lineWidth = 2;
  context.strokeRect(6, 6, 500, 500);
  context.fillStyle = 'rgba(255,138,42,0.5)';
  for (let i = 0; i < 4; i += 1) context.fillRect(64 + i * 128, 252, 24, 8);
  return canvas;
}

// Grille de passerelle : lames sombres, liseré orange sur les bords.
function createGratingTexture() {
  const canvas = createCanvas(256, 256);
  const context = canvas.getContext('2d');
  context.fillStyle = '#0d111c';
  context.fillRect(0, 0, 256, 256);
  context.fillStyle = '#39445f';
  for (let i = 0; i < 256; i += 16) context.fillRect(i, 0, 9, 256);
  context.fillStyle = '#242c42';
  for (let i = 0; i < 256; i += 64) context.fillRect(0, i, 256, 6);
  context.fillStyle = ORANGE;
  context.fillRect(0, 0, 256, 6);
  context.fillRect(0, 250, 256, 6);
  return canvas;
}

// Mur de la salle : panneaux, rivets et filets lumineux horizontaux.
function createWallTexture() {
  const canvas = createCanvas(512, 512);
  const context = canvas.getContext('2d');
  const random = createRandom(57);
  context.fillStyle = '#161c2c';
  context.fillRect(0, 0, 512, 512);
  for (let x = 0; x < 512; x += 128) {
    for (let y = 0; y < 512; y += 128) {
      context.fillStyle = `rgb(${28 + random() * 14},${34 + random() * 14},${52 + random() * 16})`;
      context.fillRect(x + 4, y + 4, 120, 120);
      context.fillStyle = '#5a6685';
      for (const [dx, dy] of [[10, 10], [114, 10], [10, 114], [114, 114]]) {
        context.beginPath();
        context.arc(x + dx, y + dy, 3, 0, Math.PI * 2);
        context.fill();
      }
    }
  }
  context.fillStyle = 'rgba(54,230,255,0.85)';
  context.fillRect(0, 252, 512, 4);
  context.fillStyle = 'rgba(255,138,42,0.7)';
  context.fillRect(0, 380, 512, 3);
  return canvas;
}

function createPillarTexture() {
  const canvas = createCanvas(128, 512);
  const context = canvas.getContext('2d');
  context.fillStyle = '#20273a';
  context.fillRect(0, 0, 128, 512);
  context.fillStyle = ORANGE;
  for (let y = -128; y < 512; y += 64) {
    context.save();
    context.translate(0, y);
    context.beginPath();
    context.moveTo(0, 128);
    context.lineTo(32, 128);
    context.lineTo(128, 32);
    context.lineTo(128, 0);
    context.lineTo(96, 0);
    context.lineTo(0, 96);
    context.closePath();
    context.fill();
    context.restore();
  }
  context.fillStyle = 'rgba(10,12,20,0.55)';
  context.fillRect(0, 0, 128, 512);
  context.fillStyle = 'rgba(54,230,255,0.9)';
  context.fillRect(60, 0, 8, 512);
  return canvas;
}

function createCrateTexture() {
  const canvas = createCanvas(256, 256);
  const context = canvas.getContext('2d');
  context.fillStyle = '#2a3148';
  context.fillRect(0, 0, 256, 256);
  context.strokeStyle = ORANGE;
  context.lineWidth = 10;
  context.strokeRect(10, 10, 236, 236);
  context.lineWidth = 6;
  context.beginPath();
  context.moveTo(10, 10);
  context.lineTo(246, 246);
  context.moveTo(246, 10);
  context.lineTo(10, 246);
  context.stroke();
  return canvas;
}

// Plaque d'un tremplin : chevrons montants.
function createPadTexture(color) {
  const canvas = createCanvas(256, 256);
  const context = canvas.getContext('2d');
  context.clearRect(0, 0, 256, 256);
  const gradient = context.createRadialGradient(128, 128, 20, 128, 128, 126);
  gradient.addColorStop(0, `${color}55`);
  gradient.addColorStop(1, `${color}00`);
  context.fillStyle = gradient;
  context.fillRect(0, 0, 256, 256);
  context.strokeStyle = color;
  context.lineWidth = 14;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  for (let i = 0; i < 3; i += 1) {
    const y = 170 - i * 44;
    context.beginPath();
    context.moveTo(76, y);
    context.lineTo(128, y - 40);
    context.lineTo(180, y);
    context.stroke();
  }
  return canvas;
}

function repeated(canvas, repeatX, repeatY) {
  return toTexture(canvas, { repeatX, repeatY });
}

function addEdges(mesh, color) {
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(mesh.geometry),
    new THREE.LineBasicMaterial({ color, toneMapped: false }),
  );
  mesh.add(edges);
}

// Rampe : plan incliné de zLow (sol) à zHigh (hauteur), puis palier jusqu'à zTop.
function buildRamp(ramp, material, landingMaterial) {
  const group = new THREE.Group();
  const width = ramp.x1 - ramp.x0;
  const run = Math.abs(ramp.zHigh - ramp.zLow);
  const length = Math.hypot(run, ramp.height);
  const direction = Math.sign(ramp.zHigh - ramp.zLow);
  const slope = new THREE.Mesh(new THREE.BoxGeometry(width, THICKNESS, length), material);
  slope.position.set(
    (ramp.x0 + ramp.x1) / 2,
    ramp.height / 2 - THICKNESS / 2,
    (ramp.zLow + ramp.zHigh) / 2,
  );
  slope.rotation.x = Math.atan2(ramp.height, run) * direction;
  slope.castShadow = true;
  slope.receiveShadow = true;
  addEdges(slope, CYAN);
  group.add(slope);

  const landingLength = Math.abs(ramp.zTop - ramp.zHigh);
  if (landingLength > 0.01) {
    const landing = boxMesh(
      {
        x0: ramp.x0,
        x1: ramp.x1,
        y0: ramp.height - THICKNESS,
        y1: ramp.height,
        z0: Math.min(ramp.zHigh, ramp.zTop),
        z1: Math.max(ramp.zHigh, ramp.zTop),
      },
      landingMaterial,
    );
    group.add(landing);
  }
  return group;
}

function buildPad(pad, color, index) {
  const group = new THREE.Group();
  group.position.set(pad.x, 0.04, pad.z);
  const texture = toTexture(createPadTexture(color));
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(pad.radius * 1.35, 40),
    new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }),
  );
  disc.rotation.x = -Math.PI / 2;
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(pad.radius, 0.07, 10, 48),
    new THREE.MeshBasicMaterial({ color, toneMapped: false }),
  );
  ring.rotation.x = Math.PI / 2;
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(pad.radius * 0.8, pad.radius, 5, 24, 1, true),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    }),
  );
  beam.position.y = 2.5;
  group.add(disc, ring, beam);
  return { group, ring, beam, phase: index * 1.3 };
}

function createCoreVisual(box) {
  const group = new THREE.Group();
  const width = box.x1 - box.x0;
  const height = box.y1 - box.y0;
  const column = new THREE.Mesh(
    new THREE.CylinderGeometry(width * 0.34, width * 0.34, height, 24, 1, true),
    new THREE.MeshBasicMaterial({
      color: CYAN,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }),
  );
  const casing = new THREE.Mesh(
    new THREE.BoxGeometry(width, height, box.z1 - box.z0),
    new THREE.MeshStandardMaterial({ color: '#10151f', metalness: 0.8, roughness: 0.35 }),
  );
  casing.castShadow = true;
  const rings = [0.18, 0.4, 0.62, 0.84].map((fraction, index) => {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(width * 0.62, 0.09, 8, 36),
      new THREE.MeshBasicMaterial({ color: index % 2 ? ORANGE : CYAN, toneMapped: false }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = -height / 2 + height * fraction;
    return ring;
  });
  group.position.set((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2, (box.z0 + box.z1) / 2);
  group.add(casing, column, ...rings);
  return { group, rings };
}

function createScene(setup) {
  const { arena } = setup;
  const group = new THREE.Group();
  const halfX = arena.halfX;
  const halfZ = arena.halfZ;

  group.add(new THREE.HemisphereLight('#8aa4ff', '#2a1620', 1.15));
  const coreLight = new THREE.PointLight(CYAN, 90, 34, 1.6);
  coreLight.position.set(0, 7, 0);
  group.add(coreLight);
  const warmLight = new THREE.PointLight(ORANGE, 40, 40, 1.8);
  warmLight.position.set(0, 12.5, 0);
  group.add(warmLight);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(halfX * 2, halfZ * 2),
    new THREE.MeshStandardMaterial({
      map: repeated(createFloorTexture(), halfX / 2, halfZ / 2),
      roughness: 0.55,
      metalness: 0.6,
    }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);

  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(halfX * 2, halfZ * 2),
    new THREE.MeshStandardMaterial({ color: '#0d111b', roughness: 0.9 }),
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = arena.height;
  group.add(ceiling);

  // Quatre murs, tournés vers l'intérieur.
  const wallSpecs = [
    { length: halfX * 2, x: 0, z: -halfZ, ry: 0 },
    { length: halfX * 2, x: 0, z: halfZ, ry: Math.PI },
    { length: halfZ * 2, x: -halfX, z: 0, ry: Math.PI / 2 },
    { length: halfZ * 2, x: halfX, z: 0, ry: -Math.PI / 2 },
  ];
  const wallCanvas = createWallTexture();
  for (const spec of wallSpecs) {
    const wall = new THREE.Mesh(
      new THREE.PlaneGeometry(spec.length, arena.height),
      new THREE.MeshStandardMaterial({
        map: repeated(wallCanvas, spec.length / 4, arena.height / 4),
        roughness: 0.7,
        metalness: 0.5,
      }),
    );
    wall.position.set(spec.x, arena.height / 2, spec.z);
    wall.rotation.y = spec.ry;
    wall.receiveShadow = true;
    group.add(wall);
  }

  // Plafonniers : barrettes lumineuses en rangées.
  const lampMaterial = new THREE.MeshBasicMaterial({ color: '#cfe9ff', toneMapped: false });
  const lamps = [];
  for (const x of [-14, -5, 5, 14]) {
    for (const z of [-14, 0, 14]) {
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(5, 0.15, 0.7), lampMaterial.clone());
      lamp.position.set(x, arena.height - 0.1, z);
      group.add(lamp);
      lamps.push(lamp);
    }
  }

  const gratingTexture = toTexture(createGratingTexture(), { repeatX: 6, repeatY: 2 });
  const materials = {
    deck: new THREE.MeshStandardMaterial({ map: gratingTexture, roughness: 0.5, metalness: 0.7 }),
    pillar: new THREE.MeshStandardMaterial({
      map: toTexture(createPillarTexture()),
      roughness: 0.55,
      metalness: 0.65,
    }),
    crate: new THREE.MeshStandardMaterial({
      map: toTexture(createCrateTexture()),
      roughness: 0.6,
      metalness: 0.4,
    }),
  };

  let core = null;
  for (const box of arena.boxes) {
    if (box.kind === 'core') {
      core = createCoreVisual(box);
      group.add(core.group);
      continue;
    }
    const mesh = boxMesh(box, materials[box.kind] ?? materials.crate);
    if (box.kind === 'deck') addEdges(mesh, CYAN);
    if (box.kind === 'crate') addEdges(mesh, ORANGE);
    group.add(mesh);
  }
  for (const ramp of arena.ramps) group.add(buildRamp(ramp, materials.deck, materials.deck));

  const pads = arena.pads.map((pad, index) => buildPad(pad, index % 2 ? ORANGE : CYAN, index));
  for (const pad of pads) group.add(pad.group);

  const dust = createDust({ count: 220, halfX, halfZ, height: arena.height, color: '#9fd8ff' });
  group.add(dust.points);

  return {
    group,

    viewpoints: {
      shadowExtent: Math.max(halfX, halfZ) + 6,
      follow: [0, 9, 11],
      overview: {
        position: [0, arena.height + 12, halfZ + 14],
        target: [0, 1.5, 0],
        sway: 2,
      },
    },

    update(delta, time, game) {
      // Plus la bombe approche de l'explosion, plus le noyau s'emballe.
      const urgency = game && game.carrier ? 1 - game.remainingMs / game.totalMs : 0;
      const rate = 1 + urgency * 3;
      core?.rings.forEach((ring, index) => {
        ring.rotation.z += delta * rate * (index % 2 ? -1.4 : 1.1);
        ring.scale.setScalar(1 + Math.sin(time * 2 * rate + index) * 0.04);
      });
      coreLight.intensity = 80 + Math.sin(time * 3 * rate) * 18 + urgency * 40;
      for (const pad of pads) {
        const pulse = 0.5 + 0.5 * Math.sin(time * 3 + pad.phase);
        pad.ring.scale.setScalar(1 + pulse * 0.08);
        pad.beam.material.opacity = 0.1 + pulse * 0.12;
      }
      lamps.forEach((lamp, index) => {
        const flicker = Math.sin(time * 41 + index * 5.3) > 0.985 ? 0.35 : 1;
        lamp.material.color.setScalar(flicker);
      });
      dust.update(delta);
    },

    isOverGround: (x, z) => Math.abs(x) <= halfX && Math.abs(z) <= halfZ,
  };
}

export default Object.freeze({
  id: 'unstable-core',
  controlsHint: CONTROLS_HINT,
  hitbox: Object.freeze({ radius: 0.5, height: 1.9 }),
  createScene,
  createView: createNoyauView,
});
