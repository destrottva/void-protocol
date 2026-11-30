// Décor spatial permanent : étoiles, nébuleuses, planète morte et débris.

import * as THREE from './three.js';

function randomDirection() {
  const u = Math.random() * 2 - 1;
  const angle = Math.random() * Math.PI * 2;
  const radius = Math.sqrt(1 - u * u);
  return new THREE.Vector3(radius * Math.cos(angle), u, radius * Math.sin(angle));
}

function createStars(count, size, minRadius, maxRadius) {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const palette = ['#ffffff', '#bcd4ff', '#ffe3c2', '#8ff3ff'].map((hex) => new THREE.Color(hex));

  for (let i = 0; i < count; i += 1) {
    const point = randomDirection().multiplyScalar(
      THREE.MathUtils.randFloat(minRadius, maxRadius),
    );
    point.toArray(positions, i * 3);
    const color = palette[Math.floor(Math.random() * palette.length)];
    const brightness = THREE.MathUtils.randFloat(0.35, 1);
    colors.set([color.r * brightness, color.g * brightness, color.b * brightness], i * 3);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const material = new THREE.PointsMaterial({
    size,
    vertexColors: true,
    sizeAttenuation: false,
    transparent: true,
    depthWrite: false,
  });
  return new THREE.Points(geometry, material);
}

function createGlowTexture(inner) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const context = canvas.getContext('2d');
  const gradient = context.createRadialGradient(128, 128, 0, 128, 128, 128);
  gradient.addColorStop(0, inner);
  gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 256, 256);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createNebula(color, position, scale) {
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: createGlowTexture(color),
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    }),
  );
  sprite.position.copy(position);
  sprite.scale.setScalar(scale);
  return sprite;
}

function createPlanet() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const context = canvas.getContext('2d');
  context.fillStyle = '#2a1a24';
  context.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 260; i += 1) {
    const tone = ['#4a2230', '#1a1220', '#6b3325', '#331d33'][i % 4];
    context.fillStyle = tone;
    context.globalAlpha = Math.random() * 0.55 + 0.15;
    context.beginPath();
    context.ellipse(
      Math.random() * 512,
      Math.random() * 256,
      Math.random() * 60 + 6,
      Math.random() * 12 + 2,
      0,
      0,
      Math.PI * 2,
    );
    context.fill();
  }
  // Failles incandescentes.
  context.globalAlpha = 0.8;
  context.strokeStyle = '#ff6a2a';
  for (let i = 0; i < 14; i += 1) {
    let x = Math.random() * 512;
    let y = Math.random() * 256;
    context.lineWidth = Math.random() * 1.4 + 0.4;
    context.beginPath();
    context.moveTo(x, y);
    for (let step = 0; step < 6; step += 1) {
      x += Math.random() * 30 - 15;
      y += Math.random() * 20 - 10;
      context.lineTo(x, y);
    }
    context.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  const planet = new THREE.Mesh(
    new THREE.SphereGeometry(40, 48, 32),
    new THREE.MeshStandardMaterial({ map: texture, roughness: 1 }),
  );
  planet.position.set(-85, -55, -110);
  return planet;
}

function createDebris(count) {
  const debris = [];
  const material = new THREE.MeshStandardMaterial({
    color: '#4b4a55',
    roughness: 0.85,
    metalness: 0.35,
    flatShading: true,
  });
  for (let i = 0; i < count; i += 1) {
    const geometry =
      i % 3 === 0
        ? new THREE.BoxGeometry(2.4, 0.25, 0.9)
        : new THREE.IcosahedronGeometry(THREE.MathUtils.randFloat(0.4, 1.6), 0);
    const mesh = new THREE.Mesh(geometry, material);
    const angle = Math.random() * Math.PI * 2;
    const distance = THREE.MathUtils.randFloat(24, 62);
    mesh.position.set(
      Math.cos(angle) * distance,
      THREE.MathUtils.randFloat(-34, -6),
      Math.sin(angle) * distance,
    );
    mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    mesh.userData.spin = new THREE.Vector3(
      THREE.MathUtils.randFloatSpread(0.35),
      THREE.MathUtils.randFloatSpread(0.35),
      THREE.MathUtils.randFloatSpread(0.35),
    );
    debris.push(mesh);
  }
  return debris;
}

export function createBackground(scene) {
  const stars = new THREE.Group();
  stars.add(createStars(2600, 1.4, 180, 320), createStars(320, 2.8, 180, 320));
  const debris = createDebris(34);

  scene.add(
    stars,
    createNebula('rgba(90, 40, 170, 0.5)', new THREE.Vector3(90, -30, -170), 210),
    createNebula('rgba(0, 130, 170, 0.35)', new THREE.Vector3(-140, 20, -90), 170),
    createNebula('rgba(170, 60, 30, 0.35)', new THREE.Vector3(30, -150, -60), 190),
    createPlanet(),
    ...debris,
  );

  return {
    update(delta) {
      stars.rotation.y += delta * 0.004;
      for (const mesh of debris) {
        mesh.rotation.x += mesh.userData.spin.x * delta;
        mesh.rotation.y += mesh.userData.spin.y * delta;
        mesh.rotation.z += mesh.userData.spin.z * delta;
      }
    },
  };
}
