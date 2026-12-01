// Vue subjective de « Noyau Instable » : caméra aux yeux du joueur, bombe plasma (au-dessus du
// porteur, ou dans sa main), halo rouge de l'écran, bip qui s'accélère, effets des dashs, bonds,
// tremplins et de l'explosion. Rien n'est décidé ici : tout découle du serveur.

import { createDotTexture } from '../engine/effects.js';
import { createFpsView } from '../engine/fpsKit.js';
import * as THREE from '../engine/three.js';

const FOV = 78;
const CARRIER_FOV = 84;
const BOMB_COLOR = '#ff2a1c';
const BOMB_HOT = '#ffb347';
const BOMB_HEIGHT = 2.5;
const HELD_OFFSET = new THREE.Vector3(0.34, -0.3, -0.7);
const BEEP_SLOW_S = 1;
const BEEP_FAST_S = 0.11;
const BLAST_DURATION_S = 0.7;
const BLAST_COLOR = '#ff4a22';
const DASH_COLOR = '#9ff6ff';
const CHEST_HEIGHT = 1.1;

const CONTROLS = Object.freeze({
  mouseAction: true,
  keyAction: true,
  canZoom: false,
  zoomSensitivity: 1,
});

const CONTROLS_HINT =
  'ZQSD / flèches : bouger · Espace : sauter · E ou clic gauche : dash électrique (porteur) ou bond d’esquive · Échap : libérer la souris';

// Bombe plasma : noyau incandescent, halo additif et coque translucide.
function createBombVisual(dot) {
  const group = new THREE.Group();
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(0.28, 24, 16),
    new THREE.MeshBasicMaterial({ color: BOMB_COLOR, toneMapped: false }),
  );
  const shell = new THREE.Mesh(
    new THREE.SphereGeometry(0.4, 20, 14),
    new THREE.MeshBasicMaterial({
      color: BOMB_COLOR,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }),
  );
  const halo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: dot.clone(),
      color: BOMB_COLOR,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }),
  );
  halo.material.map.needsUpdate = true;
  halo.scale.setScalar(2.4);
  group.add(core, shell, halo);
  group.visible = false;
  return { group, core, shell, halo };
}

function paintBomb(bomb, pulse, urgency, size) {
  const color = new THREE.Color(BOMB_COLOR).lerp(new THREE.Color(BOMB_HOT), pulse * 0.6 + urgency * 0.3);
  bomb.core.material.color.copy(color);
  bomb.shell.material.color.copy(color);
  bomb.halo.material.color.copy(color);
  bomb.halo.material.opacity = 0.55 + pulse * 0.45;
  bomb.group.scale.setScalar(size * (1 + pulse * 0.22));
}

export function createNoyauView({ setup, selfId, effects, readLook, players }) {
  const dot = createDotTexture();
  let overhead = null;
  let held = null;
  let light = null;
  let blasts = [];
  let beepTimer = 0;
  let pulse = 0;
  let urgency = 0;
  const scratch = new THREE.Vector3();

  const ratio = (game) => (game && game.totalMs > 0 ? game.remainingMs / game.totalMs : 1);

  function positionOf(id, ctx) {
    const state = ctx.shown.get(id);
    return state ? new THREE.Vector3(state.x, state.y, state.z) : null;
  }

  function spawnBlast(event, ctx) {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(1, 28, 18),
      new THREE.MeshBasicMaterial({
        color: BLAST_COLOR,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
    );
    mesh.position.set(event.x, event.y + 1, event.z);
    mesh.scale.setScalar(0.1);
    ctx.group.add(mesh);
    blasts.push({ mesh, age: 0, radius: event.radius });
  }

  function updateBlasts(delta) {
    for (const blast of blasts) {
      blast.age += delta;
      const progress = Math.min(1, blast.age / BLAST_DURATION_S);
      blast.mesh.scale.setScalar(Math.max(0.1, blast.radius * (1 - (1 - progress) ** 3)));
      blast.mesh.material.opacity = 0.55 * (1 - progress);
    }
    for (const blast of blasts.filter((item) => item.age >= BLAST_DURATION_S)) {
      blast.mesh.removeFromParent();
      blast.mesh.geometry.dispose();
      blast.mesh.material.dispose();
    }
    blasts = blasts.filter((item) => item.age < BLAST_DURATION_S);
  }

  const hooks = {
    build(ctx) {
      overhead = createBombVisual(dot);
      held = createBombVisual(dot);
      held.halo.scale.setScalar(1.3);
      light = new THREE.PointLight(BOMB_COLOR, 0, 16, 1.8);
      ctx.group.add(overhead.group, held.group, light);
    },

    onUpdate(delta, shown, _fighters, _frame, ctx) {
      const { game } = ctx;
      const carrierId = game?.carrier ?? null;
      const carrierShown = carrierId ? shown.get(carrierId) : null;
      const left = ratio(game);
      urgency = carrierId ? 1 - left : 0;
      const frequency = 1.5 + urgency * 7;
      pulse = 0.5 + 0.5 * Math.sin(ctx.time * Math.PI * 2 * frequency);

      const own = ctx.immersed && carrierId === selfId;
      const visible = Boolean(carrierShown && ctx.alive.has(carrierId) && !own);
      overhead.group.visible = visible;
      if (visible) {
        overhead.group.position.set(
          carrierShown.x,
          carrierShown.y + BOMB_HEIGHT + Math.sin(ctx.time * 3) * 0.08,
          carrierShown.z,
        );
        paintBomb(overhead, pulse, urgency, 1);
      }
      if (carrierShown && ctx.alive.has(carrierId)) {
        light.position.set(carrierShown.x, carrierShown.y + BOMB_HEIGHT, carrierShown.z);
        light.intensity = (14 + pulse * 22) * (own ? 0.4 : 1);
      } else {
        light.intensity = 0;
      }

      // Le bip s'accélère avec l'approche de l'explosion ; chez les autres, il porte moins loin.
      if (carrierId && ctx.alive.has(carrierId)) {
        beepTimer -= delta;
        if (beepTimer <= 0) {
          beepTimer = BEEP_SLOW_S + (BEEP_FAST_S - BEEP_SLOW_S) * urgency;
          let volume = 1;
          if (!own && carrierShown && ctx.shownSelf) {
            const distance = Math.hypot(
              carrierShown.x - ctx.shownSelf.x,
              carrierShown.z - ctx.shownSelf.z,
            );
            volume = Math.max(0.12, 1 - distance / 34);
          }
          ctx.sound('bombBeep', volume * (0.6 + urgency * 0.4));
        }
      } else {
        beepTimer = 0;
      }
      updateBlasts(delta);
    },

    onCamera(camera, delta, ctx) {
      const own = ctx.immersed && ctx.self?.carrier;
      held.group.visible = Boolean(own);
      if (!own) return;
      camera.updateMatrixWorld();
      scratch.copy(HELD_OFFSET);
      camera.localToWorld(scratch);
      held.group.position.copy(scratch);
      paintBomb(held, pulse, urgency, 0.9);
    },

    blink: (id, state, ctx) => Boolean(state?.immune) && Math.sin(ctx.time * 28) < -0.2,

    onEvent(event, fighter, ctx) {
      const self = event.playerId === selfId && ctx.immersed;
      if (event.type === 'dash' && fighter) {
        const position = fighter.avatar.root.position.clone();
        ctx.later(() => effects.lightning(position, fighter.heading, DASH_COLOR));
        ctx.sound('dash', self ? 1 : 0.55);
        if (self) ctx.shake(0.06);
      } else if (event.type === 'leap' && fighter) {
        const position = fighter.avatar.root.position.clone();
        ctx.later(() => {
          effects.shockwave(position, '#ffffff', { radius: 1.4 });
          ctx.spark(position.clone().setY(position.y + 0.2), '#cfe9ff', {
            count: 18,
            size: 0.18,
            speed: 3,
            duration: 0.4,
          });
        });
        ctx.sound('leap', self ? 0.9 : 0.4);
      } else if (event.type === 'pad') {
        const position = new THREE.Vector3(event.x, 0.3, event.z);
        ctx.later(() => {
          effects.shockwave(position, '#36e6ff', { radius: 2 });
          ctx.spark(position, '#36e6ff', { count: 40, size: 0.2, speed: 6, duration: 0.6 });
        });
        ctx.sound('pad', self ? 1 : 0.5);
        if (self) ctx.shake(0.05);
      } else if (event.type === 'bombStart') {
        ctx.sound('bombStart', 0.9);
        const position = positionOf(event.playerId, ctx);
        if (position) {
          ctx.later(() =>
            ctx.spark(position.setY(position.y + BOMB_HEIGHT), BOMB_COLOR, {
              count: 50,
              size: 0.22,
              speed: 6,
              duration: 0.7,
            }),
          );
        }
        if (event.playerId === selfId) ctx.shake(0.1);
      } else if (event.type === 'bombPass') {
        const position = positionOf(event.to, ctx);
        ctx.sound('bombPass', event.to === selfId || event.from === selfId ? 1 : 0.6);
        if (position) {
          ctx.later(() => {
            effects.shockwave(position, BOMB_COLOR, { radius: 2.2 });
            ctx.spark(position.clone().setY(position.y + CHEST_HEIGHT), BOMB_HOT, {
              count: 36,
              size: 0.22,
              speed: 6,
              duration: 0.6,
            });
          });
        }
        if (event.to === selfId) ctx.shake(0.18);
      } else if (event.type === 'explosion') {
        const position = new THREE.Vector3(event.x, event.y, event.z);
        spawnBlast(event, ctx);
        ctx.later(() => {
          effects.shockwave(position, BLAST_COLOR, { radius: event.radius });
          effects.shockwave(position, '#ffd9a0', { radius: event.radius * 0.6 });
          ctx.spark(position.clone().setY(position.y + 1), BLAST_COLOR, {
            count: 140,
            size: 0.34,
            speed: 12,
            duration: 1.1,
          });
        });
        const distance = ctx.shownSelf
          ? Math.hypot(event.x - ctx.shownSelf.x, event.z - ctx.shownSelf.z)
          : event.radius * 4;
        const closeness = Math.max(0, 1 - distance / (event.radius * 4));
        ctx.shake(0.1 + closeness * 0.5);
        ctx.sound('explosion', 0.4 + closeness * 0.6);
      }
    },

    describe(state, ctx, self) {
      const game = state.game;
      const left = ratio(game);
      const carrierName = game?.carrier ? ctx.nameOf(game.carrier) : null;
      let label = 'Noyau stabilisé';
      if (self.carrier) label = 'LE NOYAU EST SUR VOUS : passez-le !';
      else if (carrierName) label = `Porteur : ${carrierName}`;
      return {
        action: {
          label: self.carrier ? 'Dash électrique' : 'Bond d’esquive',
          cooldown: self.cooldown,
        },
        tint: self.carrier ? { color: '#ff1a1a', intensity: 0.5 + pulse * 0.4 } : null,
        gauge: {
          label,
          value: game?.carrier ? left : 1,
          color: '#ff3b30',
          low: Boolean(game?.carrier) && left < 0.35,
        },
      };
    },
  };

  const view = createFpsView({
    setup,
    selfId,
    effects,
    readLook,
    players,
    fov: (self) => (self?.carrier ? CARRIER_FOV : FOV),
    controls: CONTROLS,
    controlsHint: CONTROLS_HINT,
    hooks,
  });
  return view;
}
