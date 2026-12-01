// Éclairage atmosphérique de « Traversée sous Haute Surveillance » : lumières des zones,
// projecteurs volumétriques, balises du sas et poussière en suspension. Les faisceaux sont
// translucides : ils ne cachent aucune cible et n'arrêtent aucun tir.

import { createDotTexture } from '../engine/effects.js';
import * as THREE from '../engine/three.js';

const EXIT_COLOR = '#3dffb0';
// Une teinte et une amplitude de balayage (radians) par zone, du départ au sas.
const ZONE_STYLES = Object.freeze([
  Object.freeze({ light: '#8fc8ff', beam: '#5fd8ff', sweep: 0.07, speed: 0.35 }),
  Object.freeze({ light: '#b58cff', beam: '#a77bff', sweep: 0.12, speed: 0.45 }),
  Object.freeze({ light: '#ff9a8a', beam: '#ff6a5c', sweep: 0.3, speed: 0.65 }),
]);
// Emplacements des projecteurs dans une zone : part de sa profondeur et abscisse.
const PROJECTORS = Object.freeze([
  Object.freeze({ depth: 0.22, x: -6.5 }),
  Object.freeze({ depth: 0.55, x: 7 }),
  Object.freeze({ depth: 0.85, x: -3 }),
]);
const DUST_COUNT = 700;
// La poussière reste au-dessus des têtes pour ne pas gêner la vue subjective.
const DUST_FLOOR = 2.8;

const BEAM_VERTEX = `
  varying vec3 vNormal;
  varying vec3 vView;
  varying float vHeight;
  void main() {
    vHeight = uv.y;
    vNormal = normalize(normalMatrix * normal);
    vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
    vView = -viewPosition.xyz;
    gl_Position = projectionMatrix * viewPosition;
  }
`;

// Le faisceau s'estompe sur ses bords et en s'éloignant de sa source.
const BEAM_FRAGMENT = `
  uniform vec3 color;
  uniform float strength;
  varying vec3 vNormal;
  varying vec3 vView;
  varying float vHeight;
  void main() {
    float facing = abs(dot(normalize(vNormal), normalize(vView)));
    float fade = 0.12 + 0.88 * vHeight * vHeight;
    gl_FragColor = vec4(color, strength * facing * facing * fade);
    #include <colorspace_fragment>
  }
`;

// Cône de lumière dont la source est à l'origine, dirigé vers le bas.
function createBeam(color, length, radius, strength) {
  const geometry = new THREE.CylinderGeometry(0.22, radius, length, 28, 1, true);
  geometry.translate(0, -length / 2, 0);
  const material = new THREE.ShaderMaterial({
    uniforms: {
      color: { value: new THREE.Color(color) },
      strength: { value: strength },
    },
    vertexShader: BEAM_VERTEX,
    fragmentShader: BEAM_FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  return new THREE.Mesh(geometry, material);
}

export function createHangarLights(map) {
  const { halfWidth, halfLength, height, booth, exit, zones } = map;
  const group = new THREE.Group();
  const dot = createDotTexture();
  const projectors = [];
  const beacons = [];

  function add(object, x, y, z) {
    object.position.set(x, y, z);
    group.add(object);
    return object;
  }

  const glow = (color, options) =>
    new THREE.MeshBasicMaterial({ color, toneMapped: false, ...options });
  const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };

  const halo = (color, size, x, y, z) => {
    const material = new THREE.SpriteMaterial({ map: dot, color, toneMapped: false, ...additive });
    const sprite = add(new THREE.Sprite(material), x, y, z);
    sprite.scale.setScalar(size);
    return sprite;
  };

  // Une lumière et trois projecteurs par zone.
  const housing = new THREE.MeshStandardMaterial({
    color: '#222a3d',
    roughness: 0.4,
    metalness: 0.8,
  });
  const lampHeight = height - 0.5;
  zones.forEach((zone, zoneIndex) => {
    const style = ZONE_STYLES[zoneIndex % ZONE_STYLES.length];
    const depth = zone.z1 - zone.z0;
    add(new THREE.PointLight(style.light, 230, 46), 0, height - 2.5, zone.z0 + depth / 2);

    PROJECTORS.forEach((spot, index) => {
      const z = zone.z0 + depth * spot.depth;
      add(new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.55, 0.55, 16), housing), spot.x, height - 0.28, z);
      const lens = add(
        new THREE.Mesh(new THREE.CircleGeometry(0.3, 20), glow(style.beam)),
        spot.x,
        height - 0.565,
        z,
      );
      lens.rotation.x = Math.PI / 2;
      halo(style.beam, 1.8, spot.x, height - 0.75, z);

      const beam = add(createBeam(style.beam, lampHeight * 1.06, 3.1, 0.17), spot.x, lampHeight, z);
      // Tache de lumière au sol, qui suit le faisceau.
      const pool = add(
        new THREE.Mesh(
          new THREE.PlaneGeometry(8, 8),
          glow(style.beam, { map: dot, opacity: 0.2, ...additive }),
        ),
        spot.x,
        0.04,
        z,
      );
      pool.rotation.x = -Math.PI / 2;
      projectors.push({ beam, pool, x: spot.x, z, style, phase: zoneIndex * 2.1 + index * 1.7 });
    });
  });

  // Sas : lumière verte, balises murales à faisceau, feux de contreforts et rampe défilante.
  const exitMiddle = (exit.minZ + exit.maxZ) / 2;
  const exitLight = new THREE.PointLight(EXIT_COLOR, 40, 18);
  add(exitLight, 0, 3.2, exitMiddle + 0.6);
  add(new THREE.PointLight('#ff6a7c', 14, 12), 0, booth.ceiling - 0.8, (booth.back - halfLength) / 2);

  const beaconZ = -halfLength + 0.35;
  for (const side of [-1, 1]) {
    const x = side * (exit.maxX + 1.7);
    const y = 5.4;
    add(new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.3, 0.5), housing), x, y + 0.34, beaconZ - 0.1);
    const lamp = add(
      new THREE.Mesh(new THREE.SphereGeometry(0.26, 16, 12), glow(EXIT_COLOR)),
      x,
      y,
      beaconZ,
    );
    const flare = halo(EXIT_COLOR, 2.4, x, y, beaconZ + 0.2);
    const beam = add(createBeam(EXIT_COLOR, 6.4, 1.5, 0.16), x, y, beaconZ + 0.2);
    beacons.push({ lamp, flare, beam, side });
  }

  const corners = [-1, 1].map((side, index) => {
    const x = side * (exit.maxX + 0.7);
    const z = -halfLength + 3.7;
    const lamp = add(
      new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 8), glow(EXIT_COLOR)),
      x,
      exit.maxY + 0.15,
      z,
    );
    return { lamp, flare: halo(EXIT_COLOR, 1.3, x, exit.maxY + 0.2, z), phase: index * Math.PI };
  });

  // Les feux s'allument des bords vers le centre.
  const chase = [-2.4, -1.2, 0, 1.2, 2.4].map((x) =>
    add(
      new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.16, 0.08), glow(EXIT_COLOR, { transparent: true })),
      x,
      exit.maxY + 0.55,
      -halfLength + 0.08,
    ),
  );

  const positions = new Float32Array(DUST_COUNT * 3);
  for (let i = 0; i < DUST_COUNT; i += 1) {
    positions.set(
      [
        THREE.MathUtils.randFloatSpread(halfWidth * 2 - 1),
        THREE.MathUtils.randFloat(DUST_FLOOR, height - 1),
        THREE.MathUtils.randFloatSpread(halfLength * 2 - 2),
      ],
      i * 3,
    );
  }
  const dustGeometry = new THREE.BufferGeometry();
  dustGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const dust = new THREE.Points(
    dustGeometry,
    new THREE.PointsMaterial({
      color: '#bcd4ff',
      size: 0.11,
      map: dot,
      opacity: 0.4,
      ...additive,
    }),
  );
  group.add(dust);

  return {
    group,
    update(time) {
      for (const { beam, pool, x, z, style, phase } of projectors) {
        const roll = Math.sin(time * style.speed + phase) * style.sweep;
        const pitch = Math.cos(time * style.speed * 0.7 + phase) * style.sweep;
        beam.rotation.set(pitch, 0, roll);
        pool.position.x = x + (lampHeight * Math.tan(roll)) / Math.cos(pitch);
        pool.position.z = z - lampHeight * Math.tan(pitch);
      }
      const pulse = Math.sin(time * 4);
      exitLight.intensity = 40 + pulse * 12;
      for (const { lamp, flare, beam, side } of beacons) {
        const blink = 0.5 + 0.5 * Math.sin(time * 5 + side * 1.2);
        lamp.scale.setScalar(0.85 + blink * 0.25);
        flare.material.opacity = 0.35 + blink * 0.65;
        // Balayage devant le sas.
        beam.rotation.set(-0.18, 0, -side * (0.3 + Math.sin(time * 1.4) * 0.28));
      }
      for (const { lamp, flare, phase } of corners) {
        const blink = Math.max(0, Math.sin(time * 6 + phase));
        lamp.scale.setScalar(0.8 + blink * 0.4);
        flare.material.opacity = 0.2 + blink * 0.8;
      }
      chase.forEach((lamp, index) => {
        const step = Math.abs(index - 2);
        lamp.material.opacity = 0.25 + Math.max(0, Math.sin(time * 6 + step * 1.5)) * 0.75;
      });
      dust.position.set(Math.sin(time * 0.13) * 0.4, Math.sin(time * 0.21) * 0.35, 0);
    },
  };
}
