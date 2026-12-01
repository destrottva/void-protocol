// Vue subjective de « Balayage Laser » : caméra aux yeux du joueur (abaissée pendant la glissade),
// effets des lasers, des dalles électrifiées, de la glissade et des changements de phase, sons
// d'alarme. Rien n'est décidé ici : les dégâts, les phases et les dalles viennent du serveur.

import { createFpsView } from '../engine/fpsKit.js';
import * as THREE from '../engine/three.js';

const FOV = 80;
const SLIDE_FOV = 88;
const CONTROLS = Object.freeze({
  mouseAction: true,
  keyAction: true,
  canZoom: false,
  zoomSensitivity: 1,
});
const CONTROLS_HINT =
  'ZQSD / flèches : bouger · Espace : sauter (lasers bas) · E ou clic gauche : glissade (lasers hauts) · Échap : libérer la souris';
const HIT_COLOR = '#ff3030';
const ZAP_COLOR = '#fff2a0';
const WARN_COLOR = '#ff9a2a';

function tileCenter(tiles, index) {
  const ring = Math.floor(index / tiles.sectors);
  const sector = index % tiles.sectors;
  const width = (tiles.outer - tiles.inner) / tiles.rings;
  const radius = tiles.inner + (ring + 0.5) * width;
  const angle = ((sector + 0.5) * Math.PI * 2) / tiles.sectors;
  return new THREE.Vector3(Math.cos(angle) * radius, 0.1, Math.sin(angle) * radius);
}

export function createBalayageView({ setup, selfId, effects, readLook, players }) {
  const tiles = setup.arena.tiles;
  let alarmTimer = 0;
  let warnTimer = 0;

  const hooks = {
    onUpdate(delta, _shown, _fighters, _frame, ctx) {
      const { game } = ctx;
      if (!game) return;
      // L'alarme sonne en boucle tant que l'inversion de sens approche.
      if (game.alarm) {
        alarmTimer -= delta;
        if (alarmTimer <= 0) {
          alarmTimer = 0.3;
          ctx.sound('laserAlarm', 0.7);
        }
      } else {
        alarmTimer = 0;
      }
      // Les dalles en alerte émettent un bip régulier.
      if (game.tiles.includes('w')) {
        warnTimer -= delta;
        if (warnTimer <= 0) {
          warnTimer = 0.22;
          ctx.sound('tilesWarn', 0.35);
        }
      } else {
        warnTimer = 0;
      }
    },

    blink: (_id, state, ctx) => Boolean(state?.invulnerable) && Math.sin(ctx.time * 30) < -0.1,

    onEvent(event, fighter, ctx) {
      const own = event.playerId === selfId && ctx.immersed;
      if (event.type === 'slide' && fighter) {
        const position = fighter.avatar.root.position.clone();
        ctx.later(() =>
          ctx.spark(position.setY(position.y + 0.1), '#9ff6ff', {
            count: 22,
            size: 0.14,
            speed: 3.5,
            duration: 0.5,
          }),
        );
        ctx.sound('slide', own ? 1 : 0.45);
      } else if (event.type === 'laserHit') {
        const state = ctx.shown.get(event.playerId);
        if (state) {
          const position = new THREE.Vector3(state.x, state.y + 1, state.z);
          ctx.later(() => {
            ctx.spark(position, event.source === 'floor' ? ZAP_COLOR : HIT_COLOR, {
              count: 36,
              size: 0.18,
              speed: 5,
              duration: 0.6,
            });
            effects.shockwave(position.clone().setY(0.1), HIT_COLOR, { radius: 1.6 });
          });
        }
        ctx.sound('laserHit', own ? 1 : 0.5);
        if (own) ctx.shake(0.22);
      } else if (event.type === 'laserPhase') {
        ctx.sound('laserPhase', 0.9);
        ctx.shake(0.05);
      } else if (event.type === 'laserAlarm') {
        alarmTimer = 0;
      } else if (event.type === 'tilesWarn') {
        for (const index of event.tiles) {
          const position = tileCenter(tiles, index);
          ctx.later(() => ctx.spark(position, WARN_COLOR, { count: 6, size: 0.14, speed: 1.5, duration: 0.5 }));
        }
      } else if (event.type === 'tilesZap') {
        ctx.sound('tilesZap', 0.8);
        for (const index of event.tiles) {
          const position = tileCenter(tiles, index);
          ctx.later(() => {
            ctx.spark(position, ZAP_COLOR, { count: 18, size: 0.2, speed: 5, duration: 0.5 });
            effects.lightning(position, 0, ZAP_COLOR);
          });
        }
      }
    },

    describe(state, ctx, self) {
      const game = state.game;
      const phase = game?.phase ?? 0;
      let label = `Phase ${phase}`;
      if (!game?.active) label = 'Préparez-vous';
      else if (game.alarm) label = 'ALARME : le sens va s’inverser !';
      else if (game.tiles.includes('w')) label = 'Dalles sous tension !';
      return {
        action: { label: 'Glissade', cooldown: self.cooldown },
        duel: {
          hp: self.hp,
          maxHp: setup.hitPoints,
          charge: 0,
          own: null,
          captured: null,
          invulnerable: self.invulnerable,
        },
        gauge: game?.active
          ? {
              label,
              value: Math.max(0, Math.min(1, game.phaseLeftMs / setup.phaseMs)),
              color: game.alarm ? '#ff3b30' : '#36e6ff',
              low: Boolean(game.alarm),
            }
          : null,
      };
    },
  };

  return createFpsView({
    setup,
    selfId,
    effects,
    readLook,
    players,
    fov: (self) => (self?.sliding ? SLIDE_FOV : FOV),
    eyeHeight: (self) => (self?.sliding || self?.crouched ? setup.crouchedEye : setup.eyeHeight),
    controls: CONTROLS,
    controlsHint: CONTROLS_HINT,
    hooks,
  });
}
