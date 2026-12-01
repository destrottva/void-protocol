// Mini-jeu « Bombardement Orbital » : les objets animés. Orbes en vol et leurs traînées,
// boucliers déflecteurs, barres de points de vie et orbes tenues en main en vue subjective.
// Tout est dessiné d'après les états reçus : rien n'est décidé ici.

import * as THREE from '../engine/three.js';

const UP = new THREE.Vector3(0, 1, 0);
const FALLBACK_AXIS = new THREE.Vector3(1, 0, 0);
const WHITE = new THREE.Color('#ffffff');
const PERFECT_COLOR = new THREE.Color('#b8fbff');

// Traînées : durée gardée (secondes), rayon en tête, et découpage du tube.
const TRAIL = Object.freeze({
  rings: 20,
  sides: 6,
  durationS: 0.22,
  radius: 0.13,
  superDurationS: 0.42,
  superRadius: 0.3,
  // Au-delà de ce saut (unités) entre deux images, la traînée repart de zéro.
  jump: 6,
});

// Son propre tir semble partir de la main droite : décalage qui s'efface avec la distance.
const THROW_OFFSET = Object.freeze({ side: 0.4, drop: 0.28, reach: 8, near: 0.5 });

// Orbe en main, dans le repère de la caméra.
const HAND = Object.freeze({
  side: 0.46,
  drop: 0.31,
  depth: 0.85,
  core: 0.085,
  halo: 0.36,
  recoilS: 0.25,
  materializeS: 0.35,
});

const HEALTH_COLORS = Object.freeze(['#ff4d6a', '#ff4d6a', '#ffb52b', '#3dffb0']);
const HEALTH_EMPTY = '#2a3248';
// Hauteur des barres de vie au-dessus des pieds, et écart entre deux segments (en largeurs).
const HEALTH_HEIGHT = 3.05;
const HEALTH_SPACING = 1.25;

const lerp = THREE.MathUtils.lerp;

function glowMaterial(options) {
  return new THREE.MeshBasicMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    ...options,
  });
}

function createHalo(dot, color) {
  return new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: dot.clone(),
      color,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }),
  );
}

// Orbe de plasma : noyau à la couleur de son propriétaire, cœur blanc et halo.
function createOrbVisual(radius, dot, color) {
  const group = new THREE.Group();
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 18, 14),
    new THREE.MeshBasicMaterial({ transparent: true, toneMapped: false }),
  );
  core.material.color.set(color).lerp(WHITE, 0.2);
  const heart = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 0.55, 12, 10),
    new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, toneMapped: false }),
  );
  // Le cœur se dessine après le noyau pour rester visible au travers.
  heart.renderOrder = 2;
  heart.material.depthTest = false;
  core.renderOrder = 1;
  const halo = createHalo(dot, color);
  group.add(core, heart, halo);
  return { group, core, heart, halo };
}

// Tube effilé qui suit une suite de points. Sa couleur s'éteint vers la queue : en mélange
// additif, le noir est invisible.
function createTube() {
  const { rings, sides } = TRAIL;
  const positions = new Float32Array(rings * sides * 3);
  const colors = new Float32Array(rings * sides * 3);
  const indices = [];
  for (let ring = 0; ring < rings - 1; ring += 1) {
    for (let side = 0; side < sides; side += 1) {
      const next = (side + 1) % sides;
      const a = ring * sides + side;
      const b = ring * sides + next;
      const c = a + sides;
      const d = b + sides;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  const mesh = new THREE.Mesh(
    geometry,
    glowMaterial({ vertexColors: true, side: THREE.DoubleSide }),
  );
  mesh.frustumCulled = false;
  mesh.visible = false;

  const samples = Array.from({ length: rings }, () => new THREE.Vector3());
  const direction = new THREE.Vector3();
  const sideA = new THREE.Vector3();
  const sideB = new THREE.Vector3();

  return {
    mesh,

    // history : points du plus récent au plus ancien ; fade de 0 (éteint) à 1.
    build(history, radius, color, fade) {
      mesh.visible = history.length >= 2 && fade > 0;
      if (!mesh.visible) return;
      for (let i = 0; i < rings; i += 1) {
        const place = (i / (rings - 1)) * (history.length - 1);
        const low = Math.floor(place);
        const from = history[low];
        const to = history[Math.min(low + 1, history.length - 1)];
        const share = place - low;
        samples[i].set(
          lerp(from.x, to.x, share),
          lerp(from.y, to.y, share),
          lerp(from.z, to.z, share),
        );
      }
      direction.set(0, 0, 1);
      for (let i = 0; i < rings; i += 1) {
        const ahead = samples[Math.max(0, i - 1)];
        const behind = samples[Math.min(rings - 1, i + 1)];
        // Deux points confondus gardent la direction précédente.
        if (ahead.distanceToSquared(behind) > 1e-8) direction.subVectors(ahead, behind).normalize();
        sideA.crossVectors(direction, UP);
        if (sideA.lengthSq() < 1e-6) sideA.copy(FALLBACK_AXIS);
        sideA.normalize();
        sideB.crossVectors(direction, sideA);
        const left = 1 - i / (rings - 1);
        const width = radius * left;
        const light = left ** 1.5 * fade;
        for (let side = 0; side < sides; side += 1) {
          const angle = (side / sides) * Math.PI * 2;
          const cos = Math.cos(angle) * width;
          const sin = Math.sin(angle) * width;
          const offset = (i * sides + side) * 3;
          positions[offset] = samples[i].x + sideA.x * cos + sideB.x * sin;
          positions[offset + 1] = samples[i].y + sideA.y * cos + sideB.y * sin;
          positions[offset + 2] = samples[i].z + sideA.z * cos + sideB.z * sin;
          colors[offset] = color.r * light;
          colors[offset + 1] = color.g * light;
          colors[offset + 2] = color.b * light;
        }
      }
      geometry.attributes.position.needsUpdate = true;
      geometry.attributes.color.needsUpdate = true;
    },
  };
}

// Position d'une orbe prolongée (ou ramenée en arrière) de `seconds` le long de sa vitesse.
function shifted(orb, seconds) {
  return {
    ...orb,
    x: orb.x + orb.vx * seconds,
    y: orb.y + orb.vy * seconds,
    z: orb.z + orb.vz * seconds,
  };
}

// Orbes à l'instant affiché, entre les deux états reçus qui l'encadrent. frame vient du
// tampon des états : { from, to, alpha }.
function sampleOrbs(frame) {
  const result = new Map();
  const next = frame?.to.game?.orbs;
  if (!next) return result;
  const previous = new Map((frame.from.game?.orbs ?? []).map((orb) => [orb.id, orb]));
  const span = (frame.to.time - frame.from.time) / 1000;
  const { alpha } = frame;

  for (const orb of next) {
    const before = previous.get(orb.id);
    previous.delete(orb.id);
    // Une orbe en suspens est figée au point d'impact : elle n'est jamais prolongée.
    const share = orb.state === 'pending' ? Math.min(alpha, 1) : alpha;
    if (before && before.thrower === orb.thrower) {
      result.set(orb.id, {
        ...orb,
        x: lerp(before.x, orb.x, share),
        y: lerp(before.y, orb.y, share),
        z: lerp(before.z, orb.z, share),
      });
    } else if (Math.min(alpha, 1) >= 0.5) {
      // Orbe qui apparaît : elle remonte sa trajectoire depuis sa première position reçue.
      result.set(orb.id, shifted(orb, (share - 1) * span));
    }
  }
  // Orbes disparues dans l'état suivant : elles achèvent leur course un court instant.
  if (alpha < 0.6) {
    for (const orb of previous.values()) {
      result.set(orb.id, orb.state === 'pending' ? orb : shifted(orb, alpha * span));
    }
  }
  return result;
}

// Orbes en vol. radius : rayon d'une orbe ; dot : texture modèle des halos.
export function createFlyingOrbs({ radius, dot }) {
  const group = new THREE.Group();
  const entries = new Map();
  const color = new THREE.Color();
  const pale = new THREE.Color();

  function entryOf(id, ownerColor) {
    let entry = entries.get(id);
    if (!entry) {
      const visual = createOrbVisual(radius, dot, ownerColor);
      const trail = createTube();
      // Cœur blanchi de la traînée d'un Super Tir.
      const streak = createTube();
      group.add(visual.group, trail.mesh, streak.mesh);
      entry = {
        visual,
        trail,
        streak,
        history: [],
        present: false,
        thrower: null,
        super: false,
      };
      entries.set(id, entry);
    }
    return entry;
  }

  // Points anciens oubliés ; les autres vieillissent.
  function age(entry, delta) {
    const duration = entry.super ? TRAIL.superDurationS : TRAIL.durationS;
    for (const point of entry.history) point.age += delta;
    while (entry.history.length > 0 && entry.history.at(-1).age > duration) entry.history.pop();
  }

  return {
    group,

    // colorOf(playerId) : couleur d'un joueur ; viewer : { id, eye, yaw } du joueur qui voit
    // par les yeux de son avatar, ou null.
    update(delta, time, frame, colorOf, viewer) {
      const orbs = sampleOrbs(frame);
      for (const [id, orb] of orbs) entryOf(id, colorOf(orb.owner));

      for (const [id, entry] of entries) {
        const orb = orbs.get(id);
        age(entry, delta);
        if (!orb) {
          entry.present = false;
          entry.visual.group.visible = false;
        } else {
          const position = new THREE.Vector3(orb.x, orb.y, orb.z);
          let visible = true;
          if (viewer && orb.thrower === viewer.id && orb.state !== 'deflected') {
            const distance = position.distanceTo(viewer.eye);
            const share = Math.max(0, 1 - distance / THROW_OFFSET.reach);
            visible = distance >= THROW_OFFSET.near;
            position.x += Math.cos(viewer.yaw) * THROW_OFFSET.side * share;
            position.y -= THROW_OFFSET.drop * share;
            position.z -= Math.sin(viewer.yaw) * THROW_OFFSET.side * share;
          }

          const head = entry.history[0];
          const restarted =
            !entry.present ||
            entry.thrower !== orb.thrower ||
            (head && position.distanceTo(head) > TRAIL.jump);
          if (restarted) entry.history.length = 0;
          entry.present = true;
          entry.thrower = orb.thrower;
          entry.super = orb.super;
          if (visible) {
            entry.history.unshift({ x: position.x, y: position.y, z: position.z, age: 0 });
          }

          const { visual } = entry;
          const deflected = orb.state === 'deflected';
          const pulse = 1 + Math.sin(time * 26 + id) * 0.09;
          visual.group.visible = visible;
          visual.group.position.copy(position);
          visual.core.scale.setScalar(pulse);
          visual.core.material.opacity = deflected ? 0.5 : 1;
          visual.heart.material.opacity = deflected ? 0.35 : 0.95;
          visual.halo.material.opacity = deflected ? 0.4 : 0.9;
          visual.halo.scale.setScalar((orb.super ? 2.4 : 1.4) * pulse);
        }

        const head = entry.history[0];
        const duration = entry.super ? TRAIL.superDurationS : TRAIL.durationS;
        const fade = head ? Math.max(0, 1 - head.age / duration) : 0;
        const dim = orb?.state === 'deflected' ? 0.4 : 1;
        color.set(colorOf(entry.thrower));
        entry.trail.build(
          entry.history,
          entry.super ? TRAIL.superRadius : TRAIL.radius,
          color,
          fade * dim,
        );
        pale.copy(color).lerp(WHITE, 0.75);
        entry.streak.build(
          entry.history,
          TRAIL.superRadius * 0.4,
          pale,
          entry.super ? fade * dim : 0,
        );
      }
    },
  };
}

// Calotte d'un bouclier, centrée sur l'axe vertical puis orientée selon le regard.
function createShield({ radius, halfAngle }, color) {
  const group = new THREE.Group();
  const cap = new THREE.SphereGeometry(radius, 40, 10, 0, Math.PI * 2, 0, halfAngle);
  const fill = new THREE.Mesh(cap, glowMaterial({ color, side: THREE.DoubleSide }));
  const lattice = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 1.004, 18, 5, 0, Math.PI * 2, 0, halfAngle),
    glowMaterial({ color, wireframe: true }),
  );
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(radius * Math.sin(halfAngle), 0.025, 8, 64),
    glowMaterial({ color }),
  );
  rim.position.y = radius * Math.cos(halfAngle);
  rim.rotation.x = Math.PI / 2;
  group.add(fill, lattice, rim);
  group.visible = false;
  return { group, parts: [fill, lattice, rim], color: new THREE.Color(color) };
}

// shield : réglages envoyés par le serveur ({ radius, height, halfAngle, durationMs,
// perfectMs }) ; ids : joueurs de la manche.
export function createShields(shield, ids, colorOf) {
  const group = new THREE.Group();
  const shields = new Map(
    ids.map((id) => {
      const entry = createShield(shield, colorOf(id));
      group.add(entry.group);
      return [id, entry];
    }),
  );
  // Fraction restante au-dessus de laquelle la parade est parfaite.
  const perfectFrom = 1 - shield.perfectMs / shield.durationMs;
  const aim = new THREE.Vector3();
  const tint = new THREE.Color();

  return {
    group,

    // shown : états affichés ; alive : joueurs encore en jeu ; own : { id, state, look } du
    // joueur local immergé (dernier état reçu et regard sans délai), ou null.
    update(time, shown, alive, own) {
      for (const [id, entry] of shields) {
        const mine = own?.id === id;
        const state = shown.get(id);
        const remaining = (mine ? own.state?.shield : state?.shield) ?? 0;
        entry.group.visible = Boolean(state) && alive.has(id) && remaining > 0;
        if (!entry.group.visible) continue;

        const yaw = mine ? own.look.yaw : state.ry - Math.PI;
        const pitch = mine ? own.look.pitch : state.pitch;
        aim.set(
          -Math.sin(yaw) * Math.cos(pitch),
          Math.sin(pitch),
          -Math.cos(yaw) * Math.cos(pitch),
        );
        entry.group.quaternion.setFromUnitVectors(UP, aim);
        entry.group.position.set(state.x, state.y + shield.height, state.z);
        // Le bouclier se déploie en un éclair.
        entry.group.scale.setScalar(0.82 + 0.18 * Math.min(1, (1 - remaining) * 8));

        const perfect = remaining > perfectFrom;
        tint.copy(entry.color);
        if (perfect) tint.lerp(PERFECT_COLOR, 0.82);
        // De l'intérieur, le bouclier reste discret pour ne pas masquer la visée.
        const opacities = mine ? [0.08, 0.12, 0.8] : [0.24, 0.45, 0.95];
        const shimmer = 0.9 + Math.sin(time * 38) * 0.1;
        entry.parts.forEach((part, index) => {
          part.material.color.copy(tint);
          part.material.opacity = opacities[index] * shimmer * (perfect ? 1.15 : 0.85);
        });
      }
    },
  };
}

// Barres de points de vie au-dessus des adversaires.
export function createHealthBars(maxHp, ids) {
  const group = new THREE.Group();
  const bars = new Map(
    ids.map((id) => {
      const segments = Array.from({ length: maxHp }, (_, index) => {
        const sprite = new THREE.Sprite(
          new THREE.SpriteMaterial({
            transparent: true,
            depthTest: false,
            depthWrite: false,
            toneMapped: false,
          }),
        );
        // Le décalage passe par le centre du sprite : les segments restent alignés à l'écran.
        sprite.center.set(0.5 - (index - (maxHp - 1) / 2) * HEALTH_SPACING, 0.5);
        sprite.scale.set(0.7, 0.2, 1);
        sprite.renderOrder = 10;
        sprite.visible = false;
        group.add(sprite);
        return sprite;
      });
      return [id, segments];
    }),
  );

  return {
    group,

    // hidden : joueur local, qui lit ses points de vie sur son HUD.
    update(shown, alive, hidden) {
      for (const [id, segments] of bars) {
        const state = shown.get(id);
        const visible = Boolean(state) && alive.has(id) && id !== hidden;
        segments.forEach((sprite, index) => {
          sprite.visible = visible;
          if (!visible) return;
          const lit = index < state.hp;
          sprite.position.set(state.x, state.y + HEALTH_HEIGHT, state.z);
          sprite.material.color.set(
            lit ? HEALTH_COLORS[Math.min(state.hp, HEALTH_COLORS.length - 1)] : HEALTH_EMPTY,
          );
          sprite.material.opacity = lit ? 1 : 0.7;
        });
      }
    },
  };
}

// Orbe tenue en main, dessinée par-dessus le décor. side : 'right' (sa propre orbe, avec son
// émetteur toujours présent) ou 'left' (orbe capturée, masquée quand il n'y en a pas).
// playerColor : couleur du joueur local, celle de ses émetteurs.
export function createHandOrb(dot, side, playerColor) {
  const direction = side === 'right' ? 1 : -1;
  const group = new THREE.Group();
  group.visible = false;

  const overlay = (material, order, object) => {
    material.transparent = true;
    material.depthTest = false;
    material.depthWrite = false;
    material.toneMapped = false;
    object.renderOrder = order;
    object.frustumCulled = false;
    return object;
  };

  const ringMaterial = new THREE.MeshBasicMaterial({ color: playerColor });
  const ring = overlay(
    ringMaterial,
    30,
    new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.014, 8, 40), ringMaterial),
  );
  ring.rotation.x = Math.PI / 2;

  const halo = createHalo(dot, '#ffffff');
  overlay(halo.material, 31, halo);
  const coreMaterial = new THREE.MeshBasicMaterial();
  const core = overlay(
    coreMaterial,
    32,
    new THREE.Mesh(new THREE.SphereGeometry(HAND.core, 20, 16), coreMaterial),
  );
  const heartMaterial = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  const heart = overlay(
    heartMaterial,
    33,
    new THREE.Mesh(new THREE.SphereGeometry(HAND.core * 0.5, 14, 12), heartMaterial),
  );
  // Éclair du tir.
  const flash = createHalo(dot, '#ffffff');
  overlay(flash.material, 34, flash);

  const ball = new THREE.Group();
  ball.add(halo, core, heart);
  group.add(ring, ball, flash);

  const tint = new THREE.Color();
  const offset = new THREE.Vector3();
  let wasPresent = null;
  let materializing = 0;
  let recoiling = 0;

  return {
    group,

    // Secousse après un tir.
    recoil() {
      recoiling = HAND.recoilS;
    },

    // visible : le joueur voit par les yeux de son avatar ; present : l'orbe est dans cette
    // main ; charge : de 0 à 1 ; color : couleur du propriétaire de l'orbe.
    update(delta, time, { visible, present, charge, color }) {
      // L'orbe qui revient (ou qui vient d'être capturée) se matérialise.
      if (present && wasPresent === false) materializing = HAND.materializeS;
      wasPresent = present;
      recoiling = Math.max(0, recoiling - delta);
      materializing = Math.max(0, materializing - delta);

      group.visible = visible && (side === 'right' || present || recoiling > 0);
      if (!group.visible) return;

      const power = present ? charge : 0;
      const appearing = materializing / HAND.materializeS;
      const kick = recoiling / HAND.recoilS;
      const pulse = power >= 1 ? 0.5 + Math.sin(time * 22) * 0.5 : 0;
      const jitter = power > 0 ? 0.004 + 0.02 * power : 0;
      const bob = Math.sin(time * 2.4 + direction) * 0.012;
      const shakeX = Math.sin(time * 83) * jitter;
      const shakeY = Math.sin(time * 97 + 1) * jitter;

      ball.visible = present;
      ball.position.set(shakeX, bob + shakeY, 0);
      ball.scale.setScalar(Math.max(0.01, (1 + 0.7 * power + pulse * 0.12) * (1 - appearing)));
      if (present) {
        tint.set(color).lerp(WHITE, Math.min(1, 0.15 + 0.65 * power + pulse * 0.15 + appearing));
        core.material.color.copy(tint);
        core.material.opacity = 0.95;
        heart.material.opacity = 0.75 + 0.25 * power;
        halo.material.color.set(color).lerp(WHITE, 0.3 * power);
        halo.material.opacity = 0.75;
        halo.scale.setScalar(HAND.halo * (1 + 0.45 * power + 1.2 * appearing + pulse * 0.2));
      }

      ring.position.set(shakeX * 0.5, -0.135 - kick * 0.05 + shakeY * 0.5, 0);
      ring.scale.setScalar(1 + kick * 0.6);
      ring.rotation.z = time * (0.8 + power * 9) * direction;
      ring.material.opacity = present || kick > 0 ? 0.9 : 0.35;

      flash.visible = kick > 0;
      flash.material.color.set(color);
      flash.material.opacity = kick;
      flash.scale.setScalar(HAND.halo * (0.6 + (1 - kick) * 1.6));
    },

    // Replace la main devant la caméra, après son déplacement.
    place(camera) {
      const kick = recoiling / HAND.recoilS;
      offset.set(direction * HAND.side, -HAND.drop + kick * 0.03, -HAND.depth - kick * 0.12);
      group.position.copy(offset.applyQuaternion(camera.quaternion)).add(camera.position);
      group.quaternion.copy(camera.quaternion);
    },
  };
}
