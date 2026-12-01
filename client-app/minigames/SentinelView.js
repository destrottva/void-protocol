// Vue subjective de « L'Œil de la Sentinelle » : caméra aux yeux du joueur, alarme d'alerte,
// tirs de la tourelle, onde de brouillage et micro-bouclier. Rien n'est décidé ici : phases,
// touches, boucliers, arrivées et éliminations viennent du serveur.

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
  'ZQSD / flèches : bouger · Espace : sauter · E ou clic gauche : brouillage (ou micro-bouclier) · Figez-vous en phase rouge · Échap : libérer la souris';
const GREEN = '#38ff7a';
const ALERT = '#ffb02e';
const RED = '#ff2a2a';
const JAM_COLOR = '#36e6ff';
const SHIELD_COLOR = '#7de0ff';
const ALARM_PERIOD_S = 0.2;
const CHEST_HEIGHT = 1.0;
const BEAM_LIFE_S = 0.35;

export function createSentinelView({ setup, selfId, effects, readLook, players }) {
  const eye = new THREE.Vector3(setup.arena.sentinel.x, setup.arena.sentinel.y, setup.arena.sentinel.z + 3.2);
  const shieldGeometry = new THREE.SphereGeometry(0.85, 20, 14);
  const shieldMaterial = new THREE.MeshBasicMaterial({
    color: SHIELD_COLOR,
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const shields = new Map();
  const beamGeometry = new THREE.CylinderGeometry(0.07, 0.07, 1, 8, 1, true);
  beamGeometry.translate(0, 0.5, 0);
  const beamMaterial = new THREE.MeshBasicMaterial({
    color: RED,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  const beams = [];
  const up = new THREE.Vector3(0, 1, 0);
  let alarmTimer = 0;
  let hitFade = 0;
  let blockedFade = 0;
  let jamFade = 0;
  let group = null;

  function fireBeam(target) {
    if (!group) return;
    const direction = target.clone().sub(eye);
    const length = direction.length();
    if (length < 0.01) return;
    const mesh = new THREE.Mesh(beamGeometry, beamMaterial);
    mesh.position.copy(eye);
    mesh.quaternion.setFromUnitVectors(up, direction.normalize());
    mesh.scale.set(1, length, 1);
    group.add(mesh);
    beams.push({ mesh, life: BEAM_LIFE_S });
  }

  const hooks = {
    build(ctx) {
      group = ctx.group;
      for (const player of players) {
        const shield = new THREE.Mesh(shieldGeometry, shieldMaterial);
        shield.visible = false;
        ctx.group.add(shield);
        shields.set(player.id, shield);
      }
    },

    onUpdate(delta, shown, _fighters, _frame, ctx) {
      hitFade = Math.max(0, hitFade - delta);
      blockedFade = Math.max(0, blockedFade - delta);
      jamFade = Math.max(0, jamFade - delta);

      for (let i = beams.length - 1; i >= 0; i -= 1) {
        const beam = beams[i];
        beam.life -= delta;
        if (beam.life <= 0) {
          ctx.group.remove(beam.mesh);
          beams.splice(i, 1);
        } else {
          beam.mesh.scale.x = beam.mesh.scale.z = beam.life / BEAM_LIFE_S;
        }
      }

      for (const [id, shield] of shields) {
        const state = shown.get(id);
        const own = id === selfId && ctx.immersed;
        const active = Boolean(state?.alive) && (state?.shield ?? 0) > 0;
        shield.visible = active;
        if (!active) continue;
        shield.position.set(state.x, state.y + CHEST_HEIGHT, state.z);
        shield.scale.setScalar(1 + 0.05 * Math.sin(ctx.time * 30));
        shieldMaterial.opacity = own ? 0.12 : 0.32;
      }

      // Alarme stridente répétée pendant la seconde d'alerte.
      if (ctx.game?.phase === 'alert' && ctx.immersed) {
        alarmTimer -= delta;
        if (alarmTimer <= 0) {
          alarmTimer = ALARM_PERIOD_S;
          ctx.sound('sentinelAlarm', 0.55);
        }
      } else {
        alarmTimer = 0;
      }
    },

    onEvent(event, fighter, ctx) {
      const own = event.playerId === selfId && ctx.immersed;
      if (event.type === 'sentinelAlert') {
        if (ctx.immersed) ctx.shake(0.06);
      } else if (event.type === 'sentinelRed') {
        if (ctx.immersed) ctx.shake(0.1);
      } else if (event.type === 'sentinelGreen') {
        ctx.sound('sentinelGreen', 0.6);
      } else if (event.type === 'sentinelHit') {
        const state = ctx.shown.get(event.playerId);
        if (state) {
          const target = new THREE.Vector3(state.x, state.y + CHEST_HEIGHT, state.z);
          fireBeam(target);
          if (!event.blocked) {
            ctx.later(() => {
              ctx.spark(target, RED, { count: 26, size: 0.22, speed: 6, duration: 0.6 });
              effects.shockwave(target.clone().setY(0.1), RED, { radius: 2.8 });
            });
          } else {
            ctx.later(() => ctx.spark(target, SHIELD_COLOR, { count: 18, size: 0.16, speed: 4, duration: 0.4 }));
          }
        }
        ctx.sound('sentinelLaser', own ? 1 : 0.5);
        if (own) {
          if (event.blocked) blockedFade = 0.3;
          else hitFade = 0.5;
          ctx.shake(event.blocked ? 0.1 : 0.4);
        }
      } else if (event.type === 'sentinelShield') {
        ctx.sound('microShield', own ? 1 : 0.4);
      } else if (event.type === 'jam' && fighter) {
        const origin = fighter.avatar.root.position.clone().setY(CHEST_HEIGHT);
        ctx.later(() => {
          effects.shockwave(origin.clone().setY(0.1), JAM_COLOR, { radius: setup.jam.range });
          ctx.spark(origin, JAM_COLOR, { count: 24, size: 0.18, speed: 6, duration: 0.5 });
        });
        ctx.sound('jamWave', own ? 1 : 0.5);
        if (own) jamFade = 0.35;
      } else if (event.type === 'escaped') {
        const state = ctx.shown.get(event.playerId);
        if (state) {
          const position = new THREE.Vector3(state.x, state.y + 1, state.z);
          ctx.later(() => ctx.spark(position, GREEN, { count: 30, size: 0.2, speed: 5, duration: 0.8 }));
        }
      }
    },

    describe(state, ctx, self) {
      const game = state.game;
      const phase = game?.phase ?? 'green';
      const saved = Boolean(self.saved);
      const hp = self.hp ?? setup.hitPoints;
      const phaseColor = phase === 'red' ? RED : phase === 'alert' ? ALERT : GREEN;
      let label = 'FEU VERT · AVANCEZ';
      if (saved) label = `SAUVÉ · #${self.rank ?? '?'}`;
      else if (phase === 'alert') label = 'ALERTE · FIGEZ-VOUS';
      else if (phase === 'red') label = self.exposed ? 'REPÉRÉ !' : 'FEU ROUGE · NE BOUGEZ PAS';

      let tint = null;
      if (hitFade > 0) tint = { color: RED, intensity: 0.6 * (hitFade / 0.5) };
      else if (blockedFade > 0) tint = { color: SHIELD_COLOR, intensity: 0.3 };
      else if (jamFade > 0) tint = { color: JAM_COLOR, intensity: 0.25 };
      else if (phase === 'red' && !saved) tint = { color: RED, intensity: 0.12 };

      return {
        action: { label: self.cooldown > 0 || !self.shield ? 'Brouillage' : 'Micro-bouclier', cooldown: self.cooldown },
        crosshair: 'plain',
        vitals: null,
        tint,
        gauge: {
          label: `${label} · PV ${hp}/${setup.hitPoints}`,
          value: saved ? 1 : hp / setup.hitPoints,
          color: saved ? GREEN : phaseColor,
          low: !saved && (hp <= 1 || (phase === 'red' && self.exposed)),
        },
        zone: saved ? 'safe' : self.exposed ? 'danger' : 'safe',
        counter: `En jeu : ${state.players.filter((player) => player.alive && !player.saved).length} · Sauvés : ${state.players.filter((player) => player.saved).length}`,
        statusOf(player) {
          if (!player) return 'absent';
          if (player.saved) return 'saved';
          return player.alive ? 'alive' : 'out';
        },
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
