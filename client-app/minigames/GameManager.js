// Gestionnaire central côté client : charge la scène du mini-jeu, affiche les avatars
// et interpole les états reçus du serveur.
//
// Contrat d'un module de mini-jeu :
//   { id, controlsHint, createScene(setup) -> { group, update(delta, time), isOverGround(x, z) } }

import { createSnapshotBuffer } from '../core/snapshots.js';
import { createAvatar } from '../engine/avatar.js';
import { disposeObject } from '../engine/dispose.js';
import { createEffects } from '../engine/effects.js';
import * as THREE from '../engine/three.js';
import testArena from './TestArena.js';

const MINI_GAMES = new Map([testArena].map((game) => [game.id, game]));

// Vitesses de lissage (par seconde) de l'orientation et de l'allure de marche.
const TURN_RATE = 14;
const SPEED_RATE = 12;

function lerpAngle(from, to, alpha) {
  const difference = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + difference * alpha;
}

const smoothing = (rate, delta) => 1 - Math.exp(-rate * delta);

export function createGameManager(stage) {
  const effects = createEffects(stage.world);
  const fighters = new Map();
  const snapshots = createSnapshotBuffer();
  let scene = null;
  let module = null;
  let time = 0;

  stage.setTargetLocator((playerId) => fighters.get(playerId)?.avatar.root.position ?? null);

  function unload() {
    effects.clear();
    for (const { avatar } of fighters.values()) avatar.dispose();
    fighters.clear();
    if (scene) disposeObject(scene.group);
    scene = null;
    module = null;
    snapshots.clear();
  }

  // Place un avatar entre les deux états encadrant l'image affichée.
  function moveFighter(fighter, from, to, alpha, delta) {
    const { avatar } = fighter;
    const { position } = avatar.root;
    // Seul le mouvement horizontal est prolongé au-delà du dernier état.
    const bounded = Math.min(alpha, 1);
    const x = THREE.MathUtils.lerp(from.x, to.x, alpha);
    const y = THREE.MathUtils.lerp(from.y, to.y, bounded);
    const z = THREE.MathUtils.lerp(from.z, to.z, alpha);
    const heading = lerpAngle(from.ry, to.ry, bounded);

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
    avatar.animate(delta, fighter.speed, to.grounded, overGround, time);
  }

  return {
    get controlsHint() {
      return module?.controlsHint ?? '';
    },

    load({ gameId, setup, players, selfId }) {
      unload();
      module = MINI_GAMES.get(gameId);
      if (!module) throw new Error(`Mini-jeu inconnu côté client : ${gameId}`);
      scene = module.createScene(setup);
      stage.world.add(scene.group);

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
        });
      }
    },

    pushState(state) {
      if (!scene) return;
      snapshots.push(state, performance.now());

      for (const player of state.players) {
        const fighter = fighters.get(player.id);
        if (!fighter) continue;
        fighter.heading = player.ry;
        fighter.avatar.root.visible = player.alive;
      }
    },

    handleEvent(event) {
      const fighter = fighters.get(event.playerId);
      if (!fighter) return;
      const { position } = fighter.avatar.root;
      if (event.type === 'push') {
        effects.pushWave(position, fighter.heading, fighter.color);
      } else if (event.type === 'eliminated') {
        effects.burst(position.clone().add(new THREE.Vector3(0, 1, 0)), fighter.color);
        fighter.avatar.root.visible = false;
      }
    },

    // frameTime : horodatage de l'image, sur la même base que performance.now().
    update(delta, frameTime) {
      time += delta;
      effects.update(delta);
      if (!scene) return;
      scene.update(delta, time);
      const frame = snapshots.sample(frameTime);
      if (!frame) return;

      const { from, to, alpha } = frame;
      for (const [playerId, fighter] of fighters) {
        const target = to.players.get(playerId);
        if (!target) continue;
        moveFighter(fighter, from.players.get(playerId) ?? target, target, alpha, delta);
      }
    },

    unload,
  };
}
