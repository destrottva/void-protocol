// « Gravité Zéro » : champ de débris de coque qui flotte dans le vide, sans rambarde, devant une
// nébuleuse et un croiseur éventré. Le décor affiche l'état du serveur (gravité en cours et
// annoncée) ; il ne décide de rien.

import { boxMesh, createCanvas, createDust, createRandom, toTexture } from '../engine/fpsKit.js';
import * as THREE from '../engine/three.js';
import { createZeroGravityView } from './ZeroGravityView.js';

const CONTROLS_HINT =
  'ZQSD / flèches : bouger · Espace : sauter · E ou clic gauche : canon à impulsion · Surveillez la gravité · Échap : libérer la souris';

// Teinte du décor selon la gravité : lunaire bleutée, normale neutre, lourde ambrée.
const GRAVITY_TINTS = Object.freeze({
  0.35: '#6fc8ff',
  1: '#ffffff',
  1.8: '#ff9a4a',
});
const PIECE_THICKNESS = 1.2;
const FLOATER_COUNT = 26;

function createHullTexture() {
  const canvas = createCanvas(256, 256);
  const context = canvas.getContext('2d');
  const random = createRandom(19);
  context.fillStyle = '#232a3a';
  context.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 40; i += 1) {
    context.fillStyle = `rgba(${50 + random() * 50},${58 + random() * 50},${80 + random() * 50},0.45)`;
    context.fillRect(random() * 256, random() * 256, 20 + random() * 70, 8 + random() * 30);
  }
  context.strokeStyle = 'rgba(0,0,0,0.55)';
  context.lineWidth = 3;
  for (let i = 0; i <= 256; i += 64) {
    context.beginPath();
    context.moveTo(i, 0);
    context.lineTo(i, 256);
    context.moveTo(0, i);
    context.lineTo(256, i);
    context.stroke();
  }
  context.fillStyle = '#566383';
  for (let x = 12; x < 256; x += 64) {
    for (let y = 12; y < 256; y += 64) context.fillRect(x, y, 5, 5);
  }
  // Hachures de signalisation et impacts de métal fondu.
  context.fillStyle = 'rgba(255,176,42,0.5)';
  for (let i = 0; i < 5; i += 1) {
    context.save();
    context.translate(12 + i * 18, 226);
    context.rotate(-0.6);
    context.fillRect(0, 0, 8, 34);
    context.restore();
  }
  context.fillStyle = 'rgba(255,90,40,0.35)';
  for (let i = 0; i < 6; i += 1) {
    context.beginPath();
    context.arc(random() * 256, random() * 256, 4 + random() * 12, 0, Math.PI * 2);
    context.fill();
  }
  return canvas;
}

function createNebulaTexture() {
  const canvas = createCanvas(512, 512);
  const context = canvas.getContext('2d');
  const random = createRandom(7);
  context.fillStyle = '#04050d';
  context.fillRect(0, 0, 512, 512);
  const colors = ['120,60,255', '40,160,255', '255,60,150', '60,255,200'];
  for (let i = 0; i < 38; i += 1) {
    const x = random() * 512;
    const y = random() * 512;
    const radius = 60 + random() * 150;
    const gradient = context.createRadialGradient(x, y, 0, x, y, radius);
    const color = colors[Math.floor(random() * colors.length)];
    gradient.addColorStop(0, `rgba(${color},0.20)`);
    gradient.addColorStop(1, `rgba(${color},0)`);
    context.fillStyle = gradient;
    context.fillRect(0, 0, 512, 512);
  }
  for (let i = 0; i < 320; i += 1) {
    context.fillStyle = `rgba(255,255,255,${0.2 + random() * 0.7})`;
    context.fillRect(random() * 512, random() * 512, 1 + random() * 1.6, 1 + random() * 1.6);
  }
  return canvas;
}

// Dôme de nébuleuse qui enveloppe tout le champ.
function buildSky() {
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(150, 32, 16),
    new THREE.MeshBasicMaterial({
      map: toTexture(createNebulaTexture(), { repeatX: 2, repeatY: 1 }),
      side: THREE.BackSide,
      toneMapped: false,
      fog: false,
    }),
  );
  return sky;
}

// Un morceau de coque : dalle épaisse, liseré lumineux, contrefort et antenne cassée.
function buildPiece(piece, index, hullMaterial, edgeMaterial, random) {
  const group = new THREE.Group();
  const width = piece.x1 - piece.x0;
  const depth = piece.z1 - piece.z0;
  const slab = boxMesh(
    { x0: piece.x0, x1: piece.x1, y0: -PIECE_THICKNESS, y1: 0, z0: piece.z0, z1: piece.z1 },
    hullMaterial,
  );
  group.add(slab);

  // Liseré néon sur les quatre arêtes supérieures : le bord se lit de loin.
  const edge = (x, z, w, d) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, 0.08, d), edgeMaterial);
    mesh.position.set(x, 0.04, z);
    group.add(mesh);
  };
  const cx = (piece.x0 + piece.x1) / 2;
  const cz = (piece.z0 + piece.z1) / 2;
  edge(cx, piece.z0 + 0.06, width, 0.12);
  edge(cx, piece.z1 - 0.06, width, 0.12);
  edge(piece.x0 + 0.06, cz, 0.12, depth);
  edge(piece.x1 - 0.06, cz, 0.12, depth);

  // Masse de coque déchiquetée sous la dalle : elle ne cache aucune cible.
  const chunkCount = 3 + (index % 3);
  for (let i = 0; i < chunkCount; i += 1) {
    const size = 1 + random() * 2.2;
    const chunk = new THREE.Mesh(new THREE.DodecahedronGeometry(size, 0), hullMaterial);
    chunk.position.set(
      piece.x0 + random() * width,
      -PIECE_THICKNESS - size * 0.6 - random() * 1.2,
      piece.z0 + random() * depth,
    );
    chunk.rotation.set(random() * 3, random() * 3, random() * 3);
    chunk.castShadow = true;
    group.add(chunk);
  }
  return group;
}

// Débris qui dérivent autour du champ : purement décoratifs, bien en dessous des joueurs.
function buildFloaters(hullMaterial, extent) {
  const random = createRandom(53);
  const items = [];
  const group = new THREE.Group();
  for (let i = 0; i < FLOATER_COUNT; i += 1) {
    const mesh = new THREE.Mesh(
      random() > 0.5
        ? new THREE.BoxGeometry(0.8 + random() * 2.4, 0.4 + random() * 1.2, 0.8 + random() * 2.4)
        : new THREE.OctahedronGeometry(0.6 + random() * 1.6, 0),
      hullMaterial,
    );
    const angle = random() * Math.PI * 2;
    const distance = 14 + random() * (extent + 18);
    mesh.position.set(
      Math.cos(angle) * distance,
      -6 - random() * 18,
      Math.sin(angle) * distance,
    );
    mesh.rotation.set(random() * 3, random() * 3, random() * 3);
    group.add(mesh);
    items.push({
      mesh,
      spin: new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(0.5),
      drift: 0.15 + random() * 0.4,
      phase: random() * Math.PI * 2,
      baseY: mesh.position.y,
    });
  }
  return {
    group,
    update(delta, time) {
      for (const item of items) {
        item.mesh.rotation.x += item.spin.x * delta;
        item.mesh.rotation.y += item.spin.y * delta;
        item.mesh.rotation.z += item.spin.z * delta;
        item.mesh.position.y = item.baseY + Math.sin(time * item.drift + item.phase) * 1.2;
      }
    },
  };
}

// Cercles concentriques au-dessus du vide, qui pulsent à la teinte de la gravité.
function buildGravityRings(extent) {
  const group = new THREE.Group();
  const rings = [];
  for (let i = 0; i < 3; i += 1) {
    const material = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const radius = extent * (0.55 + i * 0.22);
    const ring = new THREE.Mesh(new THREE.RingGeometry(radius - 0.12, radius, 128), material);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = -3.2 - i * 1.6;
    group.add(ring);
    rings.push({ ring, material, radius });
  }
  return { group, rings };
}

function createScene(setup) {
  const { field } = setup;
  const group = new THREE.Group();

  group.add(buildSky());
  group.add(new THREE.HemisphereLight('#8aa4ff', '#1a1030', 0.8));
  const gravityLight = new THREE.PointLight('#ffffff', 55, 70, 1.6);
  gravityLight.position.set(0, 9, 0);
  group.add(gravityLight);

  const hullMaterial = new THREE.MeshStandardMaterial({
    map: toTexture(createHullTexture(), { repeatX: 3, repeatY: 3 }),
    roughness: 0.55,
    metalness: 0.75,
  });
  const edgeMaterial = new THREE.MeshBasicMaterial({ color: '#36e6ff', toneMapped: false });
  const random = createRandom(23);
  field.pieces.forEach((piece, index) => {
    group.add(buildPiece(piece, index, hullMaterial, edgeMaterial, random));
  });

  const floaters = buildFloaters(hullMaterial, field.extent);
  group.add(floaters.group);
  const rings = buildGravityRings(field.extent);
  group.add(rings.group);
  const dust = createDust({
    count: 220,
    halfX: field.extent,
    halfZ: field.extent,
    height: 14,
    color: '#cfe0ff',
    size: 0.14,
    seed: 41,
  });
  group.add(dust.points);

  const tint = new THREE.Color('#ffffff');
  const wanted = new THREE.Color('#ffffff');
  const alertColor = new THREE.Color('#ff3b3b');

  return {
    group,

    viewpoints: {
      shadowExtent: field.extent + 6,
      follow: [0, 12, 16],
      overview: {
        position: [0, 30, 40],
        target: [0, -2, 0],
        sway: 3,
      },
    },

    update(delta, time, game) {
      floaters.update(delta, time);
      // En apesanteur lunaire la poussière flotte vers le haut, en gravité lourde elle chute.
      const gravity = game?.gravity ?? 1;
      dust.update(delta, { x: 0.3, z: 0.1 });
      wanted.set(GRAVITY_TINTS[gravity] ?? '#ffffff');
      // Pendant l'annonce du changement, le décor clignote à la teinte de la prochaine gravité.
      let intensity = 55;
      if (game?.warning) {
        const next = new THREE.Color(GRAVITY_TINTS[game.nextGravity] ?? '#ffffff');
        const blink = Math.sin(time * 14) > 0;
        wanted.copy(blink ? next : alertColor.clone().lerp(next, 0.5));
        intensity = blink ? 110 : 40;
      }
      tint.lerp(wanted, 1 - Math.exp(-8 * delta));
      gravityLight.color.copy(tint);
      gravityLight.intensity += (intensity - gravityLight.intensity) * (1 - Math.exp(-10 * delta));
      edgeMaterial.color.copy(tint).lerp(new THREE.Color('#36e6ff'), gravity === 1 ? 1 : 0.15);
      rings.rings.forEach(({ ring, material }, index) => {
        material.color.copy(tint);
        material.opacity = 0.14 + 0.1 * Math.sin(time * (1.2 + index * 0.4) + index);
        ring.rotation.z += delta * 0.05 * (index % 2 === 0 ? 1 : -1);
      });
    },

    isOverGround: (x, z) =>
      field.pieces.some((piece) => x >= piece.x0 && x <= piece.x1 && z >= piece.z0 && z <= piece.z1),
  };
}

export default Object.freeze({
  id: 'zero-gravity',
  controlsHint: CONTROLS_HINT,
  hitbox: Object.freeze({ radius: 0.55, height: 1.8 }),
  createScene,
  createView: createZeroGravityView,
});
