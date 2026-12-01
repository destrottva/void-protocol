// Vue subjective de « Protocoles Holographiques » : caméra aux yeux du joueur, son corps
// masqué, informations du HUD (zone sûre ou dangereuse). Rien n'est décidé ici : tout découle
// des états du serveur.

import * as THREE from '../engine/three.js';

const FOV = 78;
// Vitesse de lissage (par seconde) de la focale à l'entrée en vue subjective.
const FOV_RATE = 10;
const EYE_HEIGHT = 1.62;
// Hauteur des yeux d'un joueur étourdi, couché sur le dos.
const LYING_EYE_HEIGHT = 0.5;
// Le regard se relève un peu quand le joueur est couché.
const LYING_PITCH = 0.35;
const LYING_RATE = 14;
const MAX_PITCH = 1.5;

const CONTROLS_HINT =
  'ZQSD / flèches : bouger · Souris : regarder · Espace : sauter · Clic gauche ou E : onde de choc · Échap : libérer la souris';

// Commandes de la vue (voir core/input.js).
const CONTROLS = Object.freeze({
  mouseAction: true,
  keyAction: true,
  canZoom: false,
  zoomSensitivity: 1,
});

// « safe » si la position repose sur une dalle qui restera (avant la première vague : sur
// n'importe quelle dalle ; ensuite : sur une dalle de la forme cible), « danger » sinon. Mêmes
// zones d'appui que le serveur : c'est un simple affichage de l'état reçu.
function zoneAt(setup, game, x, z) {
  const { grid, pitch, supportHalf } = setup;
  const offset = (grid - 1) / 2;
  const column = Math.round(x / pitch + offset);
  const row = Math.round(z / pitch + offset);
  for (let r = row - 1; r <= row + 1; r += 1) {
    for (let c = column - 1; c <= column + 1; c += 1) {
      if (r < 0 || c < 0 || r >= grid || c >= grid) continue;
      const index = r * grid + c;
      const code = game.tiles[index];
      const holds = game.stage === 'idle' ? code === '.' : code === String(game.target);
      if (!holds) continue;
      if (
        Math.abs(x - (c - offset) * pitch) <= supportHalf &&
        Math.abs(z - (r - offset) * pitch) <= supportHalf
      ) {
        return 'safe';
      }
    }
  }
  return 'danger';
}

// players : [{ id, name, color }] des joueurs de la manche.
export function createHolographicView({ setup, selfId, readLook }) {
  const group = new THREE.Group();

  // immersed : le joueur local est en jeu et voit par les yeux de son avatar.
  let immersed = false;
  let latestSelf = null;
  let shownSelf = null;
  let alive = new Set();
  // Degré de couchage de la caméra (0 debout, 1 étourdi), lissé.
  let lying = 0;

  return {
    group,
    role: null,
    controls: CONTROLS,
    blindDuringPrep: false,
    controlsHint: CONTROLS_HINT,

    // state : dernier message game:state.
    pushState(state) {
      latestSelf = state.players.find((player) => player.id === selfId) ?? null;
      immersed = Boolean(latestSelf?.alive);
      alive = new Set(state.players.filter((player) => player.alive).map((player) => player.id));
    },

    // shown : états interpolés de l'image affichée ; fighters : avatars par joueur.
    update(delta, shown, fighters) {
      shownSelf = shown.get(selfId) ?? null;
      lying += (((latestSelf?.stun ?? 0) > 0 ? 1 : 0) - lying) * (1 - Math.exp(-LYING_RATE * delta));

      for (const [id, { avatar }] of fighters) {
        // Le joueur local ne voit ni son corps, ni son pseudo, ni son anneau au sol.
        const own = immersed && id === selfId;
        avatar.setNameplate({ visible: !own, occluded: false, scale: immersed ? 0.75 : 1 });
        avatar.setGroundRing(!own);
        avatar.root.visible = alive.has(id) && !own;
      }
    },

    // La position suit l'affichage interpolé ; le regard répond sans délai à la souris.
    driveCamera(camera, delta) {
      if (!shownSelf) return;
      const look = readLook();
      camera.position.set(
        shownSelf.x,
        shownSelf.y + THREE.MathUtils.lerp(EYE_HEIGHT, LYING_EYE_HEIGHT, lying),
        shownSelf.z,
      );
      camera.rotation.set(
        THREE.MathUtils.clamp(look.pitch + lying * LYING_PITCH, -MAX_PITCH, MAX_PITCH),
        look.yaw,
        0,
        'YXZ',
      );

      let fov = camera.fov + (FOV - camera.fov) * (1 - Math.exp(-FOV_RATE * delta));
      if (Math.abs(FOV - fov) < 0.05) fov = FOV;
      if (fov !== camera.fov) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
    },

    handleEvent(event, fighter) {
      if (event.type === 'eliminated' && fighter) alive.delete(event.playerId);
    },

    isFollowable: (player) => player.alive,

    describeHud(state) {
      const self = state.players.find((player) => player.id === selfId);
      let zone = null;
      if (immersed && self && state.game) zone = zoneAt(setup, state.game, self.x, self.z);

      return {
        counter: `En vie : ${state.players.filter((player) => player.alive).length}`,
        statusOf(player) {
          if (!player) return 'absent';
          return player.alive ? 'alive' : 'out';
        },
        action: immersed && self ? { label: 'Onde de choc', cooldown: self.cooldown } : null,
        role: null,
        spectatorTitle: self && !self.alive ? 'ÉLIMINÉ' : 'SPECTATEUR',
        immersed,
        crosshair: immersed ? 'plain' : null,
        zoomed: false,
        vitals: null,
        briefing: null,
        duel: null,
        zone,
      };
    },
  };
}
