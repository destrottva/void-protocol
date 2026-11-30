// Scène temporaire : plateforme métallique carrée suspendue dans le vide.
// Les dimensions viennent du serveur (setup.halfSize).

import * as THREE from '../engine/three.js';

const TEXTURE_SIZE = 1024;

function createDeckTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = TEXTURE_SIZE;
  canvas.height = TEXTURE_SIZE;
  const context = canvas.getContext('2d');

  const plates = 8;
  const size = TEXTURE_SIZE / plates;
  for (let row = 0; row < plates; row += 1) {
    for (let column = 0; column < plates; column += 1) {
      const shade = 62 + Math.floor(Math.random() * 22);
      context.fillStyle = `rgb(${shade}, ${shade + 8}, ${shade + 22})`;
      context.fillRect(column * size, row * size, size, size);
      context.strokeStyle = '#151a26';
      context.lineWidth = 5;
      context.strokeRect(column * size, row * size, size, size);
      context.fillStyle = '#a9b4c8';
      for (const dx of [14, size - 14]) {
        for (const dy of [14, size - 14]) {
          context.beginPath();
          context.arc(column * size + dx, row * size + dy, 4, 0, Math.PI * 2);
          context.fill();
        }
      }
    }
  }

  // Rayures d'usure.
  context.strokeStyle = 'rgba(210, 220, 240, 0.16)';
  context.lineWidth = 1.5;
  for (let i = 0; i < 220; i += 1) {
    const x = Math.random() * TEXTURE_SIZE;
    const y = Math.random() * TEXTURE_SIZE;
    context.beginPath();
    context.moveTo(x, y);
    context.lineTo(x + Math.random() * 70 - 35, y + Math.random() * 30 - 15);
    context.stroke();
  }

  // Bande de danger sur le pourtour.
  const band = 44;
  context.save();
  context.beginPath();
  context.rect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
  context.rect(band, band, TEXTURE_SIZE - band * 2, TEXTURE_SIZE - band * 2);
  context.clip('evenodd');
  context.fillStyle = '#17141a';
  context.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
  context.fillStyle = '#e0a21b';
  for (let x = -TEXTURE_SIZE; x < TEXTURE_SIZE * 2; x += 72) {
    context.beginPath();
    context.moveTo(x, 0);
    context.lineTo(x + 36, 0);
    context.lineTo(x + 36 - TEXTURE_SIZE, TEXTURE_SIZE);
    context.lineTo(x - TEXTURE_SIZE, TEXTURE_SIZE);
    context.fill();
  }
  context.restore();

  context.strokeStyle = 'rgba(0, 240, 255, 0.5)';
  context.lineWidth = 8;
  for (const radius of [90, 150]) {
    context.beginPath();
    context.arc(TEXTURE_SIZE / 2, TEXTURE_SIZE / 2, radius, 0, Math.PI * 2);
    context.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function createScene({ halfSize }) {
  const group = new THREE.Group();
  const width = halfSize * 2;

  const hull = new THREE.MeshStandardMaterial({ color: '#2a3040', roughness: 0.6, metalness: 0.75 });
  const deck = new THREE.MeshStandardMaterial({
    map: createDeckTexture(),
    roughness: 0.55,
    metalness: 0.45,
  });
  // Ordre des faces d'un cube : +x, -x, +y (dessus), -y, +z, -z.
  const platform = new THREE.Mesh(new THREE.BoxGeometry(width, 1, width), [
    hull,
    hull,
    deck,
    hull,
    hull,
    hull,
  ]);
  platform.position.y = -0.5;
  platform.receiveShadow = true;
  group.add(platform);

  const neon = new THREE.MeshBasicMaterial({ color: '#00f0ff', toneMapped: false });
  for (const side of [-1, 1]) {
    const alongX = new THREE.Mesh(new THREE.BoxGeometry(width + 0.2, 0.12, 0.12), neon);
    alongX.position.set(0, -0.35, side * (halfSize + 0.05));
    const alongZ = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, width + 0.2), neon);
    alongZ.position.set(side * (halfSize + 0.05), -0.35, 0);
    group.add(alongX, alongZ);
  }

  const keel = new THREE.Mesh(
    new THREE.CylinderGeometry(halfSize * 1.1, halfSize * 0.35, 4, 4),
    hull,
  );
  keel.rotation.y = Math.PI / 4;
  keel.position.y = -3.01;
  group.add(keel);

  const flames = [];
  const flameMaterial = new THREE.MeshBasicMaterial({
    color: '#ff7a1f',
    transparent: true,
    opacity: 0.75,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      const offsetX = x * halfSize * 0.72;
      const offsetZ = z * halfSize * 0.72;
      const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 1, 1.6, 16), hull);
      nozzle.position.set(offsetX, -1.8, offsetZ);
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.7, 2.6, 16, 1, true), flameMaterial);
      flame.rotation.x = Math.PI;
      flame.position.set(offsetX, -3.9, offsetZ);
      flames.push(flame);
      group.add(nozzle, flame);
    }
  }

  return {
    group,
    update(delta, time) {
      flames.forEach((flame, index) => {
        flame.scale.y = 0.85 + Math.sin(time * 17 + index * 1.7) * 0.15;
      });
      neon.color.setHSL(0.51, 1, 0.45 + Math.sin(time * 2.4) * 0.12);
    },
    isOverGround: (x, z) => Math.abs(x) <= halfSize && Math.abs(z) <= halfSize,
  };
}

export default Object.freeze({
  id: 'test-arena',
  controlsHint: 'ZQSD / flèches : bouger · Espace : sauter · E / clic : pousser',
  createScene,
});
