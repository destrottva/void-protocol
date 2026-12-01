// Vue subjective de « Traversée sous Haute Surveillance » : caméra aux yeux du joueur,
// tenue des avatars selon le rôle, lasers de visée, effets de tir et informations du HUD.
// Rien n'est décidé ici : tout découle des états et des événements du serveur.

import * as THREE from '../engine/three.js';

const FOV = 70;
// Champ élargi pendant un sprint ou une poussée d'adrénaline.
const SPRINT_FOV = 77;
const ZOOM_FOV = 20;
// Vitesses de lissage (par seconde) de la focale et de la hauteur des yeux.
const ZOOM_RATE = 14;
const EYE_RATE = 16;
// Les tirs et les lasers partent un peu sous les yeux, à hauteur d'arme.
const MUZZLE_DROP = 0.25;
// Le tir du joueur démarre un peu plus loin et plus fin pour ne pas masquer sa visée.
const OWN_MUZZLE = Object.freeze({ forward: 2, drop: 0.35, radius: 0.015 });
const LASER_RADIUS = 0.025;
// Laser vu par son auteur dans la lunette : un fil qui part du bas de l'écran, sans point
// d'impact pour ne pas masquer la cible.
const SIGHT = Object.freeze({ forward: 3, drop: 0.45, side: 0.15, radius: 0.004, opacity: 0.6 });
const LASER_COLOR = '#ff1f3d';
const PLASMA_COLOR = '#6ff4ff';
const ESCAPE_COLOR = '#3dffb0';
const ARMOR_COLOR = '#ffb52b';
const HEADSHOT_COLOR = '#ff2442';
const UP = new THREE.Vector3(0, 1, 0);

// Commandes de chaque rôle (voir core/input.js). blindDuringPrep : visée bloquée et écran
// masqué pendant la préparation.
const ROLES = Object.freeze({
  sniper: Object.freeze({
    title: 'CHASSEUR',
    mission:
      'Écran masqué jusqu’au départ. Maintenez le clic droit pour viser : une balle à la tête élimine, deux au corps.',
    controlsHint:
      'ZQSD / flèches : bouger · Clic gauche : tir plasma · Clic droit (maintenir) : lunette et laser · Échap : libérer la souris',
    blindDuringPrep: true,
    controls: Object.freeze({
      mouseAction: true,
      keyAction: false,
      canZoom: true,
      zoomSensitivity: 0.3,
    }),
  }),
  fugitive: Object.freeze({
    title: 'FUYARD',
    mission:
      'Traversez les trois zones jusqu’au sas, sous la baie vitrée. Votre armure encaisse un seul tir au corps.',
    controlsHint:
      'ZQSD / flèches : bouger · Maj : sprint · Espace : sauter · E (maintenir) : s’accroupir · Échap : libérer la souris',
    blindDuringPrep: false,
    controls: Object.freeze({
      mouseAction: false,
      keyAction: true,
      canZoom: false,
      zoomSensitivity: 1,
    }),
  }),
});

const smoothing = (rate, delta) => 1 - Math.exp(-rate * delta);

// Même convention que le serveur : lacet 0 vers la baie, tangage positif vers le haut.
function aimDirection(yaw, pitch, target) {
  return target.set(
    -Math.sin(yaw) * Math.cos(pitch),
    Math.sin(pitch),
    -Math.cos(yaw) * Math.cos(pitch),
  );
}

function createLaser() {
  const material = new THREE.MeshBasicMaterial({
    color: LASER_COLOR,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 6, 1, true), material);
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), material);
  beam.frustumCulled = false;
  beam.visible = false;
  dot.visible = false;
  return { beam, dot };
}

export function createHangarView({ setup, selfId, effects, readLook }) {
  const snipers = new Set(setup.sniperIds);
  const role = snipers.has(selfId) ? 'sniper' : 'fugitive';
  const profile = ROLES[role];
  const group = new THREE.Group();
  const lasers = new Map();
  for (const id of snipers) {
    const laser = createLaser();
    group.add(laser.beam, laser.dot);
    lasers.set(id, laser);
  }
  const sight = role === 'sniper' ? createLaser() : null;
  if (sight) {
    sight.beam.material.opacity = SIGHT.opacity;
    group.add(sight.beam);
  }

  // immersed : le joueur est encore en jeu et voit par les yeux de son avatar.
  let immersed = false;
  let shownSelf = null;
  let eyeHeight = null;

  const direction = new THREE.Vector3();
  const start = new THREE.Vector3();
  const end = new THREE.Vector3();

  // Étire un faisceau entre deux points (to est modifié).
  function stretch(beam, from, to, radius) {
    beam.position.copy(from).add(to).multiplyScalar(0.5);
    beam.scale.set(radius, from.distanceTo(to), radius);
    beam.quaternion.setFromUnitVectors(UP, to.sub(from).normalize());
  }

  // Laser d'un autre Chasseur, tel que le serveur le décrit.
  function drawLaser({ beam, dot }, player) {
    const visible = Boolean(player?.alive && player.beam > 0);
    beam.visible = visible;
    dot.visible = visible;
    if (!visible) return;
    aimDirection(player.ry - Math.PI, player.pitch, direction);
    start.set(player.x, player.y + setup.eye.standing, player.z);
    end.copy(start).addScaledVector(direction, player.beam);
    start.y -= MUZZLE_DROP;
    dot.position.copy(end);
    stretch(beam, start, end, LASER_RADIUS);
  }

  // Son propre laser : longueur donnée par le serveur, direction du regard sans délai.
  function drawSight() {
    const look = readLook();
    const self = shownSelf;
    const visible = Boolean(immersed && look.zoom && self?.beam > SIGHT.forward);
    sight.beam.visible = visible;
    if (!visible) return;
    aimDirection(look.yaw, look.pitch, direction);
    end.set(self.x, self.y + eyeHeight, self.z);
    start.copy(end).addScaledVector(direction, SIGHT.forward);
    start.x += Math.cos(look.yaw) * SIGHT.side;
    start.y -= SIGHT.drop;
    start.z -= Math.sin(look.yaw) * SIGHT.side;
    end.addScaledVector(direction, self.beam);
    stretch(sight.beam, start, end, SIGHT.radius);
  }

  // Les Chasseurs ne voient ni pseudo ni repère au sol ; entre Fuyards, le décor cache les
  // pseudos ; un spectateur voit tout.
  function dress(avatar) {
    const hunting = immersed && role === 'sniper';
    avatar.setNameplate({
      visible: !hunting,
      occluded: immersed,
      scale: immersed ? 0.45 : 1,
    });
    avatar.setGroundRing(!hunting);
  }

  function showShot(event) {
    const from = new THREE.Vector3(event.from.x, event.from.y, event.from.z);
    const to = new THREE.Vector3(event.to.x, event.to.y, event.to.z);
    const own = immersed && event.playerId === selfId;
    if (own) {
      const reach = Math.min(OWN_MUZZLE.forward, from.distanceTo(to) / 2);
      from.addScaledVector(direction.copy(to).sub(from).normalize(), reach);
    }
    from.y -= own ? OWN_MUZZLE.drop : MUZZLE_DROP;
    effects.tracer(from, to, PLASMA_COLOR, own ? OWN_MUZZLE.radius : undefined);
    // Touché, le joueur voit son écran réagir : une gerbe devant ses yeux l'aveuglerait.
    if (!(immersed && event.hit === selfId)) showImpact(to, event);
  }

  // Impact selon ce qui est touché : tête, armure ou décor.
  function showImpact(position, { hit, zone }) {
    if (!hit) {
      effects.burst(position, PLASMA_COLOR, { count: 22, size: 0.18, speed: 4, duration: 0.45 });
    } else if (zone === 'head') {
      effects.burst(position, HEADSHOT_COLOR, { count: 60, size: 0.24, speed: 6, duration: 0.8 });
      effects.burst(position, '#ffffff', { count: 18, size: 0.14, speed: 3, duration: 0.35 });
    } else {
      effects.burst(position, ARMOR_COLOR, { count: 32, size: 0.18, speed: 5, duration: 0.55 });
      effects.burst(position, '#ffffff', { count: 12, size: 0.12, speed: 3, duration: 0.3 });
    }
  }

  return {
    group,
    get role() {
      return role;
    },
    controls: profile.controls,
    blindDuringPrep: profile.blindDuringPrep,
    controlsHint: profile.controlsHint,

    // state : dernier message game:state.
    pushState(state) {
      immersed = Boolean(state.players.find((player) => player.id === selfId)?.alive);
    },

    // shown : états interpolés de l'image affichée ; fighters : avatars par joueur.
    update(delta, shown, fighters) {
      shownSelf = shown.get(selfId) ?? null;
      for (const { avatar } of fighters.values()) dress(avatar);

      if (immersed && fighters.has(selfId)) fighters.get(selfId).avatar.root.visible = false;
      if (shownSelf) {
        const target = shownSelf.crouched ? setup.eye.crouched : setup.eye.standing;
        eyeHeight =
          eyeHeight === null ? target : eyeHeight + (target - eyeHeight) * smoothing(EYE_RATE, delta);
      }

      for (const [id, laser] of lasers) {
        drawLaser(laser, immersed && id === selfId ? null : shown.get(id));
      }
      if (sight) drawSight();
    },

    // La position suit l'affichage interpolé ; le regard répond sans délai à la souris.
    driveCamera(camera, delta) {
      if (!shownSelf) return;
      const look = readLook();
      camera.position.set(shownSelf.x, shownSelf.y + eyeHeight, shownSelf.z);
      camera.rotation.set(look.pitch, look.yaw, 0, 'YXZ');

      let target = shownSelf.sprinting || shownSelf.boosted ? SPRINT_FOV : FOV;
      if (role === 'sniper' && look.zoom) target = ZOOM_FOV;
      let fov = camera.fov + (target - camera.fov) * smoothing(ZOOM_RATE, delta);
      if (Math.abs(target - fov) < 0.05) fov = target;
      if (fov !== camera.fov) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
    },

    handleEvent(event, fighter) {
      if (event.type === 'shot') {
        showShot(event);
      } else if (event.type === 'escaped' && fighter) {
        const position = fighter.avatar.root.position.clone();
        position.y += 1;
        effects.burst(position, ESCAPE_COLOR);
        fighter.avatar.root.visible = false;
      }
    },

    // Un spectateur ne suit que les Fuyards encore en jeu.
    isFollowable: (player) => player.alive && !snipers.has(player.id),

    // prep : la rotation est en préparation.
    describeHud(state, prep) {
      const self = state.players.find((player) => player.id === selfId);
      const running = state.players.filter((p) => p.alive && !snipers.has(p.id)).length;
      const aiming = immersed && !(prep && profile.blindDuringPrep);
      // Sans lunette, le Chasseur n'a aucun réticule.
      const zoomed = aiming && role === 'sniper' && readLook().zoom;
      let crosshair = null;
      if (zoomed) crosshair = 'sniper';
      else if (aiming && role === 'fugitive') crosshair = 'fugitive';
      let spectatorTitle = 'SPECTATEUR';
      if (self?.escaped) spectatorTitle = 'SAUVÉ !';
      else if (self && !self.alive) spectatorTitle = 'ÉLIMINÉ';

      return {
        counter: `Fuyards en jeu : ${running}`,
        statusOf(player) {
          if (!player) return 'absent';
          if (player.escaped) return 'saved';
          if (!player.alive) return 'out';
          return snipers.has(player.id) ? 'hunter' : 'running';
        },
        action:
          self && role === 'sniper' ? { label: 'Tir plasma', cooldown: self.cooldown } : null,
        role: self ? { id: role, title: profile.title } : null,
        spectatorTitle,
        immersed,
        crosshair,
        zoomed,
        vitals:
          immersed && role === 'fugitive' && self
            ? {
                hp: self.hp,
                maxHp: setup.hitPoints,
                stamina: self.stamina,
                sprinting: self.sprinting,
                boosted: self.boosted,
              }
            : null,
        // Réservé aux joueurs en jeu : un joueur revenu pendant la préparation attend la
        // rotation suivante sans être masqué.
        briefing:
          prep && immersed
            ? {
                role,
                title: profile.title,
                mission: profile.mission,
                blind: profile.blindDuringPrep,
              }
            : null,
      };
    },
  };
}
