// Vue subjective de « Zone de Quarantaine » : caméra aux yeux du joueur, teinte verte et bip de
// radiation hors du dôme, jauge d'oxygène, onde répulsive. Rien n'est décidé ici : l'oxygène, le
// dôme et les éliminations viennent du serveur.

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
  'ZQSD / flèches : bouger · Espace : sauter · E ou clic gauche : onde répulsive · Restez dans le dôme cyan · Échap : libérer la souris';
const WAVE_COLOR = '#7de0ff';
const TOXIC = '#7dff4a';
const TICK_SLOW_S = 0.9;
const TICK_FAST_S = 0.12;
const WAVE_RANGE_STEPS = 6;
const CHEST_HEIGHT = 1.1;

export function createQuarantineView({ setup, selfId, effects, readLook, players }) {
  let tickTimer = 0;
  let wasIn = true;

  const hooks = {
    onUpdate(delta, _shown, _fighters, _frame, ctx) {
      const self = ctx.self;
      if (!ctx.immersed || !self || self.inDome) {
        tickTimer = 0;
        return;
      }
      // Hors du dôme, le compteur de radiations s'accélère à mesure que l'oxygène baisse.
      tickTimer -= delta;
      if (tickTimer <= 0) {
        const urgency = 1 - self.oxygen;
        tickTimer = TICK_SLOW_S + (TICK_FAST_S - TICK_SLOW_S) * urgency;
        ctx.sound('radiationTick', 0.5 + urgency * 0.5);
      }
    },

    onState(state, ctx) {
      const self = ctx.self;
      if (!self || !ctx.immersed) return;
      // Un son signale chaque entrée dans la zone toxique.
      if (wasIn && !self.inDome) ctx.sound('domeLeave', 0.6);
      wasIn = self.inDome;
    },

    onEvent(event, fighter, ctx) {
      const own = event.playerId === selfId && ctx.immersed;
      if (event.type === 'wave' && fighter) {
        const origin = fighter.avatar.root.position.clone().setY(CHEST_HEIGHT);
        const heading = fighter.heading;
        ctx.later(() => {
          effects.pushWave(origin, heading, WAVE_COLOR);
          effects.shockwave(origin.clone().setY(0.1), WAVE_COLOR, { radius: setup.wave.range * 0.6 });
          for (let step = 1; step <= WAVE_RANGE_STEPS; step += 1) {
            const distance = (setup.wave.range * step) / WAVE_RANGE_STEPS;
            const point = new THREE.Vector3(
              origin.x + Math.sin(heading) * distance,
              origin.y,
              origin.z + Math.cos(heading) * distance,
            );
            ctx.spark(point, WAVE_COLOR, { count: 4, size: 0.14, speed: 2.5, duration: 0.4 });
          }
        });
        ctx.sound('wave', own ? 1 : 0.5);
        if (own) ctx.shake(0.08);
        for (const id of event.hits) {
          const state = ctx.shown.get(id);
          if (!state) continue;
          const position = new THREE.Vector3(state.x, state.y + CHEST_HEIGHT, state.z);
          ctx.later(() => ctx.spark(position, '#ffffff', { count: 22, size: 0.18, speed: 5, duration: 0.5 }));
          if (id === selfId) ctx.shake(0.25);
        }
      } else if (event.type === 'domeShrink') {
        ctx.sound('domeShrink', 0.9);
        ctx.shake(0.05);
      }
    },

    describe(state, ctx, self) {
      const game = state.game;
      const out = !self.inDome;
      let label = 'Oxygène';
      if (out && self.oxygen < 0.999) label = 'HORS DU DÔME : oxygène en chute !';
      else if (game?.shrinking) label = 'Oxygène · le dôme rétrécit';
      return {
        action: { label: 'Onde répulsive', cooldown: self.cooldown },
        // Teinte verte d'autant plus marquée que l'oxygène baisse.
        tint: out ? { color: TOXIC, intensity: 0.25 + (1 - self.oxygen) * 0.65 } : null,
        gauge: {
          label,
          value: self.oxygen,
          color: out ? '#7dff4a' : '#36e6ff',
          low: out && self.oxygen < 0.4,
        },
        zone: self.inDome ? 'safe' : 'danger',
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
