// Vue subjective de « Pluie de Météores » : caméra aux yeux du joueur, sifflement des météores,
// secousses à l'impact, bulle déflectrice. Rien n'est décidé ici : cercles, impacts, plaques et
// éliminations viennent du serveur.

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
  'ZQSD / flèches : bouger · Espace : sauter · E ou clic gauche : bulle déflectrice · Fuyez les cercles rouges · Échap : libérer la souris';
const BUBBLE_COLOR = '#7de0ff';
const BLAST_COLOR = '#ff7a3a';
const ALERT_COLOR = '#ff2a2a';
const CHEST_HEIGHT = 1.0;
// Au-delà de cette distance, un impact ne secoue plus la caméra.
const SHAKE_RANGE = 40;
const BEEP_SLOW_S = 0.45;
const BEEP_FAST_S = 0.1;

export function createMeteorView({ setup, selfId, effects, readLook, players }) {
  const bubbleGeometry = new THREE.SphereGeometry(setup.bubble.radius * 0.5, 24, 16);
  const bubbleMaterial = new THREE.MeshBasicMaterial({
    color: BUBBLE_COLOR,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const bubbles = new Map();
  let beepTimer = 0;
  let wasThreatened = false;

  // Distance entre le joueur local et le centre du cercle d'alerte le plus menaçant, ou null.
  function threat(game, self) {
    let worst = null;
    for (const meteor of game?.meteors ?? []) {
      const distance = Math.hypot(self.x - meteor.x, self.z - meteor.z);
      if (distance < meteor.radius && (worst === null || meteor.leftMs < worst.leftMs)) worst = meteor;
    }
    return worst;
  }

  const hooks = {
    build(ctx) {
      for (const player of players) {
        const bubble = new THREE.Mesh(bubbleGeometry, bubbleMaterial);
        bubble.visible = false;
        ctx.group.add(bubble);
        bubbles.set(player.id, bubble);
      }
    },

    onUpdate(delta, shown, _fighters, _frame, ctx) {
      for (const [id, bubble] of bubbles) {
        const state = shown.get(id);
        const own = id === selfId && ctx.immersed;
        const active = Boolean(state?.alive) && (state?.bubble ?? 0) > 0;
        bubble.visible = active;
        if (!active) continue;
        bubble.position.set(state.x, state.y + CHEST_HEIGHT, state.z);
        // La bulle se dissipe en fin de durée, et reste discrète pour son propriétaire.
        bubble.scale.setScalar(1 + 0.04 * Math.sin(ctx.time * 20));
        bubbleMaterial.opacity = (own ? 0.12 : 0.3) * Math.min(1, state.bubble * 2);
      }

      const self = ctx.self;
      const danger = ctx.immersed && self ? threat(ctx.game, self) : null;
      if (!danger) {
        beepTimer = 0;
        return;
      }
      // Le bip du cercle s'accélère jusqu'à l'impact.
      beepTimer -= delta;
      if (beepTimer <= 0) {
        const urgency = 1 - Math.min(1, danger.leftMs / setup.warnMs);
        beepTimer = BEEP_SLOW_S + (BEEP_FAST_S - BEEP_SLOW_S) * urgency;
        ctx.sound('meteorBeep', 0.4 + urgency * 0.5);
      }
    },

    onState(_state, ctx) {
      const self = ctx.self;
      if (!self || !ctx.immersed) return;
      const threatened = threat(ctx.game, self) !== null;
      if (threatened && !wasThreatened) ctx.sound('meteorAlert', 0.7);
      wasThreatened = threatened;
    },

    onEvent(event, fighter, ctx) {
      if (event.type === 'meteorWarn') {
        // Sifflement descendant, plus fort quand le cercle est près du joueur.
        const near = ctx.shownSelf
          ? 1 - Math.min(1, Math.hypot(ctx.shownSelf.x - event.x, ctx.shownSelf.z - event.z) / 40)
          : 0.5;
        ctx.sound('meteorWhistle', 0.35 + near * 0.65);
      } else if (event.type === 'meteorImpact') {
        const center = new THREE.Vector3(event.x, 0.2, event.z);
        const distance = ctx.shownSelf
          ? Math.hypot(ctx.shownSelf.x - event.x, ctx.shownSelf.z - event.z)
          : SHAKE_RANGE;
        const closeness = 1 - Math.min(1, distance / SHAKE_RANGE);
        ctx.later(() => {
          effects.shockwave(center, BLAST_COLOR, { radius: event.radius * 1.4 });
          ctx.spark(center.clone().setY(0.6), '#ffd08a', {
            count: 40,
            size: 0.3,
            speed: 9,
            duration: 0.8,
          });
          ctx.spark(center.clone().setY(1.2), BLAST_COLOR, {
            count: 30,
            size: 0.4,
            speed: 6,
            duration: 1,
          });
        });
        ctx.sound('meteorImpact', 0.3 + closeness * 0.7);
        if (ctx.immersed) ctx.shake(0.05 + closeness * 0.55);
      } else if (event.type === 'bubble' && fighter) {
        const own = event.playerId === selfId && ctx.immersed;
        const origin = fighter.avatar.root.position.clone().setY(CHEST_HEIGHT);
        ctx.later(() => {
          effects.shockwave(origin.clone().setY(0.1), BUBBLE_COLOR, { radius: setup.bubble.radius });
          ctx.spark(origin, BUBBLE_COLOR, { count: 26, size: 0.16, speed: 5, duration: 0.5 });
        });
        ctx.sound('bubble', own ? 1 : 0.5);
        if (own) ctx.shake(0.08);
      }
    },

    describe(state, ctx, self) {
      const game = state.game;
      const danger = threat(game, self);
      const urgency = danger ? 1 - Math.min(1, danger.leftMs / setup.warnMs) : 0;
      return {
        action: { label: 'Bulle déflectrice', cooldown: self.cooldown },
        // Halo rouge dans un cercle d'alerte, d'autant plus fort que l'impact approche.
        tint: danger ? { color: ALERT_COLOR, intensity: 0.2 + urgency * 0.55 } : null,
        gauge: {
          label: danger ? 'DANGER · QUITTEZ LE CERCLE' : `Intensité ${(game?.level ?? 0) + 1}`,
          value: danger ? urgency : Math.min(1, ((game?.level ?? 0) + 1) / 8),
          color: danger ? ALERT_COLOR : '#ffb04a',
          low: Boolean(danger),
        },
        zone: danger ? 'danger' : 'safe',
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
