// Outils communs aux mini-jeux en vue subjective : dessin de textures sur canvas, tirages
// reproductibles, boîtes de décor et fabrique de la vue du joueur (caméra aux yeux, avatar local
// masqué, effets retardés comme l'affichage, secousses, HUD de base). Chaque mini-jeu ajoute
// ses propres éléments par des « crochets » ; rien n'est décidé ici : tout découle des états
// et des événements du serveur.

import * as THREE from './three.js';

// Les effets ponctuels attendent le retard de l'affichage (voir core/snapshots.js).
const EFFECT_DELAY_S = 0.1;
// Vitesse de lissage (par seconde) de la focale et de la hauteur des yeux.
const FOV_RATE = 10;
const EYE_RATE = 14;
// Sous cette distance des yeux, les éclats rétrécissent, jusqu'à cette fraction.
const NEAR_DISTANCE = 12;
const NEAR_SCALE = 0.35;
const NEUTRAL_COLOR = '#7f8cad';
const SHAKE_DECAY = 5;

export function createCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

export function toTexture(canvas, { repeatX = 1, repeatY = 1 } = {}) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  if (repeatX !== 1 || repeatY !== 1) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(repeatX, repeatY);
  }
  return texture;
}

// Tirages reproductibles : le décor est identique chez tous les joueurs.
export function createRandom(seed) {
  let state = seed;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

// Une boîte alignée sur les axes { x0, x1, y0, y1, z0, z1 } devient un maillage.
export function boxMesh(box, material) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(box.x1 - box.x0, box.y1 - box.y0, box.z1 - box.z0),
    material,
  );
  mesh.position.set((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2, (box.z0 + box.z1) / 2);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

// Nuage de poussière en suspension : points qui dérivent lentement dans un volume.
export function createDust({ count, halfX, halfZ, height, color, size = 0.12, seed = 77 }) {
  const random = createRandom(seed);
  const positions = new Float32Array(count * 3);
  const speeds = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    positions[i * 3] = (random() * 2 - 1) * halfX;
    positions[i * 3 + 1] = random() * height;
    positions[i * 3 + 2] = (random() * 2 - 1) * halfZ;
    speeds[i] = 0.1 + random() * 0.35;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({
    color,
    size,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  return {
    points,
    update(delta, drift = { x: 0.15, z: 0 }) {
      for (let i = 0; i < count; i += 1) {
        positions[i * 3] += drift.x * speeds[i] * delta * 4;
        positions[i * 3 + 1] += Math.sin(positions[i * 3] * 0.7 + i) * speeds[i] * delta * 0.4;
        positions[i * 3 + 2] += drift.z * speeds[i] * delta * 4;
        if (positions[i * 3] > halfX) positions[i * 3] = -halfX;
        if (positions[i * 3] < -halfX) positions[i * 3] = halfX;
        if (positions[i * 3 + 2] > halfZ) positions[i * 3 + 2] = -halfZ;
        if (positions[i * 3 + 2] < -halfZ) positions[i * 3 + 2] = halfZ;
        if (positions[i * 3 + 1] > height) positions[i * 3 + 1] = 0;
        if (positions[i * 3 + 1] < 0) positions[i * 3 + 1] = height;
      }
      geometry.attributes.position.needsUpdate = true;
    },
  };
}

// Vue subjective d'un mini-jeu. Options :
//   setup, selfId, effects, readLook, players : ceux de createView ;
//   fov, controls, controlsHint, eyeHeight(self, shownSelf) : hauteur des yeux voulue ;
//   hooks : { build(ctx), onState(state, ctx), onUpdate(delta, shown, fighters, frame, ctx),
//             onCamera(camera, delta, ctx), onEvent(event, fighter, ctx), blink(id, shown, ctx),
//             describe(state, ctx) → champs du HUD en plus, charge(ctx) }.
// ctx expose : group, immersed, self (dernier état reçu), shownSelf, shown, alive, time, game,
// colorOf, nameOf, later(run), spark(position, color, options), shake(amount).
export function createFpsView({
  setup,
  selfId,
  effects,
  readLook,
  players,
  fov,
  controls,
  controlsHint,
  eyeHeight,
  hooks = {},
}) {
  const info = new Map(players.map((player) => [player.id, player]));
  const group = new THREE.Group();
  let delayed = [];
  let shakeAmount = 0;
  let eyeOffset = null;
  let sounds = [];

  const ctx = {
    group,
    immersed: false,
    self: null,
    shownSelf: null,
    shown: new Map(),
    alive: new Set(),
    time: 0,
    game: null,
    colorOf: (id) => info.get(id)?.color ?? NEUTRAL_COLOR,
    nameOf: (id) => info.get(id)?.name ?? 'Inconnu',
    later(run) {
      delayed.push({ at: ctx.time + EFFECT_DELAY_S, run });
    },
    // Des éclats ronds, d'autant plus petits qu'ils naissent près des yeux du joueur : ils ne
    // bouchent pas la vue.
    spark(position, color, options) {
      let { size } = options;
      if (ctx.immersed && ctx.shownSelf) {
        const distance = Math.hypot(
          position.x - ctx.shownSelf.x,
          position.y - ctx.shownSelf.y - setup.eyeHeight,
          position.z - ctx.shownSelf.z,
        );
        size *= THREE.MathUtils.clamp(distance / NEAR_DISTANCE, NEAR_SCALE, 1);
      }
      effects.burst(position, color, { ...options, size, soft: true });
    },
    shake(amount) {
      shakeAmount = Math.max(shakeAmount, amount);
    },
    // Son à jouer par client.js (voir drainSounds) : le décor ne touche pas à l'audio.
    sound(name, volume = 1) {
      sounds.push({ name, volume });
    },
  };
  hooks.build?.(ctx);

  return {
    group,
    role: null,
    controls,
    blindDuringPrep: false,
    controlsHint,

    get charge() {
      return hooks.charge ? hooks.charge(ctx) : 0;
    },

    // Sons en attente depuis le dernier appel : [{ name, volume }].
    drainSounds() {
      const pending = sounds;
      sounds = [];
      return pending;
    },

    pushState(state) {
      ctx.game = state.game ?? null;
      ctx.self = state.players.find((player) => player.id === selfId) ?? null;
      ctx.immersed = Boolean(ctx.self?.alive);
      ctx.alive = new Set(state.players.filter((player) => player.alive).map((player) => player.id));
      hooks.onState?.(state, ctx);
    },

    update(delta, shown, fighters, frame) {
      ctx.time += delta;
      ctx.shown = shown;
      ctx.shownSelf = shown.get(selfId) ?? null;

      for (const [id, { avatar }] of fighters) {
        const own = ctx.immersed && id === selfId;
        const blink = hooks.blink?.(id, shown.get(id), ctx) ?? false;
        avatar.setNameplate({ visible: !own, occluded: false, scale: ctx.immersed ? 0.75 : 1 });
        avatar.setGroundRing(!own);
        avatar.root.visible = ctx.alive.has(id) && !own && !blink;
      }
      hooks.onUpdate?.(delta, shown, fighters, frame, ctx);

      const due = delayed.filter((effect) => effect.at <= ctx.time);
      delayed = delayed.filter((effect) => effect.at > ctx.time);
      for (const effect of due) effect.run();
    },

    // La position suit l'affichage interpolé ; le regard répond sans délai à la souris.
    driveCamera(camera, delta) {
      if (!ctx.shownSelf) return;
      const look = readLook();
      const wanted = eyeHeight ? eyeHeight(ctx.self, ctx.shownSelf) : setup.eyeHeight;
      eyeOffset = eyeOffset === null ? wanted : eyeOffset + (wanted - eyeOffset) * (1 - Math.exp(-EYE_RATE * delta));
      camera.position.set(ctx.shownSelf.x, ctx.shownSelf.y + eyeOffset, ctx.shownSelf.z);
      camera.rotation.set(look.pitch, look.yaw, 0, 'YXZ');

      if (shakeAmount > 0.001) {
        camera.position.x += (Math.random() - 0.5) * shakeAmount;
        camera.position.y += (Math.random() - 0.5) * shakeAmount;
        camera.position.z += (Math.random() - 0.5) * shakeAmount;
        shakeAmount *= Math.exp(-SHAKE_DECAY * delta);
      } else {
        shakeAmount = 0;
      }

      const wantedFov = typeof fov === 'function' ? fov(ctx.self) : fov;
      let next = camera.fov + (wantedFov - camera.fov) * (1 - Math.exp(-FOV_RATE * delta));
      if (Math.abs(wantedFov - next) < 0.05) next = wantedFov;
      if (next !== camera.fov) {
        camera.fov = next;
        camera.updateProjectionMatrix();
      }
      hooks.onCamera?.(camera, delta, ctx);
    },

    handleEvent(event, fighter) {
      if (event.type === 'eliminated' && fighter) ctx.alive.delete(event.playerId);
      hooks.onEvent?.(event, fighter, ctx);
    },

    isFollowable: (player) => player.alive,

    // extra(self, state) complète le HUD de base : { action, crosshair, vitals, duel, zone, tint,
    // gauge, counter }.
    describeHud(state) {
      const self = state.players.find((player) => player.id === selfId);
      const extra = ctx.immersed && self ? (hooks.describe?.(state, ctx, self) ?? {}) : {};
      const spectatorTitle = self && !self.alive ? 'ÉLIMINÉ' : 'SPECTATEUR';
      return {
        counter: `En vie : ${state.players.filter((player) => player.alive).length}`,
        statusOf(player) {
          if (!player) return 'absent';
          return player.alive ? 'alive' : 'out';
        },
        action: null,
        role: null,
        spectatorTitle,
        immersed: ctx.immersed,
        crosshair: ctx.immersed ? 'plain' : null,
        zoomed: false,
        vitals: null,
        briefing: null,
        duel: null,
        zone: null,
        tint: null,
        gauge: null,
        ...extra,
      };
    },
  };
}
