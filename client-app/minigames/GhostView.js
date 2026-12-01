// Vue subjective de « Protocole Fantôme » : caméra aux yeux du joueur (plus bas accroupi),
// adversaires invisibles tant qu'ils sont immobiles ou silencieux, anneaux de bruit, silhouettes
// révélées à travers les murs par le sonar, ruée plasma et flash rouge. Rien n'est décidé ici :
// positions, révélations, ruées et éliminations viennent du serveur.

import { createFpsView } from '../engine/fpsKit.js';
import * as THREE from '../engine/three.js';

const FOV = 78;
const CONTROLS = Object.freeze({
  mouseAction: true,
  keyAction: true,
  canZoom: false,
  zoomSensitivity: 1,
});
const CONTROLS_HINT =
  'ZQSD / flèches : bouger · Maj maintenue : se faufiler en silence · E ou clic gauche : sonar, puis ruée plasma · Échap : libérer la souris';
const SONAR_COLOR = '#36e6ff';
const PLASMA_COLOR = '#c46bff';
const FLASH_COLOR = '#ff2a2a';
const EXPOSED_COLOR = '#ff8a3a';
const NOISE_PERIOD_S = 0.42;
const NOISE_RADIUS = 3.2;
// Au-delà de cette distance, un pas ne s'entend plus.
const HEARING_RANGE = 22;
const BODY_HEIGHT = 1.8;
const BODY_RADIUS = 0.5;
const DASH_SPARK_PERIOD_S = 0.04;
const FLASH_WARNING_MS = 3000;

export function createGhostView({ setup, selfId, effects, readLook, players }) {
  const outlineGeometry = new THREE.CylinderGeometry(BODY_RADIUS, BODY_RADIUS, BODY_HEIGHT, 16, 1, true);
  const headGeometry = new THREE.SphereGeometry(0.28, 14, 10);
  const outlines = new Map();
  const noiseTimers = new Map();
  const sparkTimers = new Map();
  let flashFade = 0;
  let castFade = 0;
  let wasRevealed = false;
  let wasArmed = false;

  const hooks = {
    build(ctx) {
      for (const player of players) {
        // Silhouette dessinée par-dessus le décor : visible à travers les murs.
        const material = new THREE.MeshBasicMaterial({
          color: ctx.colorOf(player.id),
          transparent: true,
          opacity: 0,
          depthTest: false,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          toneMapped: false,
        });
        const root = new THREE.Group();
        const body = new THREE.Mesh(outlineGeometry, material);
        body.position.y = BODY_HEIGHT / 2;
        const head = new THREE.Mesh(headGeometry, material);
        head.position.y = BODY_HEIGHT - 0.1;
        body.renderOrder = 999;
        head.renderOrder = 999;
        root.add(body, head);
        root.visible = false;
        ctx.group.add(root);
        outlines.set(player.id, { root, material });
      }
    },

    // Un adversaire n'est visible que s'il fait du bruit, qu'il est révélé ou qu'il fonce.
    blink(id, state, ctx) {
      if (!ctx.immersed || !state) return false;
      return !(state.noisy || state.revealed > 0 || state.ability === 'dash' || state.ability === 'sonar');
    },

    onState(_state, ctx) {
      const self = ctx.self;
      if (!self || !ctx.immersed) return;
      const revealed = (self.revealed ?? 0) > 0;
      if (revealed && !wasRevealed && self.ability !== 'sonar') ctx.sound('sonarReveal', 0.8);
      wasRevealed = revealed;
      const armed = self.ability === 'armed';
      if (armed && !wasArmed) ctx.sound('ghostArmed', 0.8);
      wasArmed = armed;
    },

    onUpdate(delta, shown, fighters, _frame, ctx) {
      flashFade = Math.max(0, flashFade - delta);
      castFade = Math.max(0, castFade - delta);

      for (const [id, { root, material }] of outlines) {
        const state = shown.get(id);
        const own = id === selfId && ctx.immersed;
        const visible = Boolean(state?.alive) && !own && (state?.revealed ?? 0) > 0;
        root.visible = visible;
        if (!visible) continue;
        root.position.set(state.x, state.y, state.z);
        // Le contour s'éteint peu à peu et palpite tant que la révélation dure.
        material.opacity = (0.25 + 0.5 * state.revealed) * (0.85 + 0.15 * Math.sin(ctx.time * 18));
      }

      for (const [id, state] of shown) {
        if (!state.alive) continue;
        const fighter = fighters.get(id);
        const own = id === selfId;

        // Anneaux au sol et pas métalliques tant qu'un joueur court.
        if (state.noisy) {
          const left = (noiseTimers.get(id) ?? 0) - delta;
          if (left <= 0) {
            noiseTimers.set(id, NOISE_PERIOD_S);
            const distance = ctx.shownSelf
              ? Math.hypot(ctx.shownSelf.x - state.x, ctx.shownSelf.z - state.z)
              : 0;
            if (!own || !ctx.immersed) {
              effects.shockwave(new THREE.Vector3(state.x, 0.08, state.z), ctx.colorOf(id), {
                radius: NOISE_RADIUS,
              });
            }
            const closeness = 1 - Math.min(1, distance / HEARING_RANGE);
            if (own && ctx.immersed) ctx.sound('ghostStep', 0.25);
            else if (closeness > 0) ctx.sound('ghostStep', 0.2 + closeness * 0.8);
          } else {
            noiseTimers.set(id, left);
          }
        } else {
          noiseTimers.set(id, 0);
        }

        // Traînée de plasma pendant la ruée.
        if (state.ability === 'dash' && fighter) {
          const left = (sparkTimers.get(id) ?? 0) - delta;
          if (left <= 0) {
            sparkTimers.set(id, DASH_SPARK_PERIOD_S);
            const position = new THREE.Vector3(state.x, state.y + 0.9, state.z);
            ctx.spark(position, PLASMA_COLOR, { count: 6, size: 0.22, speed: 1.5, duration: 0.45 });
          } else {
            sparkTimers.set(id, left);
          }
        }
      }
    },

    onEvent(event, fighter, ctx) {
      const own = event.playerId === selfId && ctx.immersed;
      if (event.type === 'sonar') {
        const origin = new THREE.Vector3(event.x, 0.1, event.z);
        const distance = ctx.shownSelf
          ? Math.hypot(ctx.shownSelf.x - event.x, ctx.shownSelf.z - event.z)
          : 0;
        ctx.later(() => {
          effects.shockwave(origin, SONAR_COLOR, { radius: setup.sonar.range });
          effects.shockwave(origin.clone().setY(1.0), SONAR_COLOR, { radius: setup.sonar.range * 0.7 });
        });
        ctx.sound('sonarPing', own ? 1 : 0.25 + 0.6 * (1 - Math.min(1, distance / setup.sonar.range)));
        if (own) castFade = setup.sonar.pulseMs / 1000;
      } else if (event.type === 'ghostDash') {
        const state = ctx.shown.get(event.playerId);
        if (state) {
          const origin = new THREE.Vector3(state.x, state.y + 0.9, state.z);
          ctx.later(() => {
            effects.shockwave(origin.clone().setY(0.1), PLASMA_COLOR, { radius: 3.5 });
            ctx.spark(origin, PLASMA_COLOR, { count: 28, size: 0.25, speed: 6, duration: 0.6 });
          });
        }
        ctx.sound('ghostDash', own ? 1 : 0.6);
        if (own) ctx.shake(0.12);
      } else if (event.type === 'redFlash') {
        flashFade = 0.9;
        ctx.sound('redFlash', 0.9);
        if (ctx.immersed) ctx.shake(0.1);
      } else if (event.type === 'eliminated' && event.cause === 'plasma') {
        const state = ctx.shown.get(event.playerId);
        if (state) {
          const position = new THREE.Vector3(state.x, state.y + 0.9, state.z);
          ctx.later(() => {
            effects.shockwave(position.clone().setY(0.1), PLASMA_COLOR, { radius: 4 });
            ctx.spark(position, '#ffffff', { count: 36, size: 0.22, speed: 7, duration: 0.7 });
            ctx.spark(position, PLASMA_COLOR, { count: 26, size: 0.3, speed: 4, duration: 0.9 });
          });
        }
        ctx.sound('plasmaHit', event.playerId === selfId ? 1 : 0.7);
        if (event.playerId === selfId) ctx.shake(0.4);
      }
    },

    describe(state, ctx, self) {
      const game = state.game;
      const exposed = (self.revealed ?? 0) > 0 || self.noisy;
      const warning =
        game?.nextFlashMs !== undefined && game.nextFlashMs >= 0 && game.nextFlashMs <= FLASH_WARNING_MS;

      let label = 'SILENCE · INVISIBLE';
      let color = SONAR_COLOR;
      let value = 0.15;
      if (self.ability === 'dash') {
        label = 'RUÉE PLASMA';
        color = PLASMA_COLOR;
        value = 1;
      } else if (self.ability === 'sonar') {
        label = 'SONAR EN COURS…';
        value = 0.6;
      } else if (self.ability === 'armed') {
        label = 'RUÉE ARMÉE · APPUYEZ !';
        color = PLASMA_COLOR;
        value = 1;
      } else if ((self.revealed ?? 0) > 0) {
        label = 'RÉVÉLÉ';
        color = EXPOSED_COLOR;
        value = self.revealed;
      } else if (self.noisy) {
        label = 'BRUIT · REPÉRABLE';
        color = EXPOSED_COLOR;
        value = 0.7;
      }
      if (warning && self.ability === 'idle' && !exposed) {
        label = `⚠ FLASH ROUGE dans ${Math.max(1, Math.ceil(game.nextFlashMs / 1000))}`;
        color = FLASH_COLOR;
        value = 1 - game.nextFlashMs / FLASH_WARNING_MS;
      }

      let tint = null;
      if (flashFade > 0) tint = { color: FLASH_COLOR, intensity: 0.6 * Math.min(1, flashFade / 0.9) };
      else if (castFade > 0) tint = { color: SONAR_COLOR, intensity: 0.3 };
      else if (self.ability === 'armed') tint = { color: PLASMA_COLOR, intensity: 0.22 };
      else if ((self.revealed ?? 0) > 0) tint = { color: EXPOSED_COLOR, intensity: 0.15 };

      const cooldownLabel = self.ability === 'armed' ? 'Ruée plasma' : 'Sonar';
      return {
        action: { label: cooldownLabel, cooldown: self.cooldown },
        tint,
        gauge: { label, value, color, low: exposed || warning },
        zone: exposed ? 'danger' : 'safe',
      };
    },
  };

  const view = createFpsView({
    setup,
    selfId,
    effects,
    readLook,
    players,
    fov: FOV,
    controls: CONTROLS,
    controlsHint: CONTROLS_HINT,
    // Les yeux descendent quand le joueur se faufile.
    eyeHeight: (self) => (self?.crouched ? setup.crouchedEye : setup.eyeHeight),
    hooks,
  });
  return view;
}
