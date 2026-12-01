// « Protocole Fantôme » : labyrinthe de coursives et de salles de serveurs presque noir. Le décor
// affiche le plan envoyé par le serveur (les murs affichés sont ceux des collisions) ; il ne
// décide de rien. Le flash rouge global est un simple effet d'éclairage.

import { boxMesh, createCanvas, createDust, createRandom, toTexture } from '../engine/fpsKit.js';
import * as THREE from '../engine/three.js';
import { createGhostView } from './GhostView.js';

const CONTROLS_HINT =
  'ZQSD / flèches : bouger · Maj maintenue : se faufiler en silence · E ou clic gauche : sonar, puis ruée plasma · Échap : libérer la souris';

const WALL_COLOR = '#3a4f78';
const NEON_COLORS = Object.freeze(['#36e6ff', '#ff3bd4', '#6dff9a']);
const FLASH_DECAY_S = 0.9;

function createWallTexture() {
  const canvas = createCanvas(256, 256);
  const context = canvas.getContext('2d');
  const random = createRandom(31);
  context.fillStyle = '#121a2a';
  context.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 30; i += 1) {
    context.fillStyle = `rgba(${20 + random() * 30},${30 + random() * 40},${50 + random() * 50},0.5)`;
    context.fillRect(random() * 256, random() * 256, 16 + random() * 60, 6 + random() * 24);
  }
  // Panneaux de coque, rivets et voyants de baie de serveurs.
  context.strokeStyle = 'rgba(0,0,0,0.7)';
  context.lineWidth = 3;
  for (let i = 0; i <= 256; i += 85) {
    context.beginPath();
    context.moveTo(i, 0);
    context.lineTo(i, 256);
    context.moveTo(0, i);
    context.lineTo(256, i);
    context.stroke();
  }
  context.fillStyle = '#2b3a58';
  for (let x = 10; x < 256; x += 85) {
    for (let y = 10; y < 256; y += 85) context.fillRect(x, y, 5, 5);
  }
  for (let i = 0; i < 14; i += 1) {
    context.fillStyle = i % 3 === 0 ? '#36e6ff' : i % 3 === 1 ? '#6dff9a' : '#ff9a3a';
    context.fillRect(18 + random() * 220, 18 + random() * 220, 4, 4);
  }
  return canvas;
}

function createFloorTexture() {
  const canvas = createCanvas(256, 256);
  const context = canvas.getContext('2d');
  context.fillStyle = '#0a0f1a';
  context.fillRect(0, 0, 256, 256);
  context.strokeStyle = 'rgba(54,230,255,0.22)';
  context.lineWidth = 2;
  context.strokeRect(2, 2, 252, 252);
  context.strokeStyle = 'rgba(255,255,255,0.05)';
  context.lineWidth = 1;
  for (let i = 32; i < 256; i += 32) {
    context.beginPath();
    context.moveTo(i, 0);
    context.lineTo(i, 256);
    context.moveTo(0, i);
    context.lineTo(256, i);
    context.stroke();
  }
  return canvas;
}

function createScene(setup) {
  const { arena } = setup;
  const group = new THREE.Group();
  const extent = arena.half;

  const wallMaterial = new THREE.MeshStandardMaterial({
    color: WALL_COLOR,
    map: toTexture(createWallTexture(), { repeatX: 1, repeatY: 1 }),
    roughness: 0.7,
    metalness: 0.6,
  });
  for (const box of arena.boxes) group.add(boxMesh(box, wallMaterial));

  // Sol sombre, quadrillé à la tuile.
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(extent * 2, extent * 2),
    new THREE.MeshStandardMaterial({
      map: toTexture(createFloorTexture(), { repeatX: arena.size, repeatY: arena.size }),
      roughness: 0.4,
      metalness: 0.7,
    }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);

  // Plafond : il enferme le labyrinthe et arrête la lumière du ciel, donc l'intérieur reste sombre.
  const ceiling = new THREE.Mesh(
    new THREE.BoxGeometry(extent * 2 + 4, 0.6, extent * 2 + 4),
    new THREE.MeshStandardMaterial({ color: '#05070d', roughness: 0.9, metalness: 0.2 }),
  );
  ceiling.position.y = arena.height + 0.3;
  ceiling.castShadow = true;
  group.add(ceiling);

  // Liserés néon au pied des murs : seuls repères lumineux du labyrinthe.
  const stripGeometry = new THREE.BoxGeometry(1, 0.07, 1);
  const stripMaterials = NEON_COLORS.map(
    (color) => new THREE.MeshBasicMaterial({ color, toneMapped: false, transparent: true, opacity: 0.8 }),
  );
  arena.boxes.forEach((box, index) => {
    const material = stripMaterials[index % stripMaterials.length];
    const width = box.x1 - box.x0;
    const depth = box.z1 - box.z0;
    const cx = (box.x0 + box.x1) / 2;
    const cz = (box.z0 + box.z1) / 2;
    const lines = [
      [cx, box.z0 - 0.04, width, 0.08],
      [cx, box.z1 + 0.04, width, 0.08],
      [box.x0 - 0.04, cz, 0.08, depth],
      [box.x1 + 0.04, cz, 0.08, depth],
    ];
    for (const [x, z, w, d] of lines) {
      const strip = new THREE.Mesh(stripGeometry, material);
      strip.scale.set(w, 1, d);
      strip.position.set(x, 0.05, z);
      group.add(strip);
    }
  });

  // Quelques lampes rouges de veille, très faibles, réparties dans le plafond.
  const lampMaterial = new THREE.MeshBasicMaterial({ color: '#ff3b3b', toneMapped: false });
  const lampGeometry = new THREE.BoxGeometry(0.5, 0.06, 0.5);
  const random = createRandom(17);
  const open = [];
  arena.tiles.forEach((line, row) => {
    [...line].forEach((cell, column) => {
      if (cell === '.') open.push({ column, row });
    });
  });
  for (let i = 0; i < 16; i += 1) {
    const spot = open[Math.floor(random() * open.length)];
    const lamp = new THREE.Mesh(lampGeometry, lampMaterial);
    lamp.position.set(
      -extent + (spot.column + 0.5) * arena.tile,
      arena.height - 0.05,
      -extent + (spot.row + 0.5) * arena.tile,
    );
    group.add(lamp);
  }

  // Éclairage d'ambiance : lueur bleue diffuse et flash rouge global.
  const ambient = new THREE.PointLight('#2a5cff', 6, extent * 1.2, 1.8);
  ambient.position.set(0, arena.height - 0.5, 0);
  group.add(ambient);
  // Faible lueur uniforme : les murs restent devinables sans éclairer le labyrinthe.
  group.add(new THREE.AmbientLight('#6f8fd0', 1.4));
  const flashLight = new THREE.PointLight('#ff2a2a', 0, extent * 2.2, 1.2);
  flashLight.position.set(0, arena.height - 0.6, 0);
  group.add(flashLight);

  const dust = createDust({
    count: 260,
    halfX: extent,
    halfZ: extent,
    height: arena.height,
    color: '#7fb4ff',
    size: 0.09,
    seed: 63,
  });
  group.add(dust.points);

  let flash = 0;

  return {
    group,

    viewpoints: {
      shadowExtent: extent + 4,
      follow: [0, 14, 10],
      overview: {
        position: [0, extent * 1.9, extent * 0.8],
        target: [0, 0, 0],
        sway: 1.5,
      },
    },

    update(delta, time) {
      dust.update(delta, { x: 0.12, z: 0.05 });
      flash = Math.max(0, flash - delta / FLASH_DECAY_S);
      flashLight.intensity = flash * 420;
      ambient.intensity = 6 + Math.sin(time * 0.8) * 1.2;
      lampMaterial.color.set(flash > 0 ? '#ff7a7a' : '#ff3b3b');
    },

    handleEvent(event) {
      if (event.type === 'redFlash') flash = 1;
    },

    isOverGround: (x, z) => Math.abs(x) <= extent && Math.abs(z) <= extent,

    dispose() {
      stripGeometry.dispose();
      lampGeometry.dispose();
      lampMaterial.dispose();
      for (const material of stripMaterials) material.dispose();
    },
  };
}

export default Object.freeze({
  id: 'ghost-protocol',
  controlsHint: CONTROLS_HINT,
  hitbox: Object.freeze({ radius: 0.5, height: 1.9, crouchedHeight: 1.1 }),
  createScene,
  createView: createGhostView,
});
