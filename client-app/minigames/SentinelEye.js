// « L'Œil de la Sentinelle » : longue salle des machines surveillée par une tourelle IA géante
// fixée au mur du fond. Le décor affiche la phase envoyée par le serveur (verte, alerte, rouge)
// en teintant l'œil, les lampes et le cône de balayage ; il ne décide de rien.

import { boxMesh, createCanvas, createDust, createRandom, toTexture } from '../engine/fpsKit.js';
import * as THREE from '../engine/three.js';
import { createSentinelView } from './SentinelView.js';

const CONTROLS_HINT =
  'ZQSD / flèches : bouger · Espace : sauter · E ou clic gauche : brouillage ou micro-bouclier · Figez-vous en phase rouge · Échap : libérer la souris';

const PHASE_COLORS = Object.freeze({
  green: '#38ff7a',
  alert: '#ffb02e',
  red: '#ff2a2a',
});

function createFloorTexture() {
  const canvas = createCanvas(256, 256);
  const context = canvas.getContext('2d');
  context.fillStyle = '#1b2230';
  context.fillRect(0, 0, 256, 256);
  const random = createRandom(11);
  for (let i = 0; i < 60; i += 1) {
    context.fillStyle = `rgba(${30 + random() * 40},${36 + random() * 40},${48 + random() * 50},0.4)`;
    context.fillRect(random() * 256, random() * 256, 14 + random() * 50, 6 + random() * 20);
  }
  context.strokeStyle = 'rgba(0,0,0,0.65)';
  context.lineWidth = 3;
  context.strokeRect(1.5, 1.5, 253, 253);
  context.strokeStyle = 'rgba(255,176,42,0.35)';
  context.lineWidth = 6;
  for (let i = 0; i < 6; i += 1) {
    context.beginPath();
    context.moveTo(i * 50 - 20, 256);
    context.lineTo(i * 50 + 30, 206);
    context.stroke();
  }
  return canvas;
}

function createWallTexture() {
  const canvas = createCanvas(256, 256);
  const context = canvas.getContext('2d');
  const random = createRandom(29);
  context.fillStyle = '#222b3d';
  context.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 40; i += 1) {
    context.fillStyle = `rgba(${40 + random() * 40},${50 + random() * 40},${70 + random() * 50},0.45)`;
    context.fillRect(random() * 256, random() * 256, 20 + random() * 70, 8 + random() * 30);
  }
  context.strokeStyle = 'rgba(0,0,0,0.6)';
  context.lineWidth = 3;
  for (let i = 0; i <= 256; i += 64) {
    context.beginPath();
    context.moveTo(i, 0);
    context.lineTo(i, 256);
    context.moveTo(0, i);
    context.lineTo(256, i);
    context.stroke();
  }
  context.fillStyle = '#5c6d90';
  for (let x = 10; x < 256; x += 64) {
    for (let y = 10; y < 256; y += 64) context.fillRect(x, y, 5, 5);
  }
  return canvas;
}

function createCrateTexture() {
  const canvas = createCanvas(256, 256);
  const context = canvas.getContext('2d');
  context.fillStyle = '#4a4030';
  context.fillRect(0, 0, 256, 256);
  context.strokeStyle = '#2a2418';
  context.lineWidth = 10;
  context.strokeRect(5, 5, 246, 246);
  context.beginPath();
  context.moveTo(0, 0);
  context.lineTo(256, 256);
  context.moveTo(256, 0);
  context.lineTo(0, 256);
  context.stroke();
  context.fillStyle = 'rgba(255,176,42,0.55)';
  context.fillRect(20, 108, 216, 40);
  return canvas;
}

// La tourelle : socle, couronne de blindage, œil géant et canons jumelés.
function buildTurret(sentinel) {
  const group = new THREE.Group();
  group.position.set(sentinel.x, sentinel.y, sentinel.z + 1.2);

  const hullMaterial = new THREE.MeshStandardMaterial({
    color: '#2a3248',
    roughness: 0.4,
    metalness: 0.85,
  });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 5, 2.4, 32), hullMaterial);
  base.rotation.x = Math.PI / 2;
  group.add(base);
  const crown = new THREE.Mesh(new THREE.TorusGeometry(3.4, 0.45, 12, 48), hullMaterial);
  crown.position.z = 1.4;
  group.add(crown);

  const eyeMaterial = new THREE.MeshBasicMaterial({ color: PHASE_COLORS.green, toneMapped: false });
  const eye = new THREE.Mesh(new THREE.SphereGeometry(2.3, 32, 24), eyeMaterial);
  eye.position.z = 1.8;
  group.add(eye);
  const pupilMaterial = new THREE.MeshBasicMaterial({ color: '#020406' });
  const pupil = new THREE.Mesh(new THREE.CircleGeometry(0.85, 24), pupilMaterial);
  pupil.position.z = 4.12;
  group.add(pupil);
  const irisMaterial = new THREE.MeshBasicMaterial({
    color: PHASE_COLORS.green,
    transparent: true,
    opacity: 0.8,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const iris = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.45, 48), irisMaterial);
  iris.position.z = 4.14;
  group.add(iris);

  for (const side of [-1, 1]) {
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.4, 3.6, 14), hullMaterial);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(side * 3.9, -0.4, 2.8);
    group.add(barrel);
    const muzzle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.2, 0.2, 0.2, 12),
      new THREE.MeshBasicMaterial({ color: PHASE_COLORS.red, toneMapped: false }),
    );
    muzzle.rotation.x = Math.PI / 2;
    muzzle.position.set(side * 3.9, -0.4, 4.7);
    group.add(muzzle);
  }

  const light = new THREE.PointLight(PHASE_COLORS.green, 120, 60, 1.4);
  light.position.set(0, 0, 6);
  group.add(light);

  return { group, eyeMaterial, irisMaterial, iris, light };
}

function createScene(setup) {
  const { arena } = setup;
  const group = new THREE.Group();
  const length = arena.z1 - arena.z0;
  const middle = (arena.z0 + arena.z1) / 2;

  const floorTexture = toTexture(createFloorTexture(), {
    repeatX: (arena.halfX * 2) / 4,
    repeatY: length / 4,
  });
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(arena.halfX * 2, length),
    new THREE.MeshStandardMaterial({ map: floorTexture, roughness: 0.55, metalness: 0.6 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.z = middle;
  floor.receiveShadow = true;
  group.add(floor);

  const wallMaterial = new THREE.MeshStandardMaterial({
    map: toTexture(createWallTexture(), { repeatX: 4, repeatY: 2 }),
    roughness: 0.6,
    metalness: 0.7,
  });
  const wallThickness = 1;
  const walls = [
    { x0: -arena.halfX - wallThickness, x1: -arena.halfX, z0: arena.z0, z1: arena.z1 },
    { x0: arena.halfX, x1: arena.halfX + wallThickness, z0: arena.z0, z1: arena.z1 },
    { x0: -arena.halfX, x1: arena.halfX, z0: arena.z0 - wallThickness, z1: arena.z0 },
    { x0: -arena.halfX, x1: arena.halfX, z0: arena.z1, z1: arena.z1 + wallThickness },
  ];
  for (const wall of walls) group.add(boxMesh({ ...wall, y0: 0, y1: arena.height }, wallMaterial));
  const ceiling = new THREE.Mesh(
    new THREE.BoxGeometry(arena.halfX * 2 + 2, 0.5, length + 2),
    new THREE.MeshStandardMaterial({ color: '#10141f', roughness: 0.8, metalness: 0.4 }),
  );
  ceiling.position.set(0, arena.height + 0.25, middle);
  ceiling.castShadow = true;
  group.add(ceiling);

  // Décor d'obstacles : colonnes, caisses et console du terminal.
  const columnMaterial = new THREE.MeshStandardMaterial({
    color: '#394560',
    roughness: 0.45,
    metalness: 0.85,
  });
  const crateMaterial = new THREE.MeshStandardMaterial({
    map: toTexture(createCrateTexture(), { repeatX: 1, repeatY: 1 }),
    roughness: 0.8,
    metalness: 0.2,
  });
  const consoleMaterial = new THREE.MeshStandardMaterial({
    color: '#1b2438',
    roughness: 0.35,
    metalness: 0.8,
    emissive: '#0a3d22',
  });
  for (const box of arena.boxes) {
    const material =
      box.kind === 'column' ? columnMaterial : box.kind === 'console' ? consoleMaterial : crateMaterial;
    group.add(boxMesh(box, material));
  }

  // Terminal d'arrêt : écran vert et ligne d'arrivée lumineuse.
  const terminal = arena.boxes.find((box) => box.kind === 'console');
  const screenMaterial = new THREE.MeshBasicMaterial({ color: '#4dffa0', toneMapped: false });
  if (terminal) {
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 1.6), screenMaterial);
    screen.position.set((terminal.x0 + terminal.x1) / 2, 2.4, terminal.z1 + 0.02);
    screen.rotation.y = 0;
    group.add(screen);
    const terminalLight = new THREE.PointLight('#4dffa0', 40, 22, 1.6);
    terminalLight.position.set((terminal.x0 + terminal.x1) / 2, 2.4, terminal.z1 + 1.5);
    group.add(terminalLight);
  }
  const lineMaterial = new THREE.MeshBasicMaterial({
    color: '#4dffa0',
    transparent: true,
    opacity: 0.85,
    toneMapped: false,
  });
  const finishLine = new THREE.Mesh(new THREE.BoxGeometry(arena.halfX * 2, 0.05, 0.4), lineMaterial);
  finishLine.position.set(0, 0.03, arena.finishZ);
  group.add(finishLine);
  const startMaterial = new THREE.MeshBasicMaterial({
    color: '#36e6ff',
    transparent: true,
    opacity: 0.5,
    toneMapped: false,
  });
  const startLine = new THREE.Mesh(new THREE.BoxGeometry(arena.halfX * 2, 0.05, 0.3), startMaterial);
  startLine.position.set(0, 0.03, arena.startZ + 2);
  group.add(startLine);

  const turret = buildTurret(arena.sentinel);
  group.add(turret.group);

  // Lampes de plafond le long de la salle : elles prennent la couleur de la phase.
  const lampMaterial = new THREE.MeshBasicMaterial({ color: PHASE_COLORS.green, toneMapped: false });
  const lampGeometry = new THREE.BoxGeometry(5, 0.1, 0.6);
  for (let z = arena.z0 + 6; z < arena.z1; z += 10) {
    const lamp = new THREE.Mesh(lampGeometry, lampMaterial);
    lamp.position.set(0, arena.height - 0.1, z);
    group.add(lamp);
  }
  const hallLight = new THREE.PointLight(PHASE_COLORS.green, 80, 55, 1.5);
  hallLight.position.set(0, arena.height - 1, middle + 6);
  group.add(hallLight);
  const hallLightFar = new THREE.PointLight(PHASE_COLORS.green, 80, 55, 1.5);
  hallLightFar.position.set(0, arena.height - 1, middle - 22);
  group.add(hallLightFar);

  const dust = createDust({
    count: 240,
    halfX: arena.halfX,
    halfZ: length / 2,
    height: arena.height,
    color: '#bfd4ff',
    size: 0.1,
    seed: 83,
  });
  dust.points.position.z = middle;
  group.add(dust.points);

  const color = new THREE.Color(PHASE_COLORS.green);
  const wanted = new THREE.Color(PHASE_COLORS.green);

  return {
    group,

    viewpoints: {
      shadowExtent: length / 2 + 4,
      follow: [0, 14, 18],
      overview: {
        position: [0, 22, arena.z1 + 18],
        target: [0, 2, -4],
        sway: 3,
      },
    },

    update(delta, time, game) {
      const phase = game?.phase ?? 'green';
      wanted.set(PHASE_COLORS[phase] ?? PHASE_COLORS.green);
      color.lerp(wanted, 1 - Math.exp(-14 * delta));
      // L'alerte clignote vite, la phase rouge pulse lourdement.
      let intensity = 1;
      if (phase === 'alert') intensity = Math.sin(time * 28) > 0 ? 1.6 : 0.4;
      else if (phase === 'red') intensity = 1.2 + Math.sin(time * 6) * 0.3;
      turret.eyeMaterial.color.copy(color).multiplyScalar(intensity);
      turret.irisMaterial.color.copy(color);
      turret.iris.rotation.z += delta * (phase === 'red' ? 3 : 0.6);
      turret.light.color.copy(color);
      turret.light.intensity = 120 * intensity;
      lampMaterial.color.copy(color).multiplyScalar(0.8 * Math.min(intensity, 1.2));
      hallLight.color.copy(color);
      hallLightFar.color.copy(color);
      const hall = phase === 'red' ? 130 : phase === 'alert' ? 70 + 40 * Math.sin(time * 28) : 80;
      hallLight.intensity += (hall - hallLight.intensity) * (1 - Math.exp(-12 * delta));
      hallLightFar.intensity = hallLight.intensity;
      dust.update(delta, { x: 0.08, z: 0.04 });
    },

    isOverGround: (x, z) => Math.abs(x) <= arena.halfX && z >= arena.z0 && z <= arena.z1,

    dispose() {
      lampGeometry.dispose();
      lampMaterial.dispose();
      lineMaterial.dispose();
      startMaterial.dispose();
      screenMaterial.dispose();
    },
  };
}

export default Object.freeze({
  id: 'sentinel-eye',
  controlsHint: CONTROLS_HINT,
  hitbox: Object.freeze({ radius: 0.5, height: 1.9 }),
  createScene,
  createView: createSentinelView,
});
