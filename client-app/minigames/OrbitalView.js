// Vue subjective de « Bombardement Orbital » : caméra aux yeux du joueur, orbes en main,
// boucliers, orbes en vol, effets et informations du HUD. Rien n'est décidé ici : tout
// découle des états et des événements du serveur.

import { createDotTexture } from '../engine/effects.js';
import * as THREE from '../engine/three.js';
import { createFlyingOrbs, createHandOrb, createHealthBars, createShields } from './OrbitalOrbs.js';

const FOV = 75;
// Vitesse de lissage (par seconde) de la focale à l'entrée en vue subjective.
const FOV_RATE = 10;
// Les effets ponctuels attendent le retard de l'affichage (voir core/snapshots.js).
const EFFECT_DELAY_S = 0.1;
// Hauteur du torse, où éclate un tir qui touche.
const CHEST_HEIGHT = 1.1;
// Sous cette distance des yeux, les éclats rétrécissent, jusqu'à cette fraction.
const NEAR_DISTANCE = 12;
const NEAR_SCALE = 0.35;
// Alerte d'orbe : horizon et pas d'échantillonnage de la trajectoire, zone dangereuse autour du joueur.
const ALERT_HORIZON_S = 1.2;
const ALERT_STEP_S = 0.05;
const ALERT_RADIUS = 1.3;
const ALERT_HEIGHT = 1.4;
const BODY_CENTER = 0.9;
const NEUTRAL_COLOR = '#7f8cad';
const PARRY_COLOR = '#6ff4ff';

const CONTROLS_HINT =
  'ZQSD / flèches : bouger · Espace : sauter · Clic gauche (maintenir) : charger et lancer · Clic droit ou E : bouclier · Échap : libérer la souris';

// Commandes de la vue (voir core/input.js).
const CONTROLS = Object.freeze({
  mouseAction: true,
  keyAction: false,
  canZoom: false,
  zoomSensitivity: 1,
  shield: true,
});

// players : [{ id, name, color }] des joueurs de la manche.
export function createOrbitalView({ setup, selfId, effects, readLook, players }) {
  const info = new Map(players.map((player) => [player.id, player]));
  const colorOf = (id) => info.get(id)?.color ?? NEUTRAL_COLOR;
  const nameOf = (id) => info.get(id)?.name ?? 'Inconnu';
  const owners = setup.platforms.map((platform) => platform.owner);
  // L'orbe d'un joueur porte le numéro de sa plateforme.
  const selfIndex = owners.indexOf(selfId);

  const group = new THREE.Group();
  // Texture modèle des halos : chaque halo en reçoit une copie, libérée avec lui.
  const dot = createDotTexture();
  const orbs = createFlyingOrbs({ radius: setup.orb.radius, dot });
  const shields = createShields(setup.shield, owners, colorOf);
  const bars = createHealthBars(setup.hitPoints, owners);
  const rightHand = createHandOrb(dot, 'right', colorOf(selfId));
  const leftHand = createHandOrb(dot, 'left', colorOf(selfId));
  group.add(orbs.group, shields.group, bars.group, rightHand.group, leftHand.group);

  // immersed : le joueur local est en jeu et voit par les yeux de son avatar.
  let immersed = false;
  let latestSelf = null;
  let latestGame = null;
  let shownSelf = null;
  let shownPlayers = new Map();
  let alive = new Set();
  let time = 0;
  let delayed = [];
  // Dernier lanceur de chaque orbe, pour la couleur de ses impacts.
  const throwers = new Map();
  // Alerte sonore : numéros des orbes déjà signalées pendant leur vol, et sons en attente.
  const warned = new Set();
  let sounds = [];

  // Vrai quand l'orbe, sur sa trajectoire des prochaines secondes, passe sur le joueur local.
  function threatens(orb, self) {
    for (let t = 0; t <= ALERT_HORIZON_S; t += ALERT_STEP_S) {
      const x = orb.x + orb.vx * t;
      const y = orb.y + orb.vy * t - (setup.orb.gravity * t * t) / 2;
      const z = orb.z + orb.vz * t;
      const dy = y - (self.y + BODY_CENTER);
      if (Math.hypot(x - self.x, z - self.z) < ALERT_RADIUS && Math.abs(dy) < ALERT_HEIGHT) return true;
    }
    return false;
  }

  // Une seule alerte par orbe adverse dirigée vers le joueur, assez tôt pour lever le bouclier.
  function warnOfOrbs(game) {
    const flying = new Set();
    for (const orb of game?.orbs ?? []) {
      if (orb.state !== 'flying') continue;
      flying.add(orb.id);
      if (warned.has(orb.id) || orb.thrower === selfId) continue;
      if (!latestSelf?.alive || !threatens(orb, latestSelf)) continue;
      warned.add(orb.id);
      sounds.push({ name: 'orbWarning', volume: orb.super ? 1 : 0.85 });
    }
    for (const id of warned) if (!flying.has(id)) warned.delete(id);
  }

  function later(run) {
    delayed.push({ at: time + EFFECT_DELAY_S, run });
  }

  // Des éclats ronds, d'autant plus petits qu'ils naissent près des yeux du joueur : ils ne
  // bouchent pas la vue.
  function spark(position, color, options) {
    let { size } = options;
    if (immersed && shownSelf) {
      const distance = Math.hypot(
        position.x - shownSelf.x,
        position.y - shownSelf.y - setup.eyeHeight,
        position.z - shownSelf.z,
      );
      size *= THREE.MathUtils.clamp(distance / NEAR_DISTANCE, NEAR_SCALE, 1);
    }
    effects.burst(position, color, { ...options, size, soft: true });
  }

  // Centre d'un muret dans le repère de l'arène.
  function coverPosition(cover) {
    const platform = setup.platforms[cover.platform];
    const radius = latestGame?.radius ?? setup.radius;
    const x = (cover.x0 + cover.x1) / 2;
    const z = (cover.z0 + cover.z1) / 2;
    const cos = Math.cos(platform.angle);
    const sin = Math.sin(platform.angle);
    return new THREE.Vector3(
      Math.sin(platform.angle) * radius + x * cos + z * sin,
      (cover.y0 + cover.y1) / 2,
      Math.cos(platform.angle) * radius + z * cos - x * sin,
    );
  }

  function burstCover(index, destroyed) {
    const cover = setup.covers[index];
    if (!cover) return;
    const position = coverPosition(cover);
    const color = colorOf(owners[cover.platform]);
    later(() =>
      spark(position, color, {
        count: destroyed ? 80 : 24,
        size: destroyed ? 0.3 : 0.22,
        speed: destroyed ? 8 : 4,
        duration: destroyed ? 1 : 0.5,
      }),
    );
  }

  function showImpact(event) {
    if (event.surface === 'void') return;
    const position = new THREE.Vector3(event.x, event.y, event.z);
    const color = colorOf(throwers.get(event.orbId) ?? owners[event.orbId]);
    later(() => {
      spark(position, color, { count: 30, size: 0.24, speed: 5, duration: 0.55 });
      if (event.surface === 'platform') effects.shockwave(position, color, { radius: 1.4 });
    });
  }

  function showHit(event) {
    // Touché soi-même, le flash du HUD suffit : des particules boucheraient la vue.
    if (immersed && event.playerId === selfId) return;
    later(() => {
      const state = shownPlayers.get(event.playerId);
      if (!state) return;
      spark(new THREE.Vector3(state.x, state.y + CHEST_HEIGHT, state.z), colorOf(event.by), {
        count: event.super ? 70 : 36,
        size: 0.26,
        speed: event.super ? 9 : 6,
        duration: 0.7,
      });
    });
  }

  function showParry(event) {
    const position = new THREE.Vector3(event.x, event.y, event.z);
    // Sa propre parade éclate au ras des yeux : moins d'éclats.
    const own = immersed && event.playerId === selfId;
    const size = 0.26;
    later(() => {
      if (event.perfect) {
        spark(position, PARRY_COLOR, { count: own ? 30 : 70, size, speed: 7, duration: 0.6 });
        spark(position, '#ffffff', { count: own ? 12 : 30, size, speed: 4, duration: 0.4 });
      } else {
        spark(position, colorOf(event.playerId), {
          count: own ? 16 : 34,
          size,
          speed: 5,
          duration: 0.5,
        });
      }
    });
  }

  return {
    group,
    role: null,
    controls: CONTROLS,
    blindDuringPrep: false,
    controlsHint: CONTROLS_HINT,

    // Charge en cours du joueur local, de 0 à 1 (son de charge).
    get charge() {
      return immersed && latestSelf ? latestSelf.charge : 0;
    },

    // state : dernier message game:state.
    pushState(state) {
      latestGame = state.game ?? null;
      latestSelf = state.players.find((player) => player.id === selfId) ?? null;
      immersed = Boolean(latestSelf?.alive);
      alive = new Set(state.players.filter((player) => player.alive).map((player) => player.id));
      warnOfOrbs(latestGame);
    },

    // Sons en attente depuis le dernier appel : [{ name, volume }].
    drainSounds() {
      const pending = sounds;
      sounds = [];
      return pending;
    },

    // shown : états interpolés de l'image affichée ; fighters : avatars par joueur ;
    // frame : les deux états qui encadrent l'image ({ from, to, alpha, time }).
    update(delta, shown, fighters, frame) {
      time += delta;
      shownPlayers = shown;
      shownSelf = shown.get(selfId) ?? null;

      for (const [id, { avatar }] of fighters) {
        const own = immersed && id === selfId;
        const blink = shown.get(id)?.invulnerable && Math.sin(time * 28) < -0.2;
        avatar.setNameplate({ visible: !own, occluded: false, scale: immersed ? 0.75 : 1 });
        avatar.setGroundRing(!own);
        avatar.root.visible = alive.has(id) && !own && !blink;
      }

      bars.update(shown, alive, immersed ? selfId : null);
      shields.update(
        time,
        shown,
        alive,
        immersed ? { id: selfId, state: latestSelf, look: readLook() } : null,
      );
      const viewer =
        immersed && shownSelf
          ? {
              id: selfId,
              eye: new THREE.Vector3(shownSelf.x, shownSelf.y + setup.eyeHeight, shownSelf.z),
              yaw: readLook().yaw,
            }
          : null;
      orbs.update(delta, time, frame, colorOf, viewer);

      const captured = latestSelf?.capturedFrom ?? null;
      const charge = latestSelf?.charge ?? 0;
      rightHand.update(delta, time, {
        visible: immersed,
        present: Boolean(latestSelf?.ownOrb),
        // L'orbe capturée part en premier : elle seule se charge.
        charge: captured ? 0 : charge,
        color: colorOf(selfId),
      });
      leftHand.update(delta, time, {
        visible: immersed,
        present: captured !== null,
        charge,
        color: colorOf(captured),
      });

      const due = delayed.filter((effect) => effect.at <= time);
      delayed = delayed.filter((effect) => effect.at > time);
      for (const effect of due) effect.run();
    },

    // La position suit l'affichage interpolé ; le regard répond sans délai à la souris.
    driveCamera(camera, delta) {
      if (!shownSelf) return;
      const look = readLook();
      camera.position.set(shownSelf.x, shownSelf.y + setup.eyeHeight, shownSelf.z);
      camera.rotation.set(look.pitch, look.yaw, 0, 'YXZ');

      let fov = camera.fov + (FOV - camera.fov) * (1 - Math.exp(-FOV_RATE * delta));
      if (Math.abs(FOV - fov) < 0.05) fov = FOV;
      if (fov !== camera.fov) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
      rightHand.place(camera);
      leftHand.place(camera);
    },

    handleEvent(event, fighter) {
      if (event.type === 'orbThrow') {
        throwers.set(event.orbId, event.playerId);
        if (immersed && event.playerId === selfId) {
          (event.orbId === selfIndex ? rightHand : leftHand).recoil();
        }
      } else if (event.type === 'coverHit') {
        burstCover(event.index, event.hp === 0);
      } else if (event.type === 'orbImpact') {
        showImpact(event);
      } else if (event.type === 'orbHit') {
        showHit(event);
      } else if (event.type === 'parry') {
        showParry(event);
      } else if (event.type === 'eliminated' && fighter) {
        alive.delete(event.playerId);
      }
    },

    isFollowable: (player) => player.alive,

    describeHud(state) {
      const self = state.players.find((player) => player.id === selfId);
      let duel = null;
      if (immersed && self) {
        const captor = state.players.find((player) => player.capturedFrom === selfId);
        let status = 'Retour…';
        if (self.ownOrb) status = 'En main';
        else if (captor) status = `Capturée par ${nameOf(captor.id)}`;
        else if (state.game?.orbs.some((orb) => orb.id === selfIndex)) status = 'En vol';
        duel = {
          hp: self.hp,
          maxHp: setup.hitPoints,
          charge: self.charge,
          own: { held: self.ownOrb, color: colorOf(selfId), status },
          captured: self.capturedFrom
            ? { name: nameOf(self.capturedFrom), color: colorOf(self.capturedFrom) }
            : null,
          invulnerable: self.invulnerable,
        };
      }
      let spectatorTitle = 'SPECTATEUR';
      if (self && !self.alive) spectatorTitle = 'ÉLIMINÉ';

      return {
        counter: `En vie : ${state.players.filter((player) => player.alive).length}`,
        statusOf(player) {
          if (!player) return 'absent';
          return player.alive ? 'alive' : 'out';
        },
        action: duel ? { label: 'Bouclier', cooldown: self.cooldown } : null,
        role: null,
        spectatorTitle,
        immersed,
        crosshair: immersed ? 'orbital' : null,
        zoomed: false,
        vitals: null,
        briefing: null,
        duel,
      };
    },
  };
}
