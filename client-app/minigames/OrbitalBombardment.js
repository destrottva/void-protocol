// Mini-jeu « Bombardement Orbital » : le décor. Une plateforme par joueur, en cercle au-dessus
// du vide, aux néons de la couleur de son occupant, ses deux murets d'énergie, et l'épave d'un
// réacteur loin en contrebas. Les formes affichées sont celles envoyées par le serveur.

import { createDotTexture } from '../engine/effects.js';
import * as THREE from '../engine/three.js';
import { createOrbitalView } from './OrbitalView.js';

const SLAB_THICKNESS = 0.6;
const NEUTRAL_COLOR = '#7f8cad';
const CRACKED_COLOR = '#ffb25c';
const TEXTURE_WIDTH = 512;
const TEXTURE_HEIGHT = 384;

function createCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function toTexture(canvas) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

// Tirages reproductibles : le décor est identique chez tous les joueurs.
function createRandom(seed) {
  let state = seed;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

// Dessus d'une plateforme : plaque de métal brossé et marquages lumineux à la couleur de son
// occupant. Le haut du dessin est le bord qui fait face au centre de l'arène.
function createPlateTextures(color, seed) {
  const random = createRandom(seed);
  const metal = createCanvas(TEXTURE_WIDTH, TEXTURE_HEIGHT);
  const glow = createCanvas(TEXTURE_WIDTH, TEXTURE_HEIGHT);
  const base = metal.getContext('2d');
  const light = glow.getContext('2d');

  const gradient = base.createLinearGradient(0, 0, TEXTURE_WIDTH, TEXTURE_HEIGHT);
  gradient.addColorStop(0, '#39425a');
  gradient.addColorStop(0.5, '#232a3d');
  gradient.addColorStop(1, '#2f374d');
  base.fillStyle = gradient;
  base.fillRect(0, 0, TEXTURE_WIDTH, TEXTURE_HEIGHT);
  light.fillStyle = '#000000';
  light.fillRect(0, 0, TEXTURE_WIDTH, TEXTURE_HEIGHT);

  // Métal brossé et traces d'impacts.
  base.lineWidth = 1;
  for (let i = 0; i < 520; i += 1) {
    const x = random() * TEXTURE_WIDTH;
    const y = random() * TEXTURE_HEIGHT;
    base.strokeStyle =
      random() < 0.5 ? 'rgba(190, 208, 255, 0.07)' : 'rgba(0, 0, 0, 0.12)';
    base.beginPath();
    base.moveTo(x, y);
    base.lineTo(x + 14 + random() * 60, y + (random() - 0.5) * 2);
    base.stroke();
  }
  for (let i = 0; i < 9; i += 1) {
    const x = random() * TEXTURE_WIDTH;
    const y = random() * TEXTURE_HEIGHT;
    const radius = 12 + random() * 34;
    const scorch = base.createRadialGradient(x, y, 0, x, y, radius);
    scorch.addColorStop(0, 'rgba(0, 0, 0, 0.4)');
    scorch.addColorStop(1, 'rgba(0, 0, 0, 0)');
    base.fillStyle = scorch;
    base.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }

  // Joints des panneaux et rivets.
  base.strokeStyle = 'rgba(0, 0, 0, 0.5)';
  base.lineWidth = 4;
  for (let column = 1; column < 4; column += 1) {
    const x = (column * TEXTURE_WIDTH) / 4;
    base.beginPath();
    base.moveTo(x, 0);
    base.lineTo(x, TEXTURE_HEIGHT);
    base.stroke();
  }
  for (let row = 1; row < 3; row += 1) {
    const y = (row * TEXTURE_HEIGHT) / 3;
    base.beginPath();
    base.moveTo(0, y);
    base.lineTo(TEXTURE_WIDTH, y);
    base.stroke();
  }
  base.fillStyle = 'rgba(170, 188, 230, 0.4)';
  for (let column = 0; column < 4; column += 1) {
    for (let row = 0; row < 3; row += 1) {
      const left = (column * TEXTURE_WIDTH) / 4;
      const top = (row * TEXTURE_HEIGHT) / 3;
      for (const [dx, dy] of [[14, 14], [114, 14], [14, 114], [114, 114]]) {
        base.beginPath();
        base.arc(left + dx, top + dy, 3, 0, Math.PI * 2);
        base.fill();
      }
    }
  }

  // Marquages lumineux : bordure, anneau central et chevrons vers le centre de l'arène.
  const mark = (draw) => {
    for (const context of [base, light]) {
      context.save();
      context.strokeStyle = color;
      context.shadowColor = color;
      context.shadowBlur = 14;
      context.lineJoin = 'round';
      context.beginPath();
      draw(context);
      context.stroke();
      context.restore();
    }
  };
  mark((context) => {
    context.lineWidth = 10;
    context.rect(14, 14, TEXTURE_WIDTH - 28, TEXTURE_HEIGHT - 28);
  });
  mark((context) => {
    context.lineWidth = 6;
    context.arc(TEXTURE_WIDTH / 2, TEXTURE_HEIGHT * 0.58, 70, 0, Math.PI * 2);
  });
  mark((context) => {
    context.lineWidth = 3;
    context.arc(TEXTURE_WIDTH / 2, TEXTURE_HEIGHT * 0.58, 46, 0, Math.PI * 2);
  });
  for (const y of [54, 84]) {
    mark((context) => {
      context.lineWidth = 7;
      context.moveTo(TEXTURE_WIDTH / 2 - 46, y + 22);
      context.lineTo(TEXTURE_WIDTH / 2, y);
      context.lineTo(TEXTURE_WIDTH / 2 + 46, y + 22);
    });
  }

  return { map: toTexture(metal), emissiveMap: toTexture(glow) };
}

// Trame d'un muret d'énergie, en niveaux de blanc : la couleur vient du matériau. cracked
// ajoute les fissures d'un muret touché.
function createShieldTexture(cracked) {
  const canvas = createCanvas(256, 160);
  const context = canvas.getContext('2d');
  context.fillStyle = 'rgba(255, 255, 255, 0.34)';
  context.fillRect(0, 0, 256, 160);

  // Alvéoles hexagonales.
  context.strokeStyle = 'rgba(255, 255, 255, 0.8)';
  context.lineWidth = 2.5;
  const side = 20;
  const step = Math.sqrt(3) * side;
  for (let row = 0; row * side * 1.5 < 190; row += 1) {
    for (let column = 0; column * step < 280; column += 1) {
      const x = column * step + (row % 2) * (step / 2);
      const y = row * side * 1.5;
      context.beginPath();
      for (let corner = 0; corner < 6; corner += 1) {
        const angle = (Math.PI / 3) * corner + Math.PI / 6;
        context.lineTo(x + Math.cos(angle) * side, y + Math.sin(angle) * side);
      }
      context.closePath();
      context.stroke();
    }
  }
  context.strokeStyle = '#ffffff';
  context.lineWidth = 8;
  context.strokeRect(4, 4, 248, 152);

  if (cracked) {
    const random = createRandom(911);
    // Les fissures percent le champ puis sont soulignées d'un trait vif.
    const cracks = Array.from({ length: 7 }, () => {
      const points = [[128 + (random() - 0.5) * 40, 80 + (random() - 0.5) * 30]];
      let angle = random() * Math.PI * 2;
      for (let i = 0; i < 6; i += 1) {
        angle += (random() - 0.5) * 1.3;
        const [x, y] = points.at(-1);
        const length = 14 + random() * 20;
        points.push([x + Math.cos(angle) * length, y + Math.sin(angle) * length]);
      }
      return points;
    });
    for (const [operation, width] of [['destination-out', 11], ['source-over', 3]]) {
      context.globalCompositeOperation = operation;
      context.lineWidth = width;
      context.strokeStyle = '#ffffff';
      for (const points of cracks) {
        context.beginPath();
        for (const [x, y] of points) context.lineTo(x, y);
        context.stroke();
      }
    }
    context.globalCompositeOperation = 'source-over';
  }
  const texture = toTexture(canvas);
  // La trame défile verticalement.
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

// Passage du repère du monde au repère d'une plateforme (x vers la droite d'un joueur tourné
// vers le centre, z vers l'extérieur).
function toLocal(platform, x, z) {
  const cos = Math.cos(platform.data.angle);
  const sin = Math.sin(platform.data.angle);
  const dx = x - platform.pos.x;
  const dz = z - platform.pos.z;
  return { x: dx * cos - dz * sin, z: dz * cos + dx * sin };
}

function createPlatform(platform, color, seed, setup, dot) {
  const group = new THREE.Group();
  group.position.set(platform.x, 0, platform.z);
  group.rotation.y = platform.angle;
  const body = new THREE.Group();
  group.add(body);

  const width = setup.halfWidth * 2;
  const depth = setup.halfDepth * 2;
  const textures = createPlateTextures(color, seed);
  const top = new THREE.MeshStandardMaterial({
    map: textures.map,
    emissiveMap: textures.emissiveMap,
    emissive: '#ffffff',
    emissiveIntensity: 1.1,
    roughness: 0.46,
    metalness: 0.55,
  });
  const hull = new THREE.MeshStandardMaterial({ color: '#1c2233', roughness: 0.5, metalness: 0.75 });
  // Ordre des faces d'une boîte : +x, -x, +y, -y, +z, -z.
  const slab = new THREE.Mesh(
    new THREE.BoxGeometry(width, SLAB_THICKNESS, depth),
    [hull, hull, top, hull, hull, hull],
  );
  slab.position.y = -SLAB_THICKNESS / 2;
  slab.receiveShadow = true;
  body.add(slab);

  const neon = new THREE.MeshBasicMaterial({ color, toneMapped: false });
  for (const [sizeX, sizeZ, x, z] of [
    [width + 0.1, 0.1, 0, -setup.halfDepth],
    [width + 0.1, 0.1, 0, setup.halfDepth],
    [0.1, depth + 0.1, -setup.halfWidth, 0],
    [0.1, depth + 0.1, setup.halfWidth, 0],
  ]) {
    for (const y of [-0.03, -SLAB_THICKNESS]) {
      const edge = new THREE.Mesh(new THREE.BoxGeometry(sizeX, 0.08, sizeZ), neon);
      edge.position.set(x, y, z);
      body.add(edge);
    }
  }

  // Sustentation : un réacteur sous la plateforme et sa lueur.
  const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 0.55, 1, 24, 1, true), hull);
  nozzle.position.y = -SLAB_THICKNESS - 0.5;
  body.add(nozzle);
  const flame = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: dot.clone(),
      color,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }),
  );
  flame.position.y = -SLAB_THICKNESS - 1.5;
  flame.scale.set(3.4, 4.2, 1);
  body.add(flame);

  const glow = new THREE.PointLight(color, 22, 11, 1.6);
  glow.position.set(0, -SLAB_THICKNESS - 1.2, 0);
  group.add(glow);

  const edgeColor = new THREE.Color(color);
  return { data: platform, pos: { x: platform.x, z: platform.z }, group, body, top, neon, flame, glow, edgeColor, fallen: false };
}

// Muret d'énergie : champ translucide et socle émetteur.
function createCover(cover, color, textures) {
  const width = cover.x1 - cover.x0;
  const height = cover.y1 - cover.y0;
  const depth = cover.z1 - cover.z0;
  const group = new THREE.Group();
  group.position.set((cover.x0 + cover.x1) / 2, cover.y0, (cover.z0 + cover.z1) / 2);

  const material = new THREE.MeshBasicMaterial({
    color,
    map: textures.intact.clone(),
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    toneMapped: false,
  });
  const field = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
  field.position.y = height / 2;
  group.add(field);

  const metal = new THREE.MeshStandardMaterial({ color: '#2a3248', roughness: 0.4, metalness: 0.8 });
  const base = new THREE.Mesh(new THREE.BoxGeometry(width + 0.14, 0.14, depth + 0.14), metal);
  base.position.y = 0.07;
  base.castShadow = true;
  group.add(base);
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, height, depth + 0.06), metal);
    post.position.set(side * (width / 2), height / 2, 0);
    post.castShadow = true;
    group.add(post);
  }

  return { group, material, color: new THREE.Color(color), health: 2 };
}

// Épave du réacteur au centre de l'arène, sous le niveau où les orbes sont perdues.
function createWreck(dot) {
  const group = new THREE.Group();
  group.position.y = -18;
  const hull = new THREE.MeshStandardMaterial({
    color: '#202638',
    roughness: 0.65,
    metalness: 0.6,
    flatShading: true,
  });
  const ember = new THREE.MeshStandardMaterial({
    color: '#2a1030',
    emissive: '#b23cff',
    emissiveIntensity: 1.6,
    roughness: 0.4,
    toneMapped: false,
  });

  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(2.4, 1), ember);
  group.add(core);
  const shell = new THREE.Mesh(
    new THREE.SphereGeometry(3.6, 20, 12, 0, Math.PI * 1.45, 0.35, 2.1),
    hull.clone(),
  );
  shell.material.side = THREE.DoubleSide;
  group.add(shell);

  const rings = [
    { radius: 6, tube: 0.45, arc: Math.PI * 1.7, tilt: 0.25, speed: 0.12 },
    { radius: 8.4, tube: 0.3, arc: Math.PI * 1.35, tilt: -0.4, speed: -0.08 },
    { radius: 11, tube: 0.55, arc: Math.PI * 1.1, tilt: 0.12, speed: 0.05 },
  ].map(({ radius, tube, arc, tilt, speed }) => {
    const holder = new THREE.Group();
    holder.rotation.x = Math.PI / 2 + tilt;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 8, 64, arc), hull);
    holder.add(ring);
    const seam = new THREE.Mesh(
      new THREE.TorusGeometry(radius - tube, 0.07, 6, 64, arc * 0.8),
      ember,
    );
    holder.add(seam);
    group.add(holder);
    return { holder, speed };
  });

  for (let i = 0; i < 6; i += 1) {
    const angle = (i / 6) * Math.PI * 2;
    const length = 4 + (i % 3) * 1.8;
    const strut = new THREE.Mesh(new THREE.BoxGeometry(length, 0.35, 0.35), hull);
    strut.position.set(Math.cos(angle) * (length / 2 + 2), (i % 2) - 0.5, Math.sin(angle) * (length / 2 + 2));
    strut.rotation.set(0, -angle, ((i % 3) - 1) * 0.18);
    group.add(strut);
  }

  const halo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: dot.clone(),
      color: '#8a3cff',
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }),
  );
  halo.scale.set(18, 18, 1);
  group.add(halo);

  return {
    group,
    update(delta, time) {
      core.rotation.y += delta * 0.3;
      core.rotation.x += delta * 0.11;
      for (const { holder, speed } of rings) holder.rotation.z += delta * speed;
      ember.emissiveIntensity = 1.3 + Math.sin(time * 3.1) * 0.3 + Math.sin(time * 11.3) * 0.15;
    },
  };
}

// Débris en suspension, tous sous le niveau des plateformes : ils ne cachent aucune cible.
function createDebris(radius) {
  const random = createRandom(4219);
  const material = new THREE.MeshStandardMaterial({
    color: '#3a4054',
    roughness: 0.8,
    metalness: 0.45,
    flatShading: true,
  });
  const group = new THREE.Group();
  const pieces = Array.from({ length: 46 }, () => {
    const size = 0.25 + random() * 0.9;
    const geometry =
      random() < 0.5
        ? new THREE.DodecahedronGeometry(size, 0)
        : new THREE.BoxGeometry(size * 2.2, size * 0.35, size);
    const piece = new THREE.Mesh(geometry, material);
    const angle = random() * Math.PI * 2;
    const distance = 4 + random() * (radius + 16);
    piece.position.set(Math.cos(angle) * distance, -8 - random() * 16, Math.sin(angle) * distance);
    piece.rotation.set(random() * 6, random() * 6, random() * 6);
    group.add(piece);
    return {
      piece,
      y: piece.position.y,
      phase: random() * 6,
      spin: (random() - 0.5) * 0.5,
    };
  });

  return {
    group,
    update(delta, time) {
      group.rotation.y += delta * 0.012;
      for (const { piece, y, phase, spin } of pieces) {
        piece.rotation.x += delta * spin;
        piece.rotation.z += delta * spin * 0.6;
        piece.position.y = y + Math.sin(time * 0.4 + phase) * 0.5;
      }
    },
  };
}

// Ponts : une passerelle par couple de plateformes voisines, qui se déploie depuis les deux
// plateformes (deux demi-segments) quand elles se touchent.
const BRIDGE_THICKNESS = 0.3;
const BRIDGE_TOP = -0.03;

function createBridges(setup) {
  const links = setup.bridges?.links ?? [];
  const halfWidth = setup.bridges?.halfWidth ?? 1.5;
  const group = new THREE.Group();
  const hull = new THREE.MeshStandardMaterial({ color: '#232b40', roughness: 0.5, metalness: 0.7 });
  const lane = new THREE.MeshBasicMaterial({ color: '#6ff4ff', toneMapped: false });
  const geometry = new THREE.BoxGeometry(halfWidth * 2, BRIDGE_THICKNESS, 1);
  const laneGeometry = new THREE.BoxGeometry(0.12, 0.02, 1);
  const segments = links.flatMap(([from, to]) =>
    [
      { from, to },
      { from: to, to: from },
    ].map((ends) => {
      const mesh = new THREE.Mesh(geometry, hull);
      mesh.receiveShadow = true;
      const stripe = new THREE.Mesh(laneGeometry, lane);
      stripe.position.y = BRIDGE_THICKNESS / 2 + 0.011;
      mesh.add(stripe);
      mesh.visible = false;
      group.add(mesh);
      return { ...ends, mesh };
    }),
  );

  return {
    group,
    // positions : [{ x, z }] des plateformes ; extension : 0 à 1.
    update(positions, extension) {
      for (const { from, to, mesh } of segments) {
        const a = positions[from];
        const b = positions[to];
        const length = Math.hypot(b.x - a.x, b.z - a.z);
        const reach = (Math.min(1, extension) * length) / 2;
        mesh.visible = reach > 0.01;
        if (!mesh.visible) continue;
        const dx = (b.x - a.x) / length;
        const dz = (b.z - a.z) / length;
        mesh.scale.z = reach;
        mesh.position.set(a.x + dx * (reach / 2), BRIDGE_TOP - BRIDGE_THICKNESS / 2, a.z + dz * (reach / 2));
        mesh.rotation.y = Math.atan2(dx, dz);
      }
    },
    // Vrai quand (x, z) est sur un pont déployé à la fraction extension.
    covers(positions, extension, x, z, margin = 0) {
      if (extension <= 0) return false;
      const reach = Math.min(1, extension) / 2;
      for (const [from, to] of links) {
        const a = positions[from];
        const b = positions[to];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const length = Math.hypot(dx, dz);
        if (length < 1e-6) continue;
        const along = ((x - a.x) * dx + (z - a.z) * dz) / (length * length);
        const side = ((x - a.x) * dz - (z - a.z) * dx) / length;
        if (Math.abs(side) > halfWidth + margin) continue;
        if ((along >= 0 && along <= reach) || (along >= 1 - reach && along <= 1)) return true;
      }
      return false;
    },
    dispose() {
      geometry.dispose();
      laneGeometry.dispose();
      hull.dispose();
      lane.dispose();
    },
  };
}

// players : joueurs de la manche ({ id, name, color }).
function createScene(setup, { players }) {
  const group = new THREE.Group();
  const dot = createDotTexture();
  const colorOf = new Map(players.map((player) => [player.id, player.color]));
  const shieldTextures = { intact: createShieldTexture(false), cracked: createShieldTexture(true) };

  const platforms = setup.platforms.map((data, index) => {
    const color = colorOf.get(data.owner) ?? NEUTRAL_COLOR;
    const platform = createPlatform(data, color, 173 + index * 97, setup, dot);
    group.add(platform.group);
    return platform;
  });
  const covers = setup.covers.map((data) => {
    const platform = platforms[data.platform];
    const color = colorOf.get(platform.data.owner) ?? NEUTRAL_COLOR;
    const cover = createCover(data, color, shieldTextures);
    platform.group.add(cover.group);
    return cover;
  });

  const wreck = createWreck(dot);
  const debris = createDebris(setup.radius);
  group.add(wreck.group, debris.group);

  const bridges = createBridges(setup);
  group.add(bridges.group);
  let radius = setup.radius;
  let extension = 0;
  const positionsAt = () =>
    platforms.map((platform) => ({
      x: Math.sin(platform.data.angle) * radius,
      z: Math.cos(platform.data.angle) * radius,
    }));

  // Aspect d'un muret selon ses points de résistance : intact, fissuré ou détruit.
  function dressCover(cover, health) {
    if (cover.health === health) return;
    cover.health = health;
    cover.group.visible = health > 0;
    if (health <= 0) return;
    cover.material.map.dispose();
    cover.material.map = (health === 1 ? shieldTextures.cracked : shieldTextures.intact).clone();
    cover.material.color.copy(cover.color);
    if (health === 1) cover.material.color.lerp(new THREE.Color(CRACKED_COLOR), 0.55);
    cover.material.needsUpdate = true;
  }

  return {
    group,
    viewpoints: {
      shadowExtent: setup.radius + 8,
      follow: [0, 9, 12],
      // Toutes les plateformes restent à l'écran, hors du chronomètre et du bandeau.
      overview: {
        position: [0, setup.radius * 1.4, setup.radius * 2.3],
        target: [0, -2, setup.radius * 0.12],
        sway: 3,
      },
    },

    update(delta, time, game) {
      wreck.update(delta, time);
      debris.update(delta, time);

      if (game) {
        radius = game.radius;
        extension = game.bridges ?? 0;
        covers.forEach((cover, index) => dressCover(cover, game.covers[index] ?? 0));
      }
      // Les plateformes restent toujours visibles et emportent leurs murets en avançant ;
      // celle d'un joueur éliminé ou parti s'éteint, sans disparaître.
      platforms.forEach((platform, index) => {
        platform.pos.x = Math.sin(platform.data.angle) * radius;
        platform.pos.z = Math.cos(platform.data.angle) * radius;
        platform.group.position.x = platform.pos.x;
        platform.group.position.z = platform.pos.z;
        platform.group.position.y = 0;
        platform.fallen = Boolean(game) && game.standing[index] === false;
        const lit = platform.fallen ? 0.25 : 1;
        platform.neon.color.copy(platform.edgeColor).multiplyScalar(lit);
        platform.top.emissiveIntensity = (0.95 + Math.sin(time * 2.2) * 0.18) * lit;
        platform.glow.intensity = 22 * lit;
        platform.flame.material.opacity = (0.7 + Math.sin(time * 9 + platform.data.angle * 5) * 0.12) * lit;
      });
      bridges.update(positionsAt(), extension);
      for (const cover of covers) {
        if (cover.health <= 0) continue;
        const flicker = cover.health === 1 && Math.sin(time * 31) > 0.7 ? 0.35 : 0;
        cover.material.opacity = 0.82 + Math.sin(time * 4.5) * 0.08 - flicker;
        cover.material.map.offset.y = (time * 0.06) % 1;
      }
    },

    isOverGround(x, z) {
      const onPlatform = platforms.some((platform) => {
        const local = toLocal(platform, x, z);
        return Math.abs(local.x) <= setup.halfWidth && Math.abs(local.z) <= setup.halfDepth;
      });
      return onPlatform || bridges.covers(positionsAt(), extension, x, z);
    },

    // Les textures modèles ne sont pas attachées à la scène.
    dispose() {
      shieldTextures.intact.dispose();
      shieldTextures.cracked.dispose();
      bridges.dispose();
      dot.dispose();
    },
  };
}

export default Object.freeze({
  id: 'orbital-bombardment',
  controlsHint: 'ZQSD / flèches : bouger · Espace : sauter · Clic gauche : lancer · Clic droit ou E : bouclier',
  // Cylindre dans lequel une orbe touche un joueur.
  hitbox: Object.freeze({ radius: 0.75, height: 1.9 }),
  createScene,
  createView: createOrbitalView,
});
