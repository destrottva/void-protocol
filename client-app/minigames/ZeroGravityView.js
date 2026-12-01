// Vue subjective de « Gravité Zéro » : caméra aux yeux du joueur, annonce visuelle et sonore de
// chaque changement de gravité, canon à impulsion. Rien n'est décidé ici : la gravité, les
// projections et les éliminations viennent du serveur.

import { createFpsView } from '../engine/fpsKit.js';
import * as THREE from '../engine/three.js';

const FOV = 80;
const CONTROLS = Object.freeze({
  mouseAction: true,
  keyAction: true,
  canZoom: false,
  zoomSensitivity: 1,
});
const CONTROLS_HINT =
  'ZQSD / flèches : bouger · Espace : sauter · E ou clic gauche : canon à impulsion · Surveillez la gravité · Échap : libérer la souris';
const CANNON_COLOR = '#7de0ff';
const CHEST_HEIGHT = 1.1;
const WARN_BEEP_S = 0.5;
const BLAST_STEPS = 5;

const GRAVITY_COLORS = Object.freeze({
  0.35: '#6fc8ff',
  1: '#d6e4ff',
  1.8: '#ff9a4a',
});

function gravityName(value) {
  if (value < 1) return 'GRAVITÉ LUNAIRE';
  if (value > 1) return 'GRAVITÉ LOURDE';
  return 'GRAVITÉ NORMALE';
}

export function createZeroGravityView({ setup, selfId, effects, readLook, players }) {
  let beepTimer = 0;
  let shiftFlash = 0;

  const hooks = {
    onUpdate(delta, _shown, _fighters, _frame, ctx) {
      shiftFlash = Math.max(0, shiftFlash - delta);
      if (!ctx.immersed || !ctx.game?.warning) {
        beepTimer = 0;
        return;
      }
      // Pendant l'annonce, un bip rythme le compte à rebours, de plus en plus rapide.
      beepTimer -= delta;
      if (beepTimer <= 0) {
        const urgency = 1 - Math.min(1, ctx.game.shiftInMs / setup.warnMs);
        beepTimer = WARN_BEEP_S * (1 - 0.6 * urgency);
        ctx.sound('gravityWarn', 0.6 + urgency * 0.4);
      }
    },

    onEvent(event, fighter, ctx) {
      const own = event.playerId === selfId && ctx.immersed;
      if (event.type === 'gravityShift') {
        shiftFlash = 0.8;
        ctx.sound('gravityShift', 1);
        if (ctx.immersed) ctx.shake(event.gravity > 1 ? 0.3 : 0.12);
      } else if (event.type === 'impulse' && fighter) {
        const origin = fighter.avatar.root.position.clone().setY(CHEST_HEIGHT);
        const heading = fighter.heading;
        ctx.later(() => {
          effects.pushWave(origin, heading, CANNON_COLOR);
          effects.shockwave(origin.clone().setY(0.1), CANNON_COLOR, { radius: setup.cannon.range * 0.5 });
          for (let step = 1; step <= BLAST_STEPS; step += 1) {
            const distance = (setup.cannon.range * step) / BLAST_STEPS;
            const point = new THREE.Vector3(
              origin.x + Math.sin(heading) * distance,
              origin.y,
              origin.z + Math.cos(heading) * distance,
            );
            ctx.spark(point, CANNON_COLOR, { count: 4, size: 0.14, speed: 2.5, duration: 0.4 });
          }
        });
        ctx.sound('impulseCannon', own ? 1 : 0.5);
        if (own) ctx.shake(0.14);
        for (const id of event.hits) {
          const state = ctx.shown.get(id);
          if (!state) continue;
          const position = new THREE.Vector3(state.x, state.y + CHEST_HEIGHT, state.z);
          ctx.later(() => ctx.spark(position, '#ffffff', { count: 20, size: 0.18, speed: 5, duration: 0.5 }));
          if (id === selfId) ctx.shake(0.3);
        }
      }
    },

    // Au changement de gravité, la caméra vibre brièvement.
    onCamera(camera, _delta, ctx) {
      if (shiftFlash > 0) camera.position.y += Math.sin(ctx.time * 40) * 0.02 * shiftFlash;
    },

    describe(state, ctx, self) {
      const game = state.game;
      const gravity = game?.gravity ?? 1;
      const warning = Boolean(game?.warning);
      const color = GRAVITY_COLORS[warning ? game.nextGravity : gravity] ?? '#d6e4ff';
      let label = `${gravityName(gravity)} · ${gravity.toFixed(2)} G`;
      if (warning) {
        const seconds = Math.max(0, Math.ceil((game.shiftInMs ?? 0) / 1000));
        label = `⚠ ${gravityName(game.nextGravity)} dans ${seconds}`;
      }
      const above = self.y > -0.5;
      return {
        action: { label: 'Canon à impulsion', cooldown: self.cooldown },
        // Halo aux couleurs de la prochaine gravité pendant l'annonce, éclair au changement.
        tint: warning
          ? { color, intensity: 0.28 }
          : shiftFlash > 0
            ? { color, intensity: 0.5 * shiftFlash }
            : null,
        gauge: {
          label,
          value: warning ? 1 - Math.min(1, (game.shiftInMs ?? 0) / setup.warnMs) : 1,
          color,
          low: warning,
        },
        zone: above ? null : 'danger',
      };
    },
  };

  return createFpsView({
    setup,
    selfId,
    effects,
    readLook,
    players,
    fov: FOV,
    controls: CONTROLS,
    controlsHint: CONTROLS_HINT,
    hooks,
  });
}
