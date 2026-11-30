// Scène de « Protocoles Holographiques » : une grille de 9x9 dalles métalliques suspendue
// dans le vide, chacune surmontée d'un hologramme de sa forme.
//
// La scène n'invente rien : elle affiche l'état `game` reçu du serveur
// ({ wave, stage, stageMs, target, paused, tiles }) et anime les dalles en conséquence.
// Caractères de `tiles` : « 0 » à « 3 » forme, « . » sans forme, « v » dalle qui se
// désintègre, « - » dalle disparue.

import * as THREE from '../engine/three.js';
import { SHAPES } from '../engine/shapes.js';

const TEXTURE_SIZE = 256;
const SLAB_THICKNESS = 0.5;
const HOLO_HEIGHT = 1.9;
const HOLO_SIZE = 0.6;
const HOLO_TILT = 0.85;
const GIANT_HEIGHT = 7.4;
const GIANT_SIZE = 2.1;
const FALL_GRAVITY = 22;
const RISE_DEPTH = 14;
const WARNING_MS = 1000;
const DANGER_COLOR = new THREE.Color('#ff2d55');
const SAFE_COLOR = new THREE.Color('#ffffff');
const VANISH_TRIGGER = 0.35;

const clamp01 = (value) => Math.min(1, Math.max(0, value));
const easeOutCubic = (value) => 1 - (1 - value) ** 3;

function createDeckTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = TEXTURE_SIZE;
  canvas.height = TEXTURE_SIZE;
  const context = canvas.getContext('2d');

  context.fillStyle = '#323a50';
  context.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
  context.fillStyle = '#3b455f';
  context.fillRect(18, 18, TEXTURE_SIZE - 36, TEXTURE_SIZE - 36);
  context.strokeStyle = '#141824';
  context.lineWidth = 6;
  context.strokeRect(18, 18, TEXTURE_SIZE - 36, TEXTURE_SIZE - 36);

  context.strokeStyle = 'rgba(210, 220, 240, 0.14)';
  context.lineWidth = 1.5;
  for (let i = 0; i < 40; i += 1) {
    const x = Math.random() * TEXTURE_SIZE;
    const y = Math.random() * TEXTURE_SIZE;
    context.beginPath();
    context.moveTo(x, y);
    context.lineTo(x + Math.random() * 40 - 20, y + Math.random() * 16 - 8);
    context.stroke();
  }

  context.fillStyle = '#a9b4c8';
  for (const dx of [10, TEXTURE_SIZE - 10]) {
    for (const dy of [10, TEXTURE_SIZE - 10]) {
      context.beginPath();
      context.arc(dx, dy, 4, 0, Math.PI * 2);
      context.fill();
    }
  }

  context.strokeStyle = 'rgba(0, 240, 255, 0.35)';
  context.lineWidth = 3;
  context.beginPath();
  context.arc(TEXTURE_SIZE / 2, TEXTURE_SIZE / 2, 38, 0, Math.PI * 2);
  context.stroke();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function createShapeGeometry(id) {
  const shape = new THREE.Shape();
  SHAPES[id].points.forEach(([x, y], index) => {
    if (index === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  });
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.1, bevelEnabled: false });
  geometry.translate(0, 0, -0.05);
  return geometry;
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
  const deck = new THREE.MeshStandardMaterial({
    map: createDeckTexture(),
    roughness: 0.55,
    metalness: 0.5,
  });
  // Ordre des faces d'un cube : +x, -x, +y (dessus), -y, +z, -z.
  const slabMaterials = [hull, hull, deck, hull, hull, hull];
  const slabGeometry = new THREE.BoxGeometry(tileHalf * 2, SLAB_THICKNESS, tileHalf * 2);
  const rimAlongX = new THREE.BoxGeometry(tileHalf * 2, 0.07, 0.07);
  const rimAlongZ = new THREE.BoxGeometry(0.07, 0.07, tileHalf * 2);
  const ringGeometry = new THREE.RingGeometry(0.5, 0.62, 32);
  const beamGeometry = new THREE.CylinderGeometry(0.5, 0.18, HOLO_HEIGHT, 16, 1, true);

  const fills = shapes.map((id) => ({
    geometry: createShapeGeometry(id),
    material: new THREE.MeshBasicMaterial({
      color: SHAPES[id].color,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    }),
    lines: new THREE.LineBasicMaterial({ color: '#ffffff', toneMapped: false }),
    beam: new THREE.MeshBasicMaterial({
      color: SHAPES[id].color,
      transparent: true,
      opacity: 0.1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    }),
  }));
  for (const fill of fills) {
    fill.edges = new THREE.EdgesGeometry(fill.geometry, 20);
    // L'hologramme géant est plus translucide pour ne pas masquer l'arène.
    fill.giantMaterial = fill.material.clone();
    fill.giantMaterial.opacity = 0.45;
  }

  // Une dalle : la plaque (qui tombe) et son hologramme (qui reste en place).
  const tiles = [];
  for (let index = 0; index < grid * grid; index += 1) {
    const root = new THREE.Group();
    root.position.set(((index % grid) - offset) * pitch, 0, (Math.floor(index / grid) - offset) * pitch);
    group.add(root);

    const slab = new THREE.Group();
    root.add(slab);
    const body = new THREE.Mesh(slabGeometry, slabMaterials);
    body.position.y = -SLAB_THICKNESS / 2;
    body.receiveShadow = true;
    slab.add(body);

    const rimMaterial = new THREE.MeshBasicMaterial({ color: '#00f0ff', toneMapped: false });
    for (const side of [-1, 1]) {
      const alongX = new THREE.Mesh(rimAlongX, rimMaterial);
      alongX.position.set(0, 0.01, side * (tileHalf - 0.035));
      const alongZ = new THREE.Mesh(rimAlongZ, rimMaterial);
      alongZ.position.set(side * (tileHalf - 0.035), 0.01, 0);
      slab.add(alongX, alongZ);
    }
    const ring = new THREE.Mesh(ringGeometry, rimMaterial);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.03;
    slab.add(ring);

    const holo = new THREE.Group();
    holo.position.y = HOLO_HEIGHT;
    const tilt = new THREE.Group();
    tilt.rotation.x = -HOLO_TILT;
    holo.add(tilt);
    const fill = new THREE.Mesh(fills[0].geometry, fills[0].material);
    const edges = new THREE.LineSegments(fills[0].edges, fills[0].lines);
    tilt.add(fill, edges);
    const beam = new THREE.Mesh(beamGeometry, fills[0].beam);
    beam.position.y = -HOLO_HEIGHT / 2;
    holo.add(beam);
    holo.visible = false;
    root.add(holo);

    tiles.push({
      index,
      root,
      slab,
      rimMaterial,
      holo,
      fill,
      edges,
      beam,
      shape: -1,
      holoAge: 0,
      solid: true,
      shattered: false,
      label: null,
      labelKey: '',
    });
  }

  // Hologramme géant de la forme cible, au-dessus du centre de l'arène.
  const giant = new THREE.Group();
  giant.position.y = GIANT_HEIGHT;
  const giantTilt = new THREE.Group();
  giantTilt.rotation.x = -HOLO_TILT;
  giant.add(giantTilt);
  const giantFill = new THREE.Mesh(fills[0].geometry, fills[0].giantMaterial);
  const giantEdges = new THREE.LineSegments(fills[0].edges, fills[0].lines);
  giantTilt.add(giantFill, giantEdges);
  const pulseMaterial = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0.5,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  const pulse = new THREE.Mesh(new THREE.RingGeometry(1.45, 1.5, 64), pulseMaterial);
  giantTilt.add(pulse);
  giant.visible = false;
  group.add(giant);

  // Effets de désintégration.
  const shardGeometry = new THREE.BoxGeometry(0.34, 0.12, 0.34);
  const flashGeometry = new THREE.PlaneGeometry(tileHalf * 3, tileHalf * 3);
  const effects = new Set();

  function shatter(tile) {
    const shardMaterial = new THREE.MeshBasicMaterial({
      color: tile.rimMaterial.color,
      transparent: true,
      toneMapped: false,
    });
    const flashMaterial = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const effect = new THREE.Group();
    effect.position.copy(tile.root.position);
    const flash = new THREE.Mesh(flashGeometry, flashMaterial);
    flash.rotation.x = -Math.PI / 2;
    flash.position.y = 0.2;
    effect.add(flash);

    const shards = Array.from({ length: 18 }, () => {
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

    const sparkCount = 40;
    const sparkPositions = new Float32Array(sparkCount * 3);
    const sparkVelocities = Array.from({ length: sparkCount }, () =>
      new THREE.Vector3().randomDirection().multiplyScalar(THREE.MathUtils.randFloat(1.5, 6)),
    );
    const sparkGeometry = new THREE.BufferGeometry();
    sparkGeometry.setAttribute('position', new THREE.BufferAttribute(sparkPositions, 3));
    const sparkMaterial = new THREE.PointsMaterial({
      color: tile.rimMaterial.color,
      size: 0.26,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const sparks = new THREE.Points(sparkGeometry, sparkMaterial);
    sparks.frustumCulled = false;
    effect.add(sparks);

    group.add(effect);
    let previousAge = 0;
    effects.add({
      object: effect,
      age: 0,
      duration: 1.1,
      animate(progress, age) {
        const step = age - previousAge;
        previousAge = age;
        flashMaterial.opacity = Math.max(0, 1 - age / 0.3);
        flash.scale.setScalar(1 + age * 3);
        shardMaterial.opacity = 1 - progress;
        sparkMaterial.opacity = 1 - progress;
        for (const { mesh, velocity, spin } of shards) {
          mesh.position.addScaledVector(velocity, step);
          velocity.y -= 14 * step;
          mesh.rotation.x += spin.x * step;
          mesh.rotation.z += spin.z * step;
        }
        sparkVelocities.forEach((velocity, index) => {
          sparkPositions[index * 3] = velocity.x * age;
          sparkPositions[index * 3 + 1] = velocity.y * age + 0.3;
          sparkPositions[index * 3 + 2] = velocity.z * age;
        });
        sparkGeometry.attributes.position.needsUpdate = true;
      },
      dispose() {
        shardMaterial.dispose();
        flashMaterial.dispose();
        sparkMaterial.dispose();
        sparkGeometry.dispose();
      },
    });
  }

  // Aide au debug (administrateur) : indices des dalles et zones d'appui.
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
    const supportMaterial = new THREE.LineBasicMaterial({ color: '#39ff14', toneMapped: false });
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
  let solidGrid = tiles.map(() => true);
  let lastGame = null;

  function syncClock(game, delta) {
    const serverElapsed = durations[game.stage] - game.stageMs / 1000;
    const changed = game.stage !== lastStage || game.wave !== lastWave;
    if (changed || Math.abs(clock - serverElapsed) > 0.12) clock = serverElapsed;
    else if (!game.paused) clock += delta;
    clock = Math.min(clock, durations[game.stage]);
  }

  function showHolo(tile, shapeIndex, visible, time, isTarget, warning) {
    tile.holo.visible = visible;
    if (!visible) return;
    if (tile.shape !== shapeIndex) {
      tile.shape = shapeIndex;
      tile.holoAge = 0;
      const fill = fills[shapeIndex];
      tile.fill.geometry = fill.geometry;
      tile.fill.material = fill.material;
      tile.edges.geometry = fill.edges;
      tile.edges.material = fill.lines;
      tile.beam.material = fill.beam;
    }
    const appear = easeOutCubic(clamp01(tile.holoAge / 0.4));
    const pulseScale = isTarget ? 1 + Math.sin(time * 7) * 0.08 : 1;
    const warn = warning ? 1 - 0.25 * warning : 1;
    tile.holo.scale.setScalar(HOLO_SIZE * appear * pulseScale * warn);
    tile.holo.position.y = HOLO_HEIGHT + Math.sin(time * 2.2 + tile.index) * 0.08;
  }

  function updateTiles(game, delta, time) {
    const stage = game.stage;
    const warning =
      stage === 'announce' && game.stageMs < WARNING_MS ? 1 - game.stageMs / WARNING_MS : 0;
    const riseProgress = stage === 'rise' ? clamp01(clock / durations.rise) : 0;

    for (const tile of tiles) {
      const code = game.tiles[tile.index];
      if (code === '-') {
        tile.root.visible = false;
        tile.solid = false;
        solidGrid[tile.index] = false;
        continue;
      }
      tile.root.visible = true;
      const vanishing = code === 'v';
      const shapeIndex = code >= '0' && code <= '3' ? Number(code) : -1;
      const isTarget = shapeIndex === game.target;
      const fallen =
        (stage === 'fall' || stage === 'rise') && (vanishing || (shapeIndex >= 0 && !isTarget));
      if (shapeIndex >= 0) tile.shattered = false;
      tile.holoAge += delta;

      // Couleur du pourtour : celle de la forme, rouge clignotant avant la chute.
      const shapeColor = shapeIndex >= 0 ? SHAPES[shapes[shapeIndex]].color : '#00f0ff';
      tile.rimMaterial.color.set(shapeColor);
      const doomed = warning > 0 && shapeIndex >= 0 && !isTarget;
      if (doomed) {
        tile.rimMaterial.color.lerp(DANGER_COLOR, 0.5 + 0.5 * Math.sin(time * 28));
      }

      const slab = tile.slab;
      slab.visible = true;
      slab.position.set(0, 0, 0);
      slab.rotation.set(0, 0, 0);
      slab.scale.setScalar(1);
      let solid = !fallen;

      if (doomed) {
        slab.position.x = Math.sin(time * 90 + tile.index) * 0.04 * warning;
        slab.position.z = Math.cos(time * 77 + tile.index) * 0.04 * warning;
        slab.position.y = Math.sin(time * 60 + tile.index * 2) * 0.03 * warning;
      }

      if (stage === 'fall' && fallen) {
        const delay = (((tile.index * 7919) % 13) / 13) * 0.3;
        const fall = Math.max(0, clock - delay);
        slab.position.y = -0.5 * FALL_GRAVITY * fall * fall;
        slab.rotation.x = fall * (((tile.index * 31) % 7) - 3) * 0.35;
        slab.rotation.z = fall * (((tile.index * 17) % 5) - 2) * 0.45;
        slab.visible = slab.position.y > -45;
      } else if (stage === 'rise' && fallen) {
        const ease = easeOutCubic(riseProgress);
        slab.position.y = -RISE_DEPTH * (1 - ease);
        slab.scale.setScalar(0.6 + 0.4 * ease);
        slab.rotation.y = (1 - ease) * 0.8;
        if (vanishing && riseProgress >= VANISH_TRIGGER) {
          slab.visible = false;
          if (!tile.shattered) {
            tile.shattered = true;
            shatter(tile);
          }
        }
      } else if (stage === 'fall' || stage === 'rise') {
        // Les dalles qui restent brillent un instant : ce sont les dalles sûres.
        tile.rimMaterial.color.lerp(SAFE_COLOR, 0.5 + 0.4 * Math.sin(time * 9));
      }

      tile.solid = solid;
      solidGrid[tile.index] = solid;

      showHolo(tile, shapeIndex, shapeIndex >= 0 && !fallen, time, isTarget && stage !== 'idle', warning);

      if (debugOn && tile.label) {
        const key = `${shapeIndex}:${code}`;
        if (key !== tile.labelKey) {
          tile.labelKey = key;
          const caption = shapeIndex >= 0 ? shapes[shapeIndex] : code === 'v' ? 'vanish' : 'vide';
          drawLabel(tile.label, String(tile.index), caption);
        }
      }
    }
  }

  function updateGiant(game, time) {
    const showing = game.stage === 'announce' || game.stage === 'fall';
    giant.visible = showing && game.target >= 0;
    if (!giant.visible) return;
    const fill = fills[game.target];
    giantFill.geometry = fill.geometry;
    giantFill.material = fill.giantMaterial;
    giantEdges.geometry = fill.edges;
    giantEdges.material = fill.lines;
    pulseMaterial.color.set(SHAPES[shapes[game.target]].color);

    const appear = game.stage === 'announce' ? easeOutCubic(clamp01(clock / 0.45)) : 1 - clamp01(clock / 0.35);
    giant.scale.setScalar(GIANT_SIZE * Math.max(appear, 0.001));
    giant.position.y = GIANT_HEIGHT + Math.sin(time * 1.8) * 0.18;
    // Anneau qui se contracte au rythme du décompte (une impulsion par seconde).
    const beat = game.stage === 'announce' ? (game.stageMs % 1000) / 1000 : 0;
    pulse.scale.setScalar(1 + beat * 0.7);
    pulseMaterial.opacity = game.stage === 'announce' ? 0.15 + 0.5 * beat : 0;
  }

  return {
    group,

    update(delta, time, game) {
      if (game) {
        lastGame = game;
        syncClock(game, delta);
        if (game.wave !== lastWave) {
          for (const tile of tiles) tile.holoAge = 0;
        }
        lastWave = game.wave;
        lastStage = game.stage;
        updateTiles(game, delta, time);
        updateGiant(game, time);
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
      if (enabled && lastGame) updateTiles(lastGame, 0, 0);
    },
  };
}

export default Object.freeze({
  id: 'holographic-protocols',
  controlsHint: 'ZQSD / flèches : bouger · Espace : sauter · E / clic : onde de choc',
  pushStyle: 'electric',
  createScene,
});
