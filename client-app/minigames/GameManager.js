// Gestionnaire central côté client : charge la scène du mini-jeu, affiche les avatars
// et interpole les états reçus du serveur.
//
// Contrat d'un module de mini-jeu :
//   { id, controlsHint, createScene(setup) -> { group, update(delta, time), isOverGround(x, z) } }

import { createAvatar } from '../engine/avatar.js';
import { disposeObject } from '../engine/dispose.js';
import { createEffects } from '../engine/effects.js';
import * as THREE from '../engine/three.js';
import testArena from './TestArena.js';

const MINI_GAMES = new Map([testArena].map((game) => [game.id, game]));

// Retard d'affichage qui permet d'interpoler entre deux états reçus.
const INTERPOLATION_DELAY_MS = 100;
const MAX_SNAPSHOTS = 30;

function lerpAngle(from, to, alpha) {
  const difference = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + difference * alpha;
}

export function createGameManager(stage) {
  const effects = createEffects(stage.world);
  const fighters = new Map();
  let scene = null;
  let module = null;
  let snapshots = [];
  let clockOffset = null;
  let time = 0;

  stage.setTargetLocator((playerId) => fighters.get(playerId)?.avatar.root.position ?? null);

  function unload() {
    effects.clear();
    for (const { avatar } of fighters.values()) avatar.dispose();
    fighters.clear();
    if (scene) disposeObject(scene.group);
    scene = null;
    module = null;
    snapshots = [];
    clockOffset = null;
  }

  // Entre deux états : renvoie les états encadrant l'instant affiché.
  function sample() {
    const renderTime = performance.now() - clockOffset - INTERPOLATION_DELAY_MS;
    const latest = snapshots.at(-1);
    if (renderTime >= latest.time) return [latest, latest, 0];
    for (let i = snapshots.length - 2; i >= 0; i -= 1) {
      const before = snapshots[i];
      const after = snapshots[i + 1];
      if (renderTime >= before.time) {
        return [before, after, (renderTime - before.time) / (after.time - before.time)];
      }
    }
    return [snapshots[0], snapshots[0], 0];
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
        fighters.set(player.id, { avatar, color: player.color, facing: 0 });
      }
    },

    pushState(state) {
      if (!scene) return;
      const offset = performance.now() - state.timeMs;
      // Le décalage d'horloge est lissé ; un grand écart (début de manche) le réinitialise.
      if (clockOffset === null || Math.abs(offset - clockOffset) > 250) clockOffset = offset;
      else clockOffset += (offset - clockOffset) * 0.08;

      const snapshot = {
        time: state.timeMs,
        players: new Map(state.players.map((player) => [player.id, player])),
      };
      if (snapshots.at(-1)?.time >= snapshot.time) snapshots.pop();
      snapshots.push(snapshot);
      if (snapshots.length > MAX_SNAPSHOTS) snapshots.shift();

      for (const player of state.players) {
        const fighter = fighters.get(player.id);
        if (fighter) fighter.avatar.root.visible = player.alive;
      }
    },

    handleEvent(event) {
      const fighter = fighters.get(event.playerId);
      if (!fighter) return;
      const position = fighter.avatar.root.position;
      if (event.type === 'push') {
        effects.pushWave(position, fighter.facing, fighter.color);
      } else if (event.type === 'eliminated') {
        effects.burst(position.clone().add(new THREE.Vector3(0, 1, 0)), fighter.color);
        fighter.avatar.root.visible = false;
      }
    },

    update(delta) {
      time += delta;
      effects.update(delta);
      if (!scene) return;
      scene.update(delta, time);
      if (snapshots.length === 0) return;

      const [before, after, alpha] = sample();
      for (const [playerId, fighter] of fighters) {
        const to = after.players.get(playerId);
        if (!to) continue;
        const from = before.players.get(playerId) ?? to;
        const { avatar } = fighter;
        const previous = avatar.root.position.clone();
        const x = THREE.MathUtils.lerp(from.x, to.x, alpha);
        const y = THREE.MathUtils.lerp(from.y, to.y, alpha);
        const z = THREE.MathUtils.lerp(from.z, to.z, alpha);
        fighter.facing = lerpAngle(from.ry, to.ry, alpha);
        avatar.setTransform(x, y, z, fighter.facing);

        const speed = delta > 0 ? Math.hypot(x - previous.x, z - previous.z) / delta : 0;
        const overGround = y > -0.1 && scene.isOverGround(x, z);
        avatar.animate(delta, speed, to.grounded, overGround, time);
      }
    },

    unload,
  };
}
