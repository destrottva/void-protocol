// « Pluie de Météores » : plateforme circulaire de plaques destructibles au-dessus du vide,
// sous une pluie de météores. Le décor affiche l'état du serveur (plaques en place, cercles
// d'alerte, météores en approche) ; il ne décide de rien.

import { boxMesh, createCanvas, createDust, createRandom, toTexture } from '../engine/fpsKit.js';
import * as THREE from '../engine/three.js';
import { createMeteorView } from './MeteorView.js';

const CONTROLS_HINT =
  'ZQSD / flèches : bouger · Espace : sauter · E ou clic gauche : bulle déflectrice · Fuyez les cercles rouges · Échap : libérer la souris';

const PLATE_THICKNESS = 0.7;
const PLATE_GAP = 0.08;
const METEOR_HEIGHT = 46;
const FALL_GRAVITY = 26;
const DEBRIS_LIFE_S = 3.2;
const MAX_METEORS = 12;

function createPlateTexture() {
  const canvas = createCanvas(256, 256);
  const context = canvas.getContext('2d');
  const random = createRandom(31);
  context.fillStyle = '#2a2f40';
  context.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 30; i += 1) {
    context.fillStyle = `rgba(${55 + random() * 40},${60 + random() * 40},${80 + random() * 40},0.4)`;
    context.fillRect(random() * 256, random() * 256, 16 + random() * 60, 6 + random() * 24);
  }
  context.strokeStyle = 'rgba(0,0,0,0.6)';
  context.lineWidth = 4;
  context.strokeRect(2, 2, 252, 252);
  context.strokeStyle = 'rgba(54,230,255,0.55)';
  context.lineWidth = 3;
  context.strokeRect(14, 14, 228, 228);
  context.fillStyle = '#5a6684';
  for (const [x, y] of [[24, 24], [224, 24], [24, 224], [224, 224]]) context.fillRect(x - 3, y - 3, 7, 7);
  // Chevrons d'avertissement et brûlures.
  context.fillStyle = 'rgba(255,176,42,0.35)';
  for (let i = 0; i < 4; i += 1) {
    context.save();
    context.translate(96 + i * 20, 118);
    context.rotate(-0.6);
    context.fillRect(0, 0, 8, 30);
    context.restore();
  }
  context.fillStyle = 'rgba(0,0,0,0.3)';
  for (let i = 0; i < 4; i += 1) {
    context.beginPath();
    context.arc(random() * 256, random() * 256, 6 + random() * 16, 0, Math.PI * 2);
    context.fill();
  }
  return canvas;
}

function createSkyTexture() {
  const canvas = createCanvas(512, 512);
  const context = canvas.getContext('2d');
  const random = createRandom(11);
  const gradient = context.createLinearGradient(0, 0, 0, 512);
  gradient.addColorStop(0, '#05030a');
  gradient.addColorStop(0.55, '#1a0a14');
  gradient.addColorStop(1, '#3a1208');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 30; i += 1) {
    const x = random() * 512;
    const y = 200 + random() * 300;
    const radius = 50 + random() * 120;
    const glow = context.createRadialGradient(x, y, 0, x, y, radius);
    glow.addColorStop(0, 'rgba(255,90,30,0.16)');
    glow.addColorStop(1, 'rgba(255,90,30,0)');
    context.fillStyle = glow;
    context.fillRect(0, 0, 512, 512);
  }
  for (let i = 0; i < 260; i += 1) {
    context.fillStyle = `rgba(255,255,255,${0.15 + random() * 0.6})`;
    context.fillRect(random() * 512, random() * 300, 1 + random(), 1 + random());
  }
  return canvas;
}

// Un cercle d'alerte rouge : disque pulsant, anneau externe et anneau de cœur.
function buildAlert(material) {
  const group = new THREE.Group();
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1, 48), material.disc);
  disc.rotation.x = -Math.PI / 2;
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.94, 1, 64), material.ring);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.02;
  const core = new THREE.Mesh(new THREE.RingGeometry(0.43, 0.47, 48), material.ring);
  core.rotation.x = -Math.PI / 2;
  core.position.y = 0.03;
  group.add(disc, ring, core);
  group.position.y = 0.06;
  return group;
}

// Un météore : roche incandescente et traînée de feu, qui tombe vers son cercle d'alerte.
function buildRock(rockMaterial, trailMaterial) {
  const group = new THREE.Group();
  const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(1.3, 0), rockMaterial);
  const trail = new THREE.Mesh(new THREE.ConeGeometry(1.1, 9, 12, 1, true), trailMaterial);
  trail.position.y = 5.2;
  group.add(rock, trail);
  return group;
}

function createScene(setup) {
  const { arena } = setup;
  const group = new THREE.Group();

  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(150, 32, 16),
    new THREE.MeshBasicMaterial({
      map: toTexture(createSkyTexture(), { repeatX: 2, repeatY: 1 }),
      side: THREE.BackSide,
      toneMapped: false,
      fog: false,
    }),
  );
  group.add(sky);
  group.add(new THREE.HemisphereLight('#ffb48a', '#1a0d1a', 0.85));
  const glow = new THREE.PointLight('#ff7a3a', 90, 80, 1.5);
  glow.position.set(0, 14, 0);
  group.add(glow);

  const plateMaterial = new THREE.MeshStandardMaterial({
    map: toTexture(createPlateTexture()),
    roughness: 0.6,
    metalness: 0.7,
  });

  // Une plaque par case de la plateforme, dans l'ordre de `arena.plates`.
  const plates = arena.plates.map((plate) => {
    const half = arena.plateSize / 2 - PLATE_GAP;
    const mesh = boxMesh(
      { x0: -half, x1: half, y0: -PLATE_THICKNESS, y1: 0, z0: -half, z1: half },
      plateMaterial,
    );
    const holder = new THREE.Group();
    holder.add(mesh);
    holder.position.set(plate.x, 0, plate.z);
    group.add(holder);
    return { holder, standing: true, falling: null };
  });

  // Dessous de plateforme : épave et réacteur qui ne cachent aucune cible.
  const random = createRandom(67);
  const hull = new THREE.MeshStandardMaterial({ color: '#2b3144', roughness: 0.7, metalness: 0.6 });
  for (let i = 0; i < 9; i += 1) {
    const size = 1.4 + random() * 2.6;
    const chunk = new THREE.Mesh(new THREE.DodecahedronGeometry(size, 0), hull);
    const angle = random() * Math.PI * 2;
    const distance = random() * arena.radius * 0.7;
    chunk.position.set(Math.cos(angle) * distance, -3 - random() * 5, Math.sin(angle) * distance);
    chunk.rotation.set(random() * 3, random() * 3, random() * 3);
    group.add(chunk);
  }

  // Anneau lumineux autour du bord de la plateforme.
  const edgeRing = new THREE.Mesh(
    new THREE.TorusGeometry(arena.radius + 0.6, 0.08, 8, 128),
    new THREE.MeshBasicMaterial({ color: '#ff5a3a', toneMapped: false }),
  );
  edgeRing.rotation.x = Math.PI / 2;
  edgeRing.position.y = 0.05;
  group.add(edgeRing);

  const dust = createDust({
    count: 200,
    halfX: arena.radius + 8,
    halfZ: arena.radius + 8,
    height: 18,
    color: '#ffb890',
    size: 0.15,
    seed: 83,
  });
  group.add(dust.points);

  const alertMaterial = {
    disc: new THREE.MeshBasicMaterial({
      color: '#ff2a2a',
      transparent: true,
      opacity: 0.25,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }),
    ring: new THREE.MeshBasicMaterial({
      color: '#ff4a3a',
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }),
  };
  const rockMaterial = new THREE.MeshStandardMaterial({
    color: '#3a2218',
    emissive: '#ff5a1a',
    emissiveIntensity: 1.6,
    roughness: 0.9,
  });
  const trailMaterial = new THREE.MeshBasicMaterial({
    color: '#ff8a3a',
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  // Alertes et roches réutilisées d'une image à l'autre : jamais plus de MAX_METEORS visibles.
  const alerts = Array.from({ length: MAX_METEORS }, () => {
    const alert = buildAlert(alertMaterial);
    alert.visible = false;
    group.add(alert);
    return alert;
  });
  const rocks = Array.from({ length: MAX_METEORS }, () => {
    const rock = buildRock(rockMaterial, trailMaterial);
    rock.visible = false;
    group.add(rock);
    return rock;
  });

  // Éclats des plaques détruites, qui tombent dans le vide.
  const debris = [];
  const debrisGeometry = new THREE.BoxGeometry(arena.plateSize * 0.3, 0.4, arena.plateSize * 0.3);

  function setStanding(index, standing) {
    const plate = plates[index];
    if (!plate || plate.standing === standing) return;
    plate.standing = standing;
    plate.holder.visible = standing;
    if (standing) return;
    // Quelques éclats par plaque détruite, avec une vitesse de départ aléatoire.
    for (let i = 0; i < 4; i += 1) {
      const piece = new THREE.Mesh(debrisGeometry, plateMaterial);
      piece.position.copy(plate.holder.position).add(
        new THREE.Vector3((Math.random() - 0.5) * 2, 0, (Math.random() - 0.5) * 2),
      );
      group.add(piece);
      debris.push({
        mesh: piece,
        velocity: new THREE.Vector3((Math.random() - 0.5) * 6, 2 + Math.random() * 5, (Math.random() - 0.5) * 6),
        spin: new THREE.Vector3(Math.random() * 6, Math.random() * 6, Math.random() * 6),
        life: DEBRIS_LIFE_S,
      });
    }
  }

  return {
    group,

    viewpoints: {
      shadowExtent: arena.radius + 6,
      follow: [0, 12, 16],
      overview: {
        position: [0, 34, 38],
        target: [0, -2, 0],
        sway: 3,
      },
    },

    update(delta, time, game) {
      dust.update(delta, { x: 0.2, z: 0.1 });
      glow.intensity = 90 + Math.sin(time * 2) * 10;
      edgeRing.material.color.setHSL(0.02, 1, 0.5 + Math.sin(time * 3) * 0.1);

      if (game?.plates) {
        for (let rank = 0; rank < arena.plates.length; rank += 1) {
          setStanding(rank, game.plates[rank] === '1');
        }
      }

      const meteors = game?.meteors ?? [];
      alerts.forEach((alert, index) => {
        const meteor = meteors[index];
        const rock = rocks[index];
        if (!meteor) {
          alert.visible = false;
          rock.visible = false;
          return;
        }
        // 0 à l'annonce, 1 à l'impact.
        const progress = 1 - Math.min(1, meteor.leftMs / setup.warnMs);
        alert.visible = true;
        alert.position.x = meteor.x;
        alert.position.z = meteor.z;
        alert.scale.set(meteor.radius, 1, meteor.radius);
        alertMaterial.disc.opacity = 0.18 + 0.2 * progress + 0.12 * Math.sin(time * (10 + progress * 20));
        alertMaterial.ring.opacity = 0.6 + 0.4 * Math.sin(time * (8 + progress * 18));
        rock.visible = true;
        // La roche accélère vers le sol : elle touche juste à l'instant de l'impact.
        const height = METEOR_HEIGHT * (1 - progress) ** 2;
        rock.position.set(meteor.x, height + 1, meteor.z);
        rock.rotation.y = time * 3;
        rock.scale.setScalar(0.8 + meteor.radius * 0.18);
      });

      for (let index = debris.length - 1; index >= 0; index -= 1) {
        const piece = debris[index];
        piece.life -= delta;
        if (piece.life <= 0) {
          group.remove(piece.mesh);
          debris.splice(index, 1);
          continue;
        }
        piece.velocity.y -= FALL_GRAVITY * delta;
        piece.mesh.position.addScaledVector(piece.velocity, delta);
        piece.mesh.rotation.x += piece.spin.x * delta;
        piece.mesh.rotation.y += piece.spin.y * delta;
        piece.mesh.rotation.z += piece.spin.z * delta;
      }
    },

    isOverGround(x, z) {
      return Math.hypot(x, z) <= arena.radius;
    },

    dispose() {
      debrisGeometry.dispose();
      alertMaterial.disc.dispose();
      alertMaterial.ring.dispose();
      rockMaterial.dispose();
      trailMaterial.dispose();
      for (const piece of debris) group.remove(piece.mesh);
      debris.length = 0;
    },
  };
}

export default Object.freeze({
  id: 'meteor-rain',
  controlsHint: CONTROLS_HINT,
  hitbox: Object.freeze({ radius: 0.55, height: 1.8 }),
  createScene,
  createView: createMeteorView,
});
