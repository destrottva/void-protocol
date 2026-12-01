// Gestionnaire central côté client : charge la scène du mini-jeu, affiche les avatars
// et interpole les états reçus du serveur.
//
// Contrat d'un module de mini-jeu :
//   { id, controlsHint, createScene(setup, { players }), createView? }
// `players` vaut [{ id, name, color }], les joueurs du salon au chargement de la manche.
// createScene renvoie { group, update(delta, time, game), isOverGround(x, z) }. `game` est
// l'état propre au mini-jeu (game:state.game), ou null. Facultatifs : viewpoints (cadrages
// de la caméra), setPrep(prep), hud(game) (objectif du HUD), setDebug(enabled),
// handleEvent(event) (réaction du décor à un game:event) et dispose() (ressources non
// attachées à la scène, libérées au déchargement).
// Facultatifs sur le module : pushStyle ('electric') et hitbox
// { radius, height, crouchedHeight? }, cylindre affiché en mode debug.
//
// createView est réservé aux mini-jeux en vue subjective. Il reçoit
// { setup, selfId, effects, readLook, players } et renvoie :
//   { group, role, controls, blindDuringPrep, controlsHint,
//     pushState(state), update(delta, shown, fighters, frame), driveCamera(camera, delta),
//     handleEvent(event, fighter), isFollowable(player), describeHud(state, prep) }
// `frame` vaut { from, to, alpha, time } : les deux états qui encadrent l'image affichée.
// Facultatif : charge, de 0 à 1, la charge en cours du joueur local (son continu).

import { createSnapshotBuffer } from '../core/snapshots.js';
import { createAvatar } from '../engine/avatar.js';
import { disposeObject } from '../engine/dispose.js';
import { createEffects } from '../engine/effects.js';
import * as THREE from '../engine/three.js';
import balayageLaser from './BalayageLaser.js';
import hangarEscape from './HangarEscape.js';
import ghostProtocol from './GhostProtocol.js';
import holographicProtocols from './HolographicProtocols.js';
import meteorRain from './MeteorRain.js';
import noyauInstable from './NoyauInstable.js';
import orbitalBombardment from './OrbitalBombardment.js';
import sentinelEye from './SentinelEye.js';
import zeroGravity from './ZeroGravity.js';
import zoneQuarantaine from './ZoneQuarantaine.js';

// Tous les mini-jeux que le client sait afficher : le serveur décide de ce qui est joué.
const MINI_GAMES = new Map(
  [
    holographicProtocols,
    hangarEscape,
    orbitalBombardment,
    noyauInstable,
    balayageLaser,
    zoneQuarantaine,
    ghostProtocol,
    sentinelEye,
    zeroGravity,
    meteorRain,
  ].map((game) => [game.id, game]),
);
const HITBOX_COLOR = '#39ff14';
// Cylindre de collision d'un avatar quand le mini-jeu n'en précise pas.
const DEFAULT_HITBOX = Object.freeze({ radius: 0.55, height: 1.8 });

// Vitesses de lissage (par seconde) de l'orientation et de l'allure de marche.
const TURN_RATE = 14;
const SPEED_RATE = 12;

function lerpAngle(from, to, alpha) {
  const difference = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + difference * alpha;
}

const smoothing = (rate, delta) => 1 - Math.exp(-rate * delta);

// HUD d'un mini-jeu en vue plongeante.
function describeClassicHud(state, selfId) {
  const self = state.players.find((player) => player.id === selfId);
  return {
    counter: `En vie : ${state.players.filter((player) => player.alive).length}`,
    statusOf(player) {
      if (!player) return 'absent';
      return player.alive ? 'alive' : 'out';
    },
    action: { label: 'Poussée', cooldown: self?.cooldown ?? 0 },
    role: null,
    spectatorTitle: 'SPECTATEUR',
    immersed: false,
    crosshair: null,
    zoomed: false,
    briefing: null,
  };
}

// readLook() : regard du joueur en vue subjective.
export function createGameManager(stage, { readLook }) {
  const effects = createEffects(stage.world);
  const fighters = new Map();
  // États interpolés de l'image affichée, par joueur.
  const shown = new Map();
  const snapshots = createSnapshotBuffer();
  let scene = null;
  let module = null;
  let view = null;
  let selfId = null;
  let viewTime = null;
  let time = 0;
  let debug = false;

  stage.setTargetLocator((playerId) => fighters.get(playerId)?.avatar.root.position ?? null);

  function unload() {
    effects.clear();
    for (const { avatar } of fighters.values()) avatar.dispose();
    fighters.clear();
    shown.clear();
    if (view) disposeObject(view.group);
    if (scene) {
      disposeObject(scene.group);
      scene.dispose?.();
    }
    stage.setViewDriver(null);
    stage.setViewpoints(null);
    scene = null;
    module = null;
    view = null;
    viewTime = null;
    snapshots.clear();
  }

  // Place un avatar entre les deux états encadrant l'image affichée.
  function moveFighter(playerId, fighter, from, to, alpha, delta) {
    const { avatar } = fighter;
    const { position } = avatar.root;
    // Seul le mouvement horizontal est prolongé au-delà du dernier état.
    const bounded = Math.min(alpha, 1);
    const x = THREE.MathUtils.lerp(from.x, to.x, alpha);
    const y = THREE.MathUtils.lerp(from.y, to.y, bounded);
    const z = THREE.MathUtils.lerp(from.z, to.z, alpha);
    const heading = lerpAngle(from.ry, to.ry, bounded);
    // Les valeurs qui ne s'interpolent pas viennent de l'état le plus proche.
    const nearest = bounded < 0.5 ? from : to;

    let speed = 0;
    if (fighter.facing === null) {
      fighter.facing = heading;
    } else {
      fighter.facing = lerpAngle(fighter.facing, heading, smoothing(TURN_RATE, delta));
      if (delta > 0) speed = Math.hypot(x - position.x, z - position.z) / delta;
    }
    fighter.speed += (speed - fighter.speed) * smoothing(SPEED_RATE, delta);

    avatar.setTransform(x, y, z, fighter.facing);
    const overGround = y > -0.1 && scene.isOverGround(x, z);
    avatar.animate(delta, fighter.speed, to.grounded, overGround, time, {
      crouched: nearest.crouched === true,
      stunned: (to.stun ?? 0) > 0,
    });
    if (fighter.hitbox) shapeHitbox(fighter.hitbox, nearest.crouched === true);
    shown.set(playerId, {
      ...nearest,
      x,
      y,
      z,
      ry: heading,
      pitch: THREE.MathUtils.lerp(from.pitch ?? 0, to.pitch ?? 0, bounded),
    });
  }

  // Cylindre de collision, abaissé avec le joueur accroupi.
  function shapeHitbox(hitbox, crouched) {
    const { height, crouchedHeight = height } = module.hitbox ?? DEFAULT_HITBOX;
    const current = crouched ? crouchedHeight : height;
    hitbox.scale.y = current / height;
    hitbox.position.y = current / 2;
  }

  // Cylindre de collision d'un avatar, visible en mode debug.
  function setHitbox(fighter, visible) {
    if (visible && !fighter.hitbox) {
      const { radius, height } = module.hitbox ?? DEFAULT_HITBOX;
      fighter.hitbox = new THREE.Mesh(
        new THREE.CylinderGeometry(radius, radius, height, 20, 1, true),
        new THREE.MeshBasicMaterial({ color: HITBOX_COLOR, wireframe: true, toneMapped: false }),
      );
      fighter.hitbox.position.y = height / 2;
      fighter.avatar.root.add(fighter.hitbox);
    }
    if (fighter.hitbox) fighter.hitbox.visible = visible;
  }

  return {
    // null pour un mini-jeu en vue plongeante.
    get view() {
      return view;
    },

    // Date de la manche affichée à l'écran, ou null.
    get viewTime() {
      return viewTime;
    },

    get controlsHint() {
      return view?.controlsHint ?? module?.controlsHint ?? '';
    },

    // Infos d'objectif du HUD (forme cible, décompte), ou null.
    hudInfo(state) {
      return scene?.hud?.(state?.game ?? null) ?? null;
    },

    // Mode debug : indices et zones d'appui de la scène, cylindres de collision.
    setDebug(enabled) {
      debug = enabled;
      scene?.setDebug?.(enabled);
      for (const fighter of fighters.values()) setHitbox(fighter, enabled);
    },

    load({ gameId, setup, players, selfId: playerId }) {
      unload();
      selfId = playerId;
      module = MINI_GAMES.get(gameId);
      if (!module) throw new Error(`Mini-jeu inconnu côté client : ${gameId}`);
      scene = module.createScene(setup, { players });
      stage.world.add(scene.group);
      stage.setViewpoints(scene.viewpoints ?? null);

      for (const player of players) {
        const avatar = createAvatar({
          color: player.color,
          name: player.name,
          isSelf: player.id === selfId,
        });
        avatar.root.visible = false;
        stage.world.add(avatar.root);
        // heading : orientation reçue du serveur ; facing : orientation affichée.
        fighters.set(player.id, {
          avatar,
          color: player.color,
          heading: 0,
          facing: null,
          speed: 0,
          hitbox: null,
        });
      }

      view = module.createView?.({ setup, selfId, effects, readLook, players }) ?? null;
      if (view) {
        stage.world.add(view.group);
        stage.setViewDriver(view.driveCamera);
      }
      this.setDebug(debug);
    },

    setPrep(prep) {
      scene?.setPrep?.(prep);
    },

    pushState(state) {
      if (!scene) return;
      snapshots.push(state, performance.now());
      view?.pushState(state);

      for (const player of state.players) {
        const fighter = fighters.get(player.id);
        if (!fighter) continue;
        fighter.heading = player.ry;
        fighter.avatar.root.visible = player.alive;
      }
    },

    handleEvent(event) {
      const fighter = fighters.get(event.playerId);
      view?.handleEvent(event, fighter);
      scene?.handleEvent?.(event);
      if (!fighter) return;
      const { position } = fighter.avatar.root;
      if (event.type === 'push') {
        effects.pushWave(position, fighter.heading, fighter.color);
        if (module.pushStyle === 'electric') {
          effects.lightning(position, fighter.heading, '#9ff6ff');
          effects.shockwave(position, fighter.color);
        }
      } else if (event.type === 'stun') {
        effects.sparks(position, '#fff6a0');
      } else if (event.type === 'eliminated') {
        effects.burst(position.clone().add(new THREE.Vector3(0, 1, 0)), fighter.color);
        fighter.avatar.root.visible = false;
      }
    },

    // Un spectateur peut-il suivre ce joueur ?
    isFollowable(player) {
      return view ? view.isFollowable(player) : player.alive;
    },

    // Informations du HUD propres au mini-jeu.
    describeHud(state, prep) {
      return view ? view.describeHud(state, prep) : describeClassicHud(state, selfId);
    },

    // frameTime : horodatage de l'image, sur la même base que performance.now().
    update(delta, frameTime) {
      time += delta;
      effects.update(delta);
      if (!scene) return;
      const frame = snapshots.sample(frameTime);
      scene.update(delta, time, frame?.to.game ?? null);
      if (!frame) return;

      const { from, to, alpha } = frame;
      viewTime = frame.time;
      for (const [playerId, fighter] of fighters) {
        const target = to.players.get(playerId);
        if (!target) continue;
        moveFighter(playerId, fighter, from.players.get(playerId) ?? target, target, alpha, delta);
      }
      view?.update(delta, shown, fighters, frame);
    },

    unload,
  };
}
