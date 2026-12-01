// « Zone de Quarantaine » : pont extérieur d'un croiseur balayé par une tempête de radiations,
// et dôme énergétique cyan qui se déplace et rétrécit. Le décor affiche l'état du serveur
// (position et rayon du dôme) ; il ne décide de rien.

import { boxMesh, createCanvas, createDust, createRandom, toTexture } from '../engine/fpsKit.js';
import * as THREE from '../engine/three.js';
import { createQuarantineView } from './QuarantineView.js';

const CONTROLS_HINT =
  'ZQSD / flèches : bouger · Espace : sauter · E ou clic gauche : onde répulsive · Restez dans le dôme cyan · Échap : libérer la souris';
const CYAN = '#36e6ff';
const TOXIC = '#7dff4a';
const STORM_COUNT = 420;
// Vitesse (par seconde) à laquelle le dôme affiché rejoint celui du serveur.
const DOME_FOLLOW = 12;

function createDeckTexture() {
  const canvas = createCanvas(512, 512);
  const context = canvas.getContext('2d');
  const random = createRandom(31);
  context.fillStyle = '#1a202c';
  context.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 2500; i += 1) {
    context.fillStyle = `rgba(255,255,255,${0.008 + random() * 0.03})`;
    context.fillRect(random() * 512, random() * 512, 1 + random() * 3, 1 + random() * 3);
  }
  context.strokeStyle = '#2f3a52';
  context.lineWidth = 4;
  for (let i = 0; i <= 512; i += 128) {
    context.beginPath();
    context.moveTo(i, 0);
    context.lineTo(i, 512);
    context.moveTo(0, i);
    context.lineTo(512, i);
    context.stroke();
  }
  // Rivets et hachures de signalisation.
  context.fillStyle = '#566383';
  for (let x = 16; x < 512; x += 64) {
    for (let y = 16; y < 512; y += 64) context.fillRect(x, y, 5, 5);
  }
  context.fillStyle = 'rgba(255,190,40,0.55)';
  for (let i = 0; i < 6; i += 1) {
    context.save();
    context.translate(20 + i * 20, 490);
    context.rotate(-0.6);
    context.fillRect(0, 0, 9, 40);
    context.restore();
  }
  return canvas;
}

function createHullTexture() {
  const canvas = createCanvas(256, 256);
  const context = canvas.getContext('2d');
  const random = createRandom(57);
  context.fillStyle = '#232b3d';
  context.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 24; i += 1) {
    context.fillStyle = `rgba(${40 + random() * 40},${50 + random() * 40},${70 + random() * 40},0.5)`;
    context.fillRect(random() * 256, random() * 256, 30 + random() * 60, 10 + random() * 30);
  }
  context.strokeStyle = 'rgba(0,0,0,0.5)';
  context.lineWidth = 3;
  for (let i = 0; i < 256; i += 64) {
    context.beginPath();
    context.moveTo(0, i);
    context.lineTo(256, i);
    context.stroke();
  }
  context.fillStyle = 'rgba(255,60,40,0.8)';
  context.fillRect(8, 120, 240, 5);
  return canvas;
}

function createCrateTexture() {
  const canvas = createCanvas(128, 128);
  const context = canvas.getContext('2d');
  context.fillStyle = '#3a4258';
  context.fillRect(0, 0, 128, 128);
  context.strokeStyle = '#7de0ff';
  context.lineWidth = 5;
  context.strokeRect(6, 6, 116, 116);
  context.beginPath();
  context.moveTo(6, 6);
  context.lineTo(122, 122);
  context.moveTo(122, 6);
  context.lineTo(6, 122);
  context.stroke();
  context.fillStyle = '#ffb02a';
  context.fillRect(48, 52, 32, 24);
  return canvas;
}

function createDebrisTexture() {
  const canvas = createCanvas(128, 128);
  const context = canvas.getContext('2d');
  const random = createRandom(73);
  context.fillStyle = '#2a2420';
  context.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 90; i += 1) {
    context.fillStyle = `rgba(${90 + random() * 80},${50 + random() * 30},${20 + random() * 20},0.35)`;
    context.fillRect(random() * 128, random() * 128, 4 + random() * 18, 2 + random() * 10);
  }
  return canvas;
}

function createWallTexture() {
  const canvas = createCanvas(128, 64);
  const context = canvas.getContext('2d');
  context.fillStyle = '#2b3550';
  context.fillRect(0, 0, 128, 64);
  context.fillStyle = '#ffb02a';
  context.fillRect(0, 0, 128, 7);
  context.fillStyle = 'rgba(54,230,255,0.9)';
  context.fillRect(0, 56, 128, 4);
  return canvas;
}

// Coque du croiseur qui s'élève derrière le pont : tours, antennes et fenêtres.
function buildCruiser(arena, hullTexture, random) {
  const group = new THREE.Group();
  const hullMaterial = new THREE.MeshStandardMaterial({ map: hullTexture, roughness: 0.6, metalness: 0.8 });
  const lightMaterial = new THREE.MeshBasicMaterial({ color: '#ffdca0', toneMapped: false });
  const wall = new THREE.Mesh(
    new THREE.BoxGeometry(arena.halfX * 2 + 24, arena.height + 18, 3),
    hullMaterial,
  );
  wall.position.set(0, (arena.height + 18) / 2 - 4, -arena.halfZ - 3);
  wall.receiveShadow = true;
  group.add(wall);
  for (let i = 0; i < 9; i += 1) {
    const width = 4 + random() * 5;
    const height = 8 + random() * 14;
    const tower = new THREE.Mesh(new THREE.BoxGeometry(width, height, 5 + random() * 3), hullMaterial);
    tower.position.set(-arena.halfX + 4 + i * 7.6, arena.height + height / 2 - 2, -arena.halfZ - 5);
    tower.castShadow = true;
    group.add(tower);
    for (let w = 0; w < 5; w += 1) {
      const window = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.35), lightMaterial);
      window.position.set(
        tower.position.x + (random() - 0.5) * (width - 1),
        tower.position.y + (random() - 0.5) * (height - 2),
        tower.position.z + 3.2,
      );
      group.add(window);
    }
  }
  const antenna = new THREE.Mesh(
    new THREE.CylinderGeometry(0.15, 0.3, 14, 8),
    new THREE.MeshStandardMaterial({ color: '#3a4258', roughness: 0.5, metalness: 0.8 }),
  );
  antenna.position.set(arena.halfX - 6, arena.height + 5, -arena.halfZ - 4);
  group.add(antenna);
  const beacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.4, 12, 8),
    new THREE.MeshBasicMaterial({ color: '#ff3b30', toneMapped: false }),
  );
  beacon.position.set(arena.halfX - 6, arena.height + 12.4, -arena.halfZ - 4);
  group.add(beacon);
  return { group, beacon };
}

// Particules de la tempête : traînées vertes qui filent de biais au-dessus du pont.
function buildStorm(arena) {
  const random = createRandom(101);
  const positions = new Float32Array(STORM_COUNT * 3);
  const speeds = new Float32Array(STORM_COUNT);
  for (let i = 0; i < STORM_COUNT; i += 1) {
    positions[i * 3] = (random() * 2 - 1) * (arena.halfX + 10);
    positions[i * 3 + 1] = random() * (arena.height + 6);
    positions[i * 3 + 2] = (random() * 2 - 1) * (arena.halfZ + 10);
    speeds[i] = 14 + random() * 22;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const points = new THREE.Points(
    geometry,
    new THREE.PointsMaterial({
      color: TOXIC,
      size: 0.16,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    }),
  );
  points.frustumCulled = false;
  const limitX = arena.halfX + 10;
  return {
    points,
    update(delta) {
      for (let i = 0; i < STORM_COUNT; i += 1) {
        positions[i * 3] += speeds[i] * delta;
        positions[i * 3 + 1] -= speeds[i] * delta * 0.25;
        if (positions[i * 3] > limitX) positions[i * 3] = -limitX;
        if (positions[i * 3 + 1] < 0) positions[i * 3 + 1] = arena.height + 6;
      }
      geometry.attributes.position.needsUpdate = true;
    },
  };
}

function createDome() {
  const group = new THREE.Group();
  const shell = new THREE.Mesh(
    new THREE.SphereGeometry(1, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshBasicMaterial({
      color: CYAN,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    }),
  );
  const wire = new THREE.Mesh(
    new THREE.SphereGeometry(1.004, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshBasicMaterial({
      color: CYAN,
      wireframe: true,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }),
  );
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.97, 1, 96),
    new THREE.MeshBasicMaterial({
      color: CYAN,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.05;
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(1, 64),
    new THREE.MeshBasicMaterial({
      color: CYAN,
      transparent: true,
      opacity: 0.1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0.04;
  group.add(shell, wire, ring, floor);
  group.visible = false;
  return { group, shell, wire, ring };
}

function createScene(setup) {
  const { arena, dome: domeSpec } = setup;
  const group = new THREE.Group();

  group.add(new THREE.HemisphereLight('#6a8a9a', '#10201a', 0.9));
  const stormLight = new THREE.PointLight(TOXIC, 40, 90, 1.5);
  stormLight.position.set(0, arena.height + 6, 0);
  group.add(stormLight);
  const domeLight = new THREE.PointLight(CYAN, 60, 40, 1.6);
  domeLight.position.set(0, 3, 0);
  group.add(domeLight);

  const deckTexture = toTexture(createDeckTexture(), { repeatX: arena.halfX / 4, repeatY: arena.halfZ / 4 });
  const deck = new THREE.Mesh(
    new THREE.BoxGeometry(arena.halfX * 2, 1, arena.halfZ * 2),
    new THREE.MeshStandardMaterial({ map: deckTexture, roughness: 0.55, metalness: 0.7 }),
  );
  deck.position.y = -0.5;
  deck.receiveShadow = true;
  group.add(deck);

  const railMaterial = new THREE.MeshStandardMaterial({ color: '#566383', roughness: 0.4, metalness: 0.9 });
  const glowMaterial = new THREE.MeshBasicMaterial({ color: '#ff3b30', toneMapped: false });
  const rail = (x, z, width, depth) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, 0.15, depth), railMaterial);
    mesh.position.set(x, 1.1, z);
    group.add(mesh);
  };
  rail(0, arena.halfZ - 0.1, arena.halfX * 2, 0.15);
  rail(0, -arena.halfZ + 0.1, arena.halfX * 2, 0.15);
  rail(arena.halfX - 0.1, 0, 0.15, arena.halfZ * 2);
  rail(-arena.halfX + 0.1, 0, 0.15, arena.halfZ * 2);
  for (let i = -6; i <= 6; i += 1) {
    for (const z of [-arena.halfZ + 0.1, arena.halfZ - 0.1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.1, 0.12), railMaterial);
      post.position.set((i / 6) * (arena.halfX - 0.5), 0.55, z);
      group.add(post);
    }
  }
  for (const x of [-arena.halfX, arena.halfX]) {
    for (const z of [-arena.halfZ, arena.halfZ]) {
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.25, 10, 8), glowMaterial);
      lamp.position.set(x, 1.3, z);
      group.add(lamp);
    }
  }

  const materials = {
    crate: new THREE.MeshStandardMaterial({ map: toTexture(createCrateTexture()), roughness: 0.55, metalness: 0.6 }),
    debris: new THREE.MeshStandardMaterial({ map: toTexture(createDebrisTexture()), roughness: 0.9, metalness: 0.4 }),
    wall: new THREE.MeshStandardMaterial({
      map: toTexture(createWallTexture()),
      roughness: 0.5,
      metalness: 0.7,
      emissive: '#0a1a26',
    }),
  };
  for (const box of arena.boxes) group.add(boxMesh(box, materials[box.kind] ?? materials.crate));

  const random = createRandom(11);
  const cruiser = buildCruiser(arena, toTexture(createHullTexture(), { repeatX: 4, repeatY: 1 }), random);
  group.add(cruiser.group);

  const storm = buildStorm(arena);
  group.add(storm.points);
  const dust = createDust({
    count: 140,
    halfX: arena.halfX,
    halfZ: arena.halfZ,
    height: 8,
    color: '#b8ffa0',
    seed: 5,
  });
  group.add(dust.points);

  const dome = createDome();
  group.add(dome.group);
  const shown = { x: 0, z: 0, radius: domeSpec.startRadius, ready: false };

  return {
    group,

    viewpoints: {
      shadowExtent: arena.halfX + 4,
      follow: [0, 18, 20],
      overview: {
        position: [0, 26, 34],
        target: [0, 0, 0],
        sway: 3,
      },
    },

    update(delta, time, game) {
      storm.update(delta);
      dust.update(delta, { x: 0.6, z: 0.1 });
      cruiser.beacon.visible = Math.sin(time * 3) > -0.3;
      stormLight.intensity = 30 + Math.sin(time * 2.3) * 8 + (Math.sin(time * 17) > 0.96 ? 40 : 0);

      if (!game) {
        dome.group.visible = false;
        domeLight.intensity = 0;
        return;
      }
      if (!shown.ready) {
        shown.x = game.x;
        shown.z = game.z;
        shown.radius = game.radius;
        shown.ready = true;
      }
      const follow = 1 - Math.exp(-DOME_FOLLOW * delta);
      shown.x += (game.x - shown.x) * follow;
      shown.z += (game.z - shown.z) * follow;
      shown.radius += (game.radius - shown.radius) * follow;

      dome.group.visible = true;
      dome.group.position.set(shown.x, 0, shown.z);
      dome.group.scale.set(shown.radius, shown.radius * 0.9, shown.radius);
      // Le dôme pulse et vire à l'alerte quand il rétrécit.
      const pulse = 0.5 + 0.5 * Math.sin(time * (game.shrinking ? 7 : 2.5));
      dome.shell.material.opacity = 0.12 + pulse * (game.shrinking ? 0.1 : 0.05);
      dome.wire.rotation.y += delta * 0.15;
      dome.ring.material.opacity = 0.7 + pulse * 0.3;
      domeLight.position.set(shown.x, 3, shown.z);
      domeLight.intensity = 45 + pulse * 25;
    },

    isOverGround: (x, z) => Math.abs(x) <= arena.halfX && Math.abs(z) <= arena.halfZ,
  };
}

export default Object.freeze({
  id: 'quarantine-zone',
  controlsHint: CONTROLS_HINT,
  hitbox: Object.freeze({ radius: 0.5, height: 1.9 }),
  createScene,
  createView: createQuarantineView,
});
