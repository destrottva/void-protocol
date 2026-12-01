// Scène de « Protocoles Holographiques » : une grille de 9x9 dalles métalliques gravées,
// suspendue dans le vide. Le symbole de chaque dalle est incrusté dans sa surface et
// lumineux, entouré d'un contour néon de la même couleur.
//
// La scène n'invente rien : elle affiche l'état `game` reçu du serveur
// ({ wave, stage, stageMs, target, paused, tiles }) et anime les dalles en conséquence.
// Caractères de `tiles` : « 0 » à « 3 » forme, « . » sans forme, « v » dalle qui se
// désintègre, « - » dalle disparue.

import { createDotTexture } from '../engine/effects.js';
import { SHAPES } from '../engine/shapes.js';
import * as THREE from '../engine/three.js';
import { createHolographicView } from './HolographicView.js';

const TEXTURE_SIZE = 512;
const SLAB_THICKNESS = 0.5;
// Rayon du symbole, en fraction de la largeur d'une dalle.
const SYMBOL_RADIUS = 0.29;
const BLANK_COLOR = '#3a7f9c';
const DANGER_COLOR = new THREE.Color('#ff1440');
const WHITE = new THREE.Color('#ffffff');
const FALL_GRAVITY = 22;
const RISE_DEPTH = 14;
// Durée du tremblement d'alerte avant la chute des mauvaises dalles.
const WARNING_MS = 600;
const VANISH_TRIGGER = 0.35;
// Mur de lumière autour de chaque dalle, lisible de loin à hauteur d'homme : bas au repos,
// beaucoup plus haut sur les dalles de la forme cible (les dalles sûres).
const FENCE_HEIGHT = 1.1;
const FENCE_REST = 0.2;
const FENCE_SAFE_BOOST = 1;

const clamp01 = (value) => Math.min(1, Math.max(0, value));
const easeOutCubic = (value) => 1 - (1 - value) ** 3;

// Bruit pseudo-aléatoire reproductible : toutes les dalles ont la même usure.
function createRandom(seed) {
  let state = seed;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

function createCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = TEXTURE_SIZE;
  canvas.height = TEXTURE_SIZE;
  return [canvas, canvas.getContext('2d')];
}

function toTexture(canvas) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

// Contour du symbole, centré sur la dalle (axe y du canevas vers le bas).
function traceSymbol(context, id, scale = 1) {
  const radius = TEXTURE_SIZE * SYMBOL_RADIUS * scale;
  const center = TEXTURE_SIZE / 2;
  context.beginPath();
  SHAPES[id].points.forEach(([x, y], index) => {
    const px = center + x * radius;
    const py = center - y * radius;
    if (index === 0) context.moveTo(px, py);
    else context.lineTo(px, py);
  });
  context.closePath();
}

function roundedPanel(context, inset, corner) {
  context.beginPath();
  context.roundRect(inset, inset, TEXTURE_SIZE - inset * 2, TEXTURE_SIZE - inset * 2, corner);
}

// Métal brossé et gravé. shape : identifiant du symbole creusé dans la dalle, ou null.
function createMetalTexture(shape) {
  const [canvas, context] = createCanvas();
  const random = createRandom(91);
  const size = TEXTURE_SIZE;
  const center = size / 2;

  const base = context.createLinearGradient(0, 0, size, size);
  base.addColorStop(0, '#4a536b');
  base.addColorStop(0.5, '#2f364a');
  base.addColorStop(1, '#3d465d');
  context.fillStyle = base;
  context.fillRect(0, 0, size, size);

  // Brossage horizontal et rayures.
  for (let i = 0; i < 900; i += 1) {
    const y = random() * size;
    const x = random() * size;
    context.strokeStyle =
      random() > 0.5 ? 'rgba(220, 232, 255, 0.07)' : 'rgba(0, 0, 0, 0.12)';
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(x, y);
    context.lineTo(x + 20 + random() * 110, y + random() * 3 - 1.5);
    context.stroke();
  }

  // Panneau central en retrait : arête sombre doublée d'un reflet.
  for (const [offset, color] of [
    [0, 'rgba(6, 8, 14, 0.85)'],
    [4, 'rgba(200, 215, 245, 0.2)'],
  ]) {
    context.strokeStyle = color;
    context.lineWidth = 5;
    roundedPanel(context, 44 + offset, 30);
    context.stroke();
  }

  // Rainures d'angle et rivets.
  context.strokeStyle = 'rgba(6, 8, 14, 0.7)';
  context.lineWidth = 4;
  for (const [sx, sy] of [
    [1, 1],
    [-1, 1],
    [1, -1],
    [-1, -1],
  ]) {
    context.save();
    context.translate(center, center);
    context.scale(sx, sy);
    context.beginPath();
    context.moveTo(-center + 60, -center + 128);
    context.lineTo(-center + 92, -center + 96);
    context.lineTo(-center + 92, -center + 78);
    context.lineTo(-center + 140, -center + 78);
    context.stroke();
    context.restore();
  }
  for (const x of [24, size - 24]) {
    for (const y of [24, size - 24]) {
      context.fillStyle = '#10131d';
      context.beginPath();
      context.arc(x, y, 12, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = '#b8c3da';
      context.beginPath();
      context.arc(x - 1.5, y - 1.5, 7, 0, Math.PI * 2);
      context.fill();
    }
  }

  // Gravure : le symbole est un creux sombre au bord biseauté.
  context.lineJoin = 'round';
  if (shape) {
    context.fillStyle = 'rgba(5, 7, 12, 0.82)';
    traceSymbol(context, shape, 1.14);
    context.fill();
    context.strokeStyle = 'rgba(215, 228, 255, 0.34)';
    context.lineWidth = 4;
    context.stroke();
  } else {
    context.strokeStyle = 'rgba(5, 7, 12, 0.75)';
    context.lineWidth = 12;
    context.beginPath();
    context.arc(center, center, 84, 0, Math.PI * 2);
    context.stroke();
  }
  return toTexture(canvas);
}

// Masque lumineux en niveaux de gris, teinté par la couleur émissive du matériau : contour
// néon de la dalle et symbole incrusté.
function createGlowTexture(shape) {
  const [canvas, context] = createCanvas();
  const center = TEXTURE_SIZE / 2;
  context.fillStyle = '#000000';
  context.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
  context.lineJoin = 'round';
  context.shadowColor = '#ffffff';

  // Contour néon net, avec un léger halo.
  context.strokeStyle = '#ffffff';
  context.shadowBlur = 34;
  context.lineWidth = 24;
  roundedPanel(context, 20, 36);
  context.stroke();

  if (shape) {
    // Halo, remplissage puis arête vive du symbole.
    context.shadowBlur = 48;
    context.fillStyle = 'rgba(255, 255, 255, 0.72)';
    traceSymbol(context, shape);
    context.fill();
    context.shadowBlur = 18;
    context.lineWidth = 13;
    context.stroke();
    // Gravure intérieure, qui détache le symbole de la lueur.
    context.shadowBlur = 0;
    context.strokeStyle = 'rgba(0, 0, 0, 0.55)';
    context.lineWidth = 5;
    traceSymbol(context, shape, 0.7);
    context.stroke();
  } else {
    context.shadowBlur = 16;
    context.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    context.lineWidth = 7;
    context.beginPath();
    context.arc(center, center, 84, 0, Math.PI * 2);
    context.stroke();
  }
  return toTexture(canvas);
}

// Matériaux d'une face supérieure, un par ambiance :
//   steady : au repos · target : forme cible · doomed : alerte et chute · dim : remontée.
function createDeckMaterials(shape) {
  const color = new THREE.Color(shape ? SHAPES[shape].color : BLANK_COLOR);
  const metal = createMetalTexture(shape);
  const glow = createGlowTexture(shape);
  const material = (intensity) =>
    new THREE.MeshStandardMaterial({
      map: metal,
      emissiveMap: glow,
      emissive: color.clone(),
      emissiveIntensity: intensity,
      roughness: 0.46,
      metalness: 0.55,
      // Sans compression des tons, les couleurs néon restent franches.
      toneMapped: false,
    });
  return {
    color,
    textures: [metal, glow],
    steady: material(1.3),
    target: material(1.7),
    doomed: material(1.3),
    dim: material(0.45),
  };
}

// Dégradé vertical du mur de lumière : intense au pied, transparent au sommet.
function createFenceTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 8;
  canvas.height = 64;
  const context = canvas.getContext('2d');
  const gradient = context.createLinearGradient(0, 64, 0, 0);
  gradient.addColorStop(0, 'rgba(255, 255, 255, 1)');
  gradient.addColorStop(0.35, 'rgba(255, 255, 255, 0.55)');
  gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 8, 64);
  return toTexture(canvas);
}

function createLabelSprite() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: texture, depthTest: false, depthWrite: false, toneMapped: false }),
  );
  sprite.scale.set(1.5, 0.75, 1);
  sprite.renderOrder = 20;
  return sprite;
}

function drawLabel(sprite, text, caption) {
  const canvas = sprite.material.map.image;
  const context = canvas.getContext('2d');
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = 'rgba(0, 0, 0, 0.7)';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#ffffff';
  context.textAlign = 'center';
  context.font = '700 30px sans-serif';
  context.fillText(text, 64, 30);
  context.fillStyle = '#9ff6ff';
  context.font = '600 20px sans-serif';
  context.fillText(caption, 64, 54);
  sprite.material.map.needsUpdate = true;
}

function createScene(setup) {
  const { grid, pitch, tileHalf, supportHalf, shapes } = setup;
  const durations = {
    idle: setup.firstWaveMs / 1000,
    announce: setup.announceMs / 1000,
    fall: setup.fallMs / 1000,
    rise: setup.riseMs / 1000,
  };

  const group = new THREE.Group();
  const offset = (grid - 1) / 2;

  const hull = new THREE.MeshStandardMaterial({ color: '#262c3c', roughness: 0.6, metalness: 0.8 });
  const blank = createDeckMaterials(null);
  const decks = shapes.map((id) => createDeckMaterials(id));
  const slabGeometry = new THREE.BoxGeometry(tileHalf * 2, SLAB_THICKNESS, tileHalf * 2);
  const fenceGeometry = new THREE.BoxGeometry(tileHalf * 2, FENCE_HEIGHT, tileHalf * 2);
  fenceGeometry.translate(0, FENCE_HEIGHT / 2, 0);
  const fenceTexture = createFenceTexture();
  const hiddenMaterial = new THREE.MeshBasicMaterial({ visible: false });

  const tiles = [];
  for (let index = 0; index < grid * grid; index += 1) {
    const root = new THREE.Group();
    root.position.set(((index % grid) - offset) * pitch, 0, (Math.floor(index / grid) - offset) * pitch);
    group.add(root);

    // Ordre des faces d'un cube : +x, -x, +y (dessus), -y, +z, -z.
    const materials = [hull, hull, blank.steady, hull, hull, hull];
    const slab = new THREE.Mesh(slabGeometry, materials);
    slab.position.y = -SLAB_THICKNESS / 2;
    slab.receiveShadow = true;
    root.add(slab);

    const fenceMaterial = new THREE.MeshBasicMaterial({
      map: fenceTexture,
      color: BLANK_COLOR,
      transparent: true,
      opacity: 0.8,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      // Faces extérieures seulement : de l'intérieur de la dalle, le mur ne gêne pas la vue.
      side: THREE.FrontSide,
      toneMapped: false,
    });
    // Ordre des faces d'un cube : +x, -x, +y, -y, +z, -z ; seuls les 4 côtés sont visibles.
    const fence = new THREE.Mesh(fenceGeometry, [
      fenceMaterial,
      fenceMaterial,
      hiddenMaterial,
      hiddenMaterial,
      fenceMaterial,
      fenceMaterial,
    ]);
    fence.position.y = SLAB_THICKNESS / 2;
    slab.add(fence);

    tiles.push({
      index,
      root,
      slab,
      fence,
      fenceMaterial,
      materials,
      // Dernière forme affichée : une dalle qui se désintègre la conserve.
      shape: -1,
      shattered: false,
      label: null,
      labelKey: '',
    });
  }

  // Effets de désintégration : éclats, étincelles, poussière spatiale et onde au sol.
  const dotTexture = createDotTexture();
  const shardGeometry = new THREE.BoxGeometry(0.34, 0.12, 0.34);
  const flashGeometry = new THREE.PlaneGeometry(tileHalf * 2, tileHalf * 2);
  const waveGeometry = new THREE.RingGeometry(0.86, 1, 40);
  const effects = new Set();

  // Nuage de particules : place(i, age) donne la position de la particule i.
  function createParticles(count, parameters, place) {
    const positions = new Float32Array(count * 3);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const material = new THREE.PointsMaterial({
      map: dotTexture,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      ...parameters,
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    const update = (age) => {
      for (let i = 0; i < count; i += 1) positions.set(place(i, age), i * 3);
      geometry.attributes.position.needsUpdate = true;
    };
    update(0);
    return { points, material, geometry, update };
  }

  function shatter(tile) {
    const color = (decks[tile.shape] ?? blank).color;
    const additive = {
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    };
    const shardMaterial = new THREE.MeshBasicMaterial({ color, transparent: true, toneMapped: false });
    const flashMaterial = new THREE.MeshBasicMaterial({ color: '#ffffff', ...additive });
    const waveMaterial = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, ...additive });

    const effect = new THREE.Group();
    effect.position.copy(tile.root.position);
    const flash = new THREE.Mesh(flashGeometry, flashMaterial);
    flash.rotation.x = -Math.PI / 2;
    flash.position.y = 0.15;
    const wave = new THREE.Mesh(waveGeometry, waveMaterial);
    wave.rotation.x = -Math.PI / 2;
    wave.position.y = 0.1;
    effect.add(flash, wave);

    const shards = Array.from({ length: 12 }, () => {
      const mesh = new THREE.Mesh(shardGeometry, shardMaterial);
      mesh.position.set(
        THREE.MathUtils.randFloatSpread(tileHalf * 1.6),
        0.1,
        THREE.MathUtils.randFloatSpread(tileHalf * 1.6),
      );
      effect.add(mesh);
      return {
        mesh,
        velocity: new THREE.Vector3(
          THREE.MathUtils.randFloatSpread(5),
          THREE.MathUtils.randFloat(2, 6),
          THREE.MathUtils.randFloatSpread(5),
        ),
        spin: new THREE.Vector3().randomDirection().multiplyScalar(6),
      };
    });

    const sparkVelocities = Array.from({ length: 36 }, () => {
      const velocity = new THREE.Vector3()
        .randomDirection()
        .multiplyScalar(THREE.MathUtils.randFloat(2, 7));
      velocity.y = Math.abs(velocity.y) + 1;
      return velocity;
    });
    const sparks = createParticles(sparkVelocities.length, { color, size: 0.34 }, (i, age) => {
      const velocity = sparkVelocities[i];
      return [velocity.x * age, velocity.y * age - 5 * age * age + 0.2, velocity.z * age];
    });

    // La poussière flotte et dérive lentement, comme en apesanteur.
    const motes = Array.from({ length: 22 }, () => ({
      x: THREE.MathUtils.randFloatSpread(tileHalf * 2),
      z: THREE.MathUtils.randFloatSpread(tileHalf * 2),
      rise: THREE.MathUtils.randFloat(0.4, 2.2),
      drift: THREE.MathUtils.randFloat(0.3, 1.1),
    }));
    const dust = createParticles(motes.length, { color: '#b9c8ff', size: 0.85 }, (i, age) => {
      const { x, z, rise, drift } = motes[i];
      const spread = 1 + drift * age;
      return [x * spread, 0.2 + rise * age, z * spread];
    });
    effect.add(sparks.points, dust.points);

    group.add(effect);
    let previousAge = 0;
    effects.add({
      object: effect,
      age: 0,
      duration: 1.5,
      animate(progress, age) {
        const step = age - previousAge;
        previousAge = age;
        flashMaterial.opacity = Math.max(0, 1 - age / 0.3);
        flash.scale.setScalar(1 + age * 1.5);
        wave.scale.setScalar(0.3 + easeOutCubic(clamp01(age / 0.6)) * tileHalf * 1.7);
        waveMaterial.opacity = Math.max(0, 1 - age / 0.6);
        shardMaterial.opacity = Math.max(0, 1 - age / 1.1);
        sparks.material.opacity = Math.max(0, 1 - age / 1.1);
        dust.material.opacity = 0.5 * (1 - progress);
        sparks.update(age);
        dust.update(age);
        for (const { mesh, velocity, spin } of shards) {
          mesh.position.addScaledVector(velocity, step);
          velocity.y -= 14 * step;
          mesh.rotation.x += spin.x * step;
          mesh.rotation.z += spin.z * step;
        }
      },
      dispose() {
        for (const item of [shardMaterial, flashMaterial, waveMaterial]) item.dispose();
        for (const particles of [sparks, dust]) {
          particles.material.dispose();
          particles.geometry.dispose();
        }
      },
    });
  }

  // Aide au debug (mode développeur) : indices des dalles et zones d'appui.
  let debugGroup = null;
  let debugOn = false;

  function buildDebug() {
    debugGroup = new THREE.Group();
    const support = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-supportHalf, 0, -supportHalf),
      new THREE.Vector3(supportHalf, 0, -supportHalf),
      new THREE.Vector3(supportHalf, 0, supportHalf),
      new THREE.Vector3(-supportHalf, 0, supportHalf),
    ]);
    const supportMaterial = new THREE.LineBasicMaterial({ color: '#ffffff', toneMapped: false });
    for (const tile of tiles) {
      const zone = new THREE.LineLoop(support, supportMaterial);
      zone.position.copy(tile.root.position);
      zone.position.y = 0.08;
      debugGroup.add(zone);
      tile.label = createLabelSprite();
      tile.label.position.copy(tile.root.position);
      tile.label.position.y = 0.6;
      tile.labelKey = '';
      debugGroup.add(tile.label);
    }
    group.add(debugGroup);
  }

  let lastWave = -1;
  let lastStage = '';
  let clock = 0;
  const solidGrid = tiles.map(() => true);
  let lastGame = null;

  function syncClock(game, delta) {
    const serverElapsed = durations[game.stage] - game.stageMs / 1000;
    const changed = game.stage !== lastStage || game.wave !== lastWave;
    if (changed || Math.abs(clock - serverElapsed) > 0.12) clock = serverElapsed;
    else if (!game.paused) clock += delta;
    clock = Math.min(clock, durations[game.stage]);
  }

  // Les matériaux sont partagés : leur animation est calculée une fois par image.
  function animateDecks(game, time, warning) {
    const announcing = game.stage === 'announce';
    const flash = 0.5 + 0.5 * Math.sin(time * 30);
    for (const deck of decks) {
      if (announcing) {
        deck.target.emissive.copy(deck.color);
        deck.target.emissiveIntensity = 1.7 + 0.3 * Math.sin(time * 7);
      } else {
        // Les dalles qui restent clignotent vers le blanc : ce sont les dalles sûres.
        deck.target.emissive.copy(deck.color).lerp(WHITE, 0.22 + 0.2 * Math.sin(time * 9));
        deck.target.emissiveIntensity = 1.8;
      }
      const alarm = warning > 0 ? 0.35 + 0.65 * flash : 1;
      deck.doomed.emissive.copy(deck.color).lerp(DANGER_COLOR, alarm);
      deck.doomed.emissiveIntensity = warning > 0 ? 1.2 + 0.6 * flash : 1.1;
    }
  }

  function updateTiles(game, time) {
    const stage = game.stage;
    const warning =
      stage === 'announce' && game.stageMs <= WARNING_MS
        ? clamp01(1 - game.stageMs / WARNING_MS)
        : 0;
    const alerting = stage === 'announce' && game.stageMs <= WARNING_MS;
    const riseProgress = stage === 'rise' ? clamp01(clock / durations.rise) : 0;
    animateDecks(game, time, alerting ? Math.max(warning, 0.01) : 0);

    for (const tile of tiles) {
      const code = game.tiles[tile.index];
      if (code === '-') {
        tile.root.visible = false;
        solidGrid[tile.index] = false;
        continue;
      }
      tile.root.visible = true;
      const vanishing = code === 'v';
      const shapeIndex = code >= '0' && code <= '3' ? Number(code) : -1;
      if (shapeIndex >= 0) {
        tile.shape = shapeIndex;
        tile.shattered = false;
      } else if (!vanishing) {
        tile.shape = -1;
      }
      const isTarget = shapeIndex >= 0 && shapeIndex === game.target;
      const wrong = shapeIndex >= 0 && !isTarget;
      const fallen = (stage === 'fall' || stage === 'rise') && (vanishing || wrong);
      const doomed = alerting && wrong;

      const deck = decks[tile.shape] ?? blank;
      let mood = 'steady';
      if (doomed || (stage === 'fall' && fallen)) mood = 'doomed';
      else if (fallen) mood = 'dim';
      else if (isTarget && stage !== 'idle') mood = 'target';
      tile.materials[2] = deck[mood];

      // Mur de lumière : couleur de la forme, rouge clignotant sur une dalle condamnée, blanc
      // clignotant sur une dalle sûre, et bien plus haut sur les dalles de la forme cible.
      const safe = isTarget && stage !== 'idle';
      tile.fenceMaterial.color.copy(deck.color);
      if (doomed) {
        tile.fenceMaterial.color.lerp(DANGER_COLOR, 0.5 + 0.5 * Math.sin(time * 30));
      } else if (safe && stage !== 'announce') {
        tile.fenceMaterial.color.lerp(WHITE, 0.22 + 0.2 * Math.sin(time * 9));
      }
      tile.fence.scale.y = Math.max(
        0.05,
        FENCE_REST + (safe ? FENCE_SAFE_BOOST * (1 + 0.12 * Math.sin(time * 6)) : 0),
      );

      const { slab } = tile;
      slab.visible = true;
      slab.position.set(0, -SLAB_THICKNESS / 2, 0);
      slab.rotation.set(0, 0, 0);
      slab.scale.setScalar(1);

      // Tremblement d'alerte, de plus en plus fort jusqu'à la chute.
      if (doomed && !game.paused) {
        const amplitude = 0.045 + 0.065 * warning;
        slab.position.x = Math.sin(time * 93 + tile.index) * amplitude;
        slab.position.z = Math.cos(time * 79 + tile.index * 3) * amplitude;
        slab.position.y += Math.sin(time * 67 + tile.index * 2) * amplitude * 0.6;
        slab.rotation.z = Math.sin(time * 51 + tile.index) * amplitude * 0.35;
      }

      if (stage === 'fall' && fallen) {
        const delay = (((tile.index * 7919) % 13) / 13) * 0.3;
        const fall = Math.max(0, clock - delay);
        slab.position.y -= 0.5 * FALL_GRAVITY * fall * fall;
        slab.rotation.x = fall * (((tile.index * 31) % 7) - 3) * 0.35;
        slab.rotation.z = fall * (((tile.index * 17) % 5) - 2) * 0.45;
        slab.visible = slab.position.y > -45;
      } else if (stage === 'rise' && fallen) {
        const ease = easeOutCubic(riseProgress);
        slab.position.y -= RISE_DEPTH * (1 - ease);
        slab.scale.setScalar(0.6 + 0.4 * ease);
        slab.rotation.y = (1 - ease) * 0.8;
        if (vanishing && riseProgress >= VANISH_TRIGGER) {
          slab.visible = false;
          if (!tile.shattered) {
            tile.shattered = true;
            shatter(tile);
          }
        }
      }

      solidGrid[tile.index] = !fallen;

      if (debugOn && tile.label) {
        const key = `${shapeIndex}:${code}`;
        if (key !== tile.labelKey) {
          tile.labelKey = key;
          let caption = vanishing ? 'vanish' : 'vide';
          if (shapeIndex >= 0) caption = shapes[shapeIndex];
          drawLabel(tile.label, String(tile.index), caption);
        }
      }
    }
  }

  return {
    group,

    update(delta, time, game) {
      if (game) {
        lastGame = game;
        syncClock(game, delta);
        lastWave = game.wave;
        lastStage = game.stage;
        updateTiles(game, time);
      }

      for (const effect of effects) {
        effect.age += delta;
        if (effect.age >= effect.duration) {
          effect.object.removeFromParent();
          effect.dispose();
          effects.delete(effect);
        } else {
          effect.animate(effect.age / effect.duration, effect.age);
        }
      }
    },

    isOverGround(x, z) {
      const column = Math.round(x / pitch + offset);
      const row = Math.round(z / pitch + offset);
      for (let r = row - 1; r <= row + 1; r += 1) {
        for (let c = column - 1; c <= column + 1; c += 1) {
          if (r < 0 || c < 0 || r >= grid || c >= grid) continue;
          const tile = tiles[r * grid + c];
          if (!solidGrid[tile.index]) continue;
          if (
            Math.abs(x - tile.root.position.x) <= supportHalf &&
            Math.abs(z - tile.root.position.z) <= supportHalf
          ) {
            return true;
          }
        }
      }
      return false;
    },

    // Information affichée dans le HUD : la forme cible et le décompte.
    hud(game) {
      if (!game) return null;
      const seconds = Math.ceil(game.stageMs / 1000);
      if (game.stage === 'idle') return { shape: null, text: 'Première vague dans', seconds };
      if (game.target < 0) return null;
      const id = shapes[game.target];
      const base = { shape: id, color: SHAPES[id].color, label: SHAPES[id].label };
      if (game.stage === 'announce') return { ...base, text: 'Forme cible', seconds };
      if (game.stage === 'fall') return { ...base, text: 'Chute des dalles !', seconds: null };
      return { ...base, text: 'Nouvelle vague…', seconds: null };
    },

    setDebug(enabled) {
      debugOn = enabled;
      if (enabled && !debugGroup) buildDebug();
      if (debugGroup) debugGroup.visible = enabled;
      if (enabled && lastGame) updateTiles(lastGame, 0);
    },

    // Libère les ressources qui ne sont pas toutes attachées à un objet de la scène.
    dispose() {
      for (const effect of effects) effect.dispose();
      effects.clear();
      for (const deck of [blank, ...decks]) {
        for (const mood of ['steady', 'target', 'doomed', 'dim']) deck[mood].dispose();
        for (const texture of deck.textures) texture.dispose();
      }
      for (const geometry of [shardGeometry, flashGeometry, waveGeometry, fenceGeometry]) {
        geometry.dispose();
      }
      fenceTexture.dispose();
      hiddenMaterial.dispose();
      dotTexture.dispose();
    },
  };
}

export default Object.freeze({
  id: 'holographic-protocols',
  controlsHint: 'ZQSD / flèches : bouger · Espace : sauter · E / clic : onde de choc',
  pushStyle: 'electric',
  createScene,
  createView: createHolographicView,
});
