// « Balayage Laser » : décor de l'anneau de confinement (champ d'énergie, dalles électrifiables,
// pilier central qui émet les faisceaux) et module client du mini-jeu. Le décor affiche l'état
// envoyé par le serveur (`game`) : angle du balayage, faisceaux, dalles. Il ne décide de rien.

import { boxMesh, createCanvas, createDust, createRandom, toTexture } from '../engine/fpsKit.js';
import * as THREE from '../engine/three.js';
import { createBalayageView } from './BalayageView.js';

const CONTROLS_HINT =
  'ZQSD / flèches : bouger · Espace : sauter (lasers bas) · E ou clic gauche : glissade (lasers hauts) · Échap : libérer la souris';
const RED = '#ff2a2a';
const CYAN = '#36e6ff';
const TILE_GAP = 0.045;
// Vitesse à laquelle l'angle affiché rejoint celui du serveur (par seconde).
const ANGLE_CORRECTION = 9;

const wrap = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));

function createFloorTexture() {
  const canvas = createCanvas(1024, 1024);
  const context = canvas.getContext('2d');
  const random = createRandom(13);
  context.fillStyle = '#10151f';
  context.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 4000; i += 1) {
    context.fillStyle = `rgba(255,255,255,${0.01 + random() * 0.03})`;
    context.fillRect(random() * 1024, random() * 1024, 1 + random() * 3, 1 + random() * 3);
  }
  context.strokeStyle = 'rgba(54,230,255,0.55)';
  context.lineWidth = 3;
  for (const radius of [60, 120, 250, 380, 500]) {
    context.beginPath();
    context.arc(512, 512, radius, 0, Math.PI * 2);
    context.stroke();
  }
  return canvas;
}

function createTileTexture() {
  const canvas = createCanvas(128, 128);
  const context = canvas.getContext('2d');
  context.fillStyle = '#242c42';
  context.fillRect(0, 0, 128, 128);
  context.strokeStyle = '#3c4868';
  context.lineWidth = 4;
  for (let i = 16; i < 128; i += 32) {
    context.beginPath();
    context.moveTo(i, 0);
    context.lineTo(i, 128);
    context.moveTo(0, i);
    context.lineTo(128, i);
    context.stroke();
  }
  return canvas;
}

// Motif hexagonal du champ d'énergie.
function createFieldTexture() {
  const canvas = createCanvas(256, 256);
  const context = canvas.getContext('2d');
  context.clearRect(0, 0, 256, 256);
  context.strokeStyle = 'rgba(255,255,255,0.9)';
  context.lineWidth = 2;
  const size = 22;
  const height = size * Math.sqrt(3);
  for (let row = -1; row < 256 / height + 1; row += 1) {
    for (let column = -1; column < 256 / (size * 1.5) + 1; column += 1) {
      const cx = column * size * 1.5;
      const cy = row * height + (column % 2 ? height / 2 : 0);
      context.beginPath();
      for (let i = 0; i < 6; i += 1) {
        const angle = (Math.PI / 3) * i;
        const px = cx + Math.cos(angle) * size * 0.94;
        const py = cy + Math.sin(angle) * size * 0.94;
        if (i === 0) context.moveTo(px, py);
        else context.lineTo(px, py);
      }
      context.closePath();
      context.stroke();
    }
  }
  return canvas;
}

function createPillarTexture() {
  const canvas = createCanvas(128, 256);
  const context = canvas.getContext('2d');
  context.fillStyle = '#1b2133';
  context.fillRect(0, 0, 128, 256);
  context.fillStyle = '#2d3652';
  for (let y = 0; y < 256; y += 64) context.fillRect(6, y + 6, 116, 52);
  context.fillStyle = RED;
  context.fillRect(0, 100, 128, 6);
  context.fillRect(0, 196, 128, 6);
  context.fillStyle = 'rgba(54,230,255,0.9)';
  context.fillRect(60, 0, 8, 256);
  return canvas;
}

// Centre du secteur d'une dalle : angle (atan2(z, x)) et rayon moyen.
export function tileGeometry(tiles, index) {
  const ring = Math.floor(index / tiles.sectors);
  const sector = index % tiles.sectors;
  const width = (tiles.outer - tiles.inner) / tiles.rings;
  const sectorAngle = (Math.PI * 2) / tiles.sectors;
  return {
    r0: tiles.inner + ring * width,
    r1: tiles.inner + (ring + 1) * width,
    a0: sector * sectorAngle,
    sectorAngle,
  };
}

function buildTiles(tiles, texture) {
  const group = new THREE.Group();
  const meshes = [];
  const count = tiles.rings * tiles.sectors;
  for (let index = 0; index < count; index += 1) {
    const { r0, r1, a0, sectorAngle } = tileGeometry(tiles, index);
    const geometry = new THREE.RingGeometry(
      r0 + 0.06,
      r1 - 0.06,
      10,
      1,
      a0 + TILE_GAP,
      sectorAngle - TILE_GAP * 2,
    );
    const material = new THREE.MeshStandardMaterial({
      map: texture,
      color: '#ffffff',
      emissive: '#000000',
      roughness: 0.5,
      metalness: 0.6,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.rotation.x = Math.PI / 2;
    mesh.position.y = 0.03;
    mesh.receiveShadow = true;
    group.add(mesh);
    meshes.push(mesh);
  }
  return { group, meshes };
}

function buildBeam(radius, spec) {
  const group = new THREE.Group();
  const thickness = spec.y1 - spec.y0;
  const width = 0.5;
  const core = new THREE.Mesh(
    new THREE.BoxGeometry(radius, thickness * 0.55, width * 0.45),
    new THREE.MeshBasicMaterial({ color: '#ffd0d0', toneMapped: false }),
  );
  const glow = new THREE.Mesh(
    new THREE.BoxGeometry(radius, thickness, width),
    new THREE.MeshBasicMaterial({
      color: RED,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }),
  );
  const aura = new THREE.Mesh(
    new THREE.BoxGeometry(radius, thickness * 1.8, width * 2.2),
    new THREE.MeshBasicMaterial({
      color: RED,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }),
  );
  const floorGlow = new THREE.Mesh(
    new THREE.PlaneGeometry(radius, 1.6),
    new THREE.MeshBasicMaterial({
      color: RED,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }),
  );
  floorGlow.rotation.x = -Math.PI / 2;
  const middle = (spec.y0 + spec.y1) / 2;
  core.position.y = middle;
  glow.position.y = middle;
  aura.position.y = middle;
  floorGlow.position.y = 0.06 - 0;
  group.add(aura, glow, core, floorGlow);
  group.visible = false;
  return group;
}

function createScene(setup) {
  const { arena } = setup;
  const group = new THREE.Group();

  group.add(new THREE.HemisphereLight('#7a8cc8', '#1b1020', 1.0));
  const pillarLight = new THREE.PointLight(RED, 70, 40, 1.6);
  pillarLight.position.set(0, arena.pillarHeight + 1.5, 0);
  group.add(pillarLight);

  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(arena.radius + 0.2, 72),
    new THREE.MeshStandardMaterial({
      map: toTexture(createFloorTexture()),
      roughness: 0.55,
      metalness: 0.7,
    }),
  );
  disc.rotation.x = -Math.PI / 2;
  disc.receiveShadow = true;
  group.add(disc);

  // Rebord de la plateforme, sous le champ d'énergie.
  const rim = new THREE.Mesh(
    new THREE.CylinderGeometry(arena.radius + 1.4, arena.radius + 0.6, 1.2, 72, 1, true),
    new THREE.MeshStandardMaterial({ color: '#242c42', roughness: 0.5, metalness: 0.8, side: THREE.DoubleSide }),
  );
  rim.position.y = -0.6;
  group.add(rim);
  const underside = new THREE.Mesh(
    new THREE.CylinderGeometry(arena.radius + 0.6, 6, 8, 48, 1, true),
    new THREE.MeshStandardMaterial({ color: '#141a28', roughness: 0.8, metalness: 0.6, side: THREE.DoubleSide }),
  );
  underside.position.y = -5.2;
  group.add(underside);

  const tiles = buildTiles(arena.tiles, toTexture(createTileTexture()));
  group.add(tiles.group);

  // Champ d'énergie : cylindre hexagonal translucide.
  const fieldTexture = toTexture(createFieldTexture(), { repeatX: 28, repeatY: 3 });
  const field = new THREE.Mesh(
    new THREE.CylinderGeometry(arena.radius + 0.3, arena.radius + 0.3, arena.height, 72, 1, true),
    new THREE.MeshBasicMaterial({
      map: fieldTexture,
      color: CYAN,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    }),
  );
  field.position.y = arena.height / 2;
  group.add(field);

  const pylonMaterial = new THREE.MeshStandardMaterial({ color: '#202840', roughness: 0.5, metalness: 0.8 });
  const capMaterial = new THREE.MeshBasicMaterial({ color: CYAN, toneMapped: false });
  for (let i = 0; i < 12; i += 1) {
    const angle = (i / 12) * Math.PI * 2;
    const x = Math.cos(angle) * (arena.radius + 0.9);
    const z = Math.sin(angle) * (arena.radius + 0.9);
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.7, arena.height, 0.7), pylonMaterial);
    pylon.position.set(x, arena.height / 2, z);
    pylon.castShadow = true;
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.4, 12, 8), capMaterial);
    cap.position.set(x, arena.height + 0.2, z);
    group.add(pylon, cap);
  }

  // Pilier central et tête émettrice.
  const half = arena.pillarHalf;
  const pillar = boxMesh(
    { x0: -half, x1: half, y0: 0, y1: arena.pillarHeight, z0: -half, z1: half },
    new THREE.MeshStandardMaterial({ map: toTexture(createPillarTexture()), roughness: 0.45, metalness: 0.75 }),
  );
  group.add(pillar);
  const head = new THREE.Group();
  head.position.y = arena.pillarHeight;
  const lens = new THREE.Mesh(
    new THREE.SphereGeometry(0.9, 24, 16),
    new THREE.MeshBasicMaterial({ color: RED, toneMapped: false }),
  );
  lens.position.y = 0.9;
  const crown = new THREE.Mesh(
    new THREE.TorusGeometry(1.5, 0.12, 8, 40),
    new THREE.MeshBasicMaterial({ color: '#ffb0b0', toneMapped: false }),
  );
  crown.rotation.x = Math.PI / 2;
  crown.position.y = 0.2;
  head.add(lens, crown);
  group.add(head);

  // Quatre faisceaux au plus ; ils s'allument selon `game.beams`.
  const beams = Array.from({ length: 4 }, () => ({
    low: buildBeam(arena.radius, arena.beam.low),
    high: buildBeam(arena.radius, arena.beam.high),
  }));
  for (const pair of beams) group.add(pair.low, pair.high);

  const dust = createDust({
    count: 160,
    halfX: arena.radius * 0.9,
    halfZ: arena.radius * 0.9,
    height: arena.height,
    color: '#ffb0b0',
    seed: 91,
  });
  group.add(dust.points);

  let shownAngle = 0;
  let appliedTiles = '';

  function paintTiles(code, time) {
    tiles.meshes.forEach((mesh, index) => {
      const state = code[index] ?? '.';
      const { material } = mesh;
      if (state === 'w') {
        const blink = 0.5 + 0.5 * Math.sin(time * 16);
        material.emissive.set('#ff7a1a').multiplyScalar(0.35 + blink * 0.65);
        material.color.set('#ffb070');
      } else if (state === 'x') {
        const flicker = 0.7 + 0.3 * Math.sin(time * 70 + index);
        material.emissive.set('#fff2a0').multiplyScalar(flicker * 1.2);
        material.color.set('#fff6c0');
      } else {
        material.emissive.set('#000000');
        material.color.set('#ffffff');
      }
    });
  }

  return {
    group,

    viewpoints: {
      shadowExtent: arena.radius + 4,
      follow: [0, 9, 13],
      overview: {
        position: [0, arena.radius * 1.3, arena.radius * 1.7],
        target: [0, 1, 0],
        sway: 2,
      },
    },

    update(delta, time, game) {
      fieldTexture.offset.x = (time * 0.02) % 1;
      fieldTexture.offset.y = (time * 0.05) % 1;
      head.rotation.y = -shownAngle;
      crown.rotation.z += delta * 2;
      dust.update(delta, { x: 0.05, z: 0.05 });

      if (!game) {
        for (const pair of beams) {
          pair.low.visible = false;
          pair.high.visible = false;
        }
        return;
      }
      // Le balayage avance seul à la vitesse annoncée et se recale sur l'angle du serveur.
      if (game.active) {
        shownAngle = wrap(shownAngle + game.dir * game.speed * delta);
        shownAngle = wrap(shownAngle + wrap(game.angle - shownAngle) * Math.min(1, ANGLE_CORRECTION * delta));
      } else {
        shownAngle = game.angle;
      }

      const alarmBlink = game.alarm ? 0.5 + 0.5 * Math.sin(time * 22) : 0;
      lens.material.color.set(game.alarm ? '#ffffff' : RED).lerp(new THREE.Color('#ffffff'), alarmBlink * 0.5);
      field.material.color.set(game.alarm ? RED : CYAN);
      field.material.opacity = 0.3 + alarmBlink * 0.25;
      pillarLight.intensity = game.active ? 60 + Math.sin(time * 9) * 12 : 20;

      beams.forEach((pair, index) => {
        const spec = game.active ? game.beams[index] : null;
        pair.low.visible = spec?.kind === 'low';
        pair.high.visible = spec?.kind === 'high';
        if (!spec) return;
        const active = spec.kind === 'low' ? pair.low : pair.high;
        const angle = shownAngle + spec.offset;
        active.position.set(Math.cos(angle) * arena.radius / 2, 0, Math.sin(angle) * arena.radius / 2);
        active.rotation.y = -angle;
        const pulse = 0.85 + 0.15 * Math.sin(time * 40 + index);
        active.scale.set(1, pulse, pulse);
      });

      if (game.tiles !== appliedTiles || game.tiles.includes('w') || game.tiles.includes('x')) {
        appliedTiles = game.tiles;
        paintTiles(game.tiles, time);
      }
    },

    isOverGround: (x, z) => Math.hypot(x, z) <= arena.radius,
  };
}

export default Object.freeze({
  id: 'laser-sweep',
  controlsHint: CONTROLS_HINT,
  hitbox: Object.freeze({ radius: 0.5, height: 1.9, crouchedHeight: 1.1 }),
  createScene,
  createView: createBalayageView,
});
