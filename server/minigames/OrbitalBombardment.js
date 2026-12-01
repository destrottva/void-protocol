// Mini-jeu « Bombardement Orbital » : un duel de balle au prisonnier en vue subjective, sur des
// plateformes suspendues en cercle au-dessus du vide. Chacun possède une orbe de plasma qu'il
// lance (tir rapide ou Super Tir chargé) et un bouclier déflecteur qui renvoie les orbes
// adverses, ou les capture quand la parade est parfaite.
//
// Les joueurs sont simulés dans le repère de leur plateforme, les orbes dans celui du monde.

import {
  APPROACH,
  COVER,
  DISK,
  SPAWN,
  aimDirection,
  boundsAt,
  createCovers,
  createPlatforms,
  inTrapezoid,
  isWalkable,
  placePlatform,
  shapeFor,
  toLocal,
  toWorld,
  turn,
} from './OrbitalArena.js';
import {
  ORB,
  advanceOrb,
  cylinderContact,
  isLost,
  sceneryContact,
  throwSpeed,
} from './OrbitalBallistics.js';
import {
  BODY,
  createBody,
  eyeHeightOf,
  heightOf,
  queueJump,
  stepBody,
} from './shared/boxPhysics.js';

export const RULES = Object.freeze({
  hitPoints: 3,
  speed: 6.5,
  // Charge d'un tir (secondes) et délai minimal entre deux tirs.
  chargeS: 1.2,
  throwRestS: 0.35,
  // Une orbe revient à son propriétaire ce temps après un contact.
  returnS: 2,
  // Une orbe capturée part d'elle-même au bout de ce temps.
  captureLimitS: 8,
  // Invulnérabilité qui suit un coup reçu.
  invulnerableS: 1.5,
});

export const SHIELD = Object.freeze({
  durationS: 0.6,
  perfectS: 0.25,
  cooldownS: 3,
  radius: 1.4,
  // Hauteur du centre du bouclier au-dessus des pieds.
  height: 1.1,
  // Demi-angle protégé autour du regard.
  halfAngle: Math.PI / 3,
});

// Compensation du retard : un impact sur un joueur peut rester en suspens ce temps au plus,
// pour laisser arriver une parade décidée sur l'image qu'il voyait.
const MAX_LAG_S = 0.25;
const LAG_SLACK_S = 0.05;
// Retard supposé d'un joueur tant qu'aucune mesure n'a été faite en cours de manche.
const DEFAULT_LAG_S = 0.15;
// Rayon d'un avatar augmenté de celui d'une orbe.
const HIT_RADIUS = 0.75;
// Orbe renvoyée par une parade : vitesse horizontale, élan vers le haut et gravité qui la
// précipite dans le vide.
const DEFLECT_SPEED = 12;
const DEFLECT_LIFT = 5;
const DEFLECT_GRAVITY = 20;
const SHIELD_COS = Math.cos(SHIELD.halfAngle);
const EPSILON = 1e-6;
// Limites ouvertes données à la physique : le décor praticable est borné par isWalkable.
const OPEN_BOUNDS = Object.freeze({ minX: -1e4, maxX: 1e4, minZ: -1e4, maxZ: 1e4 });
// Au-delà de cette distance, un autre joueur ne gêne pas.
const NEIGHBOUR_REACH = 4;

const round = (value) => Math.round(value * 1000) / 1000;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function shuffle(values) {
  const result = [...values];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(Math.random() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

function pointBetween(from, to, fraction) {
  return {
    x: from.x + (to.x - from.x) * fraction,
    y: from.y + (to.y - from.y) * fraction,
    z: from.z + (to.z - from.z) * fraction,
  };
}

// Fraction du segment où il entre dans une sphère (0 s'il part de l'intérieur), ou null.
function sphereContact(from, to, center, radius) {
  const offset = { x: from.x - center.x, y: from.y - center.y, z: from.z - center.z };
  const path = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
  const outside = offset.x ** 2 + offset.y ** 2 + offset.z ** 2 - radius ** 2;
  if (outside <= 0) return 0;
  const a = path.x ** 2 + path.y ** 2 + path.z ** 2;
  if (a < EPSILON) return null;
  const b = offset.x * path.x + offset.y * path.y + offset.z * path.z;
  const discriminant = b * b - a * outside;
  if (discriminant < 0) return null;
  const fraction = (-b - Math.sqrt(discriminant)) / a;
  return fraction >= 0 && fraction <= 1 ? fraction : null;
}

// Vrai quand un point du bouclier, vu depuis son centre, est dans le cône protégé.
function isFacing(look, from) {
  const aim = aimDirection(look.yaw, look.pitch);
  const length = Math.hypot(from.x, from.y, from.z);
  if (length < EPSILON) return true;
  return (aim.x * from.x + aim.y * from.y + aim.z * from.z) / length >= SHIELD_COS;
}

class OrbitalRound {
  #platforms;
  #covers;
  #coverHealth;
  #players = new Map();
  #orbs = [];
  // Forme des plateformes, rayon de départ du cercle et rayon actuel.
  #shape;
  #startRadius;
  #radius;
  #standing;
  // Anneau : vrai une fois les plateformes en contact, temps écoulé depuis, et fraction de
  // croissance du disque central (0 à 1).
  #linked = false;
  #linkedFor = 0;
  #disk = 0;
  #now = 0;
  #reverseOrder = false;
  #events = [];
  #eliminations = [];

  constructor(playerIds) {
    const owners = shuffle(playerIds);
    this.#platforms = createPlatforms(owners);
    this.#shape = shapeFor(owners.length);
    this.#startRadius = this.#shape.startRadius;
    this.#radius = this.#startRadius;
    this.#standing = owners.map(() => true);
    this.#covers = createCovers(owners.length);
    this.#coverHealth = this.#covers.map(() => COVER.health);

    owners.forEach((id, index) => {
      this.#players.set(id, {
        id,
        index,
        // Plateforme dont le repère sert à simuler le joueur : la sienne au départ, puis
        // celle sur laquelle il marche.
        host: index,
        platform: this.#platforms[index],
        body: createBody(SPAWN),
        yaw: this.#platforms[index].angle,
        pitch: 0,
        move: { x: 0, z: 0 },
        alive: true,
        hp: RULES.hitPoints,
        jumpHeld: false,
        actionHeld: false,
        shieldHeld: false,
        charging: false,
        chargeTime: 0,
        // Tir décidé, en attente d'exécution : { yaw, pitch, charge }.
        release: null,
        rest: 0,
        // Activation de bouclier à traiter au prochain pas.
        shieldRequest: null,
        // Fenêtre de parade, en dates de la manche : { start, end }.
        shield: null,
        shieldCooldown: 0,
        invulnerable: 0,
        // Orbe d'un adversaire tenue en main (indice), et temps depuis sa capture.
        captured: null,
        heldFor: 0,
        lag: 0,
      });
      this.#orbs.push({
        id: index,
        owner: id,
        status: 'held',
        holder: id,
        thrower: null,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        super: false,
        age: 0,
        timer: 0,
        // Vrai quand le propriétaire est éliminé : l'orbe disparaît à son prochain contact.
        doomed: false,
        // Impact en suspens : { victim, time, expires, approach }.
        impact: null,
      });
    });
  }

  getSetup() {
    return {
      radius: this.#startRadius,
      minRadius: this.#shape.touchRadius,
      shape: {
        halfFront: this.#shape.halfFront,
        halfBack: this.#shape.halfBack,
        halfDepth: this.#shape.halfDepth,
        hole: this.#shape.hole,
        touchRadius: this.#shape.touchRadius,
        diskRadius: this.#shape.diskRadius,
        ringClosed: this.#shape.ringClosed,
      },
      platforms: this.#platforms.map(({ owner, angle, x, z }) => ({ owner, angle, x, z })),
      covers: this.#covers.map((cover) => ({ ...cover })),
      orb: { radius: ORB.radius, gravity: ORB.gravity },
      chargeMs: RULES.chargeS * 1000,
      hitPoints: RULES.hitPoints,
      eyeHeight: BODY.standingEye,
      shield: {
        radius: SHIELD.radius,
        height: SHIELD.height,
        halfAngle: SHIELD.halfAngle,
        durationMs: SHIELD.durationS * 1000,
        perfectMs: SHIELD.perfectS * 1000,
      },
    };
  }

  // Les appuis et relâchements sont détectés message par message : un clic très court n'est
  // jamais perdu. Avant le « GO », seuls le déplacement et le regard sont retenus.
  setInput(playerId, input, live) {
    const player = this.#players.get(playerId);
    if (!player?.alive) return;

    player.move = { x: input.x, z: input.z };
    player.yaw = input.yaw ?? player.yaw;
    player.pitch = input.pitch ?? player.pitch;
    if (Number.isFinite(input.viewTime)) {
      if (live) player.lag = clamp(this.#now - input.viewTime / 1000, 0, MAX_LAG_S);
      else if (player.lag === 0) player.lag = DEFAULT_LAG_S;
    }

    const shield = input.shield === true;
    const jumpPressed = input.jump && !player.jumpHeld;
    const actionPressed = input.action && !player.actionHeld;
    const actionReleased = !input.action && player.actionHeld;
    const shieldPressed = shield && !player.shieldHeld;
    player.jumpHeld = input.jump;
    player.actionHeld = input.action;
    player.shieldHeld = shield;
    if (!live) return;

    if (jumpPressed) queueJump(player.body);
    // Capture de la souris perdue ou fenêtre quittée : la charge est abandonnée sans tir.
    if (input.cancel === true) {
      this.#dropCharge(player);
      return;
    }
    if (shieldPressed && player.shieldCooldown === 0 && !player.shieldRequest) {
      this.#dropCharge(player);
      player.shieldRequest = {
        yaw: player.yaw,
        pitch: player.pitch,
        viewTime: Number.isFinite(input.viewTime) ? input.viewTime / 1000 : null,
      };
    }
    if (actionPressed && this.#canCharge(player)) {
      player.charging = true;
      player.chargeTime = 0;
    }
    if (actionReleased && player.charging) {
      player.release = { yaw: player.yaw, pitch: player.pitch, charge: this.#chargeOf(player) };
      player.charging = false;
      player.chargeTime = 0;
    }
  }

  // Départ ou déconnexion : l'orbe du joueur disparaît, celles des autres leur reviennent.
  removePlayer(playerId) {
    const player = this.#players.get(playerId);
    if (!player) return;
    for (const orb of this.#orbs) {
      if (orb.owner === playerId) {
        this.#removeOrb(orb);
      } else if (
        (orb.status === 'held' && orb.holder === playerId) ||
        (orb.status === 'flying' && orb.thrower === playerId) ||
        (orb.status === 'pending' && (orb.thrower === playerId || orb.impact.victim === playerId))
      ) {
        this.#endOrb(orb);
      }
    }
    this.#retire(player);
  }

  step(dt, { timeMs, live }) {
    this.#now = timeMs / 1000;
    this.#events = [];
    this.#eliminations = [];
    if (live !== false && timeMs > 0) {
      this.#approach(dt);
      this.#growDisk(dt);
    }

    // L'ordre de traitement alterne pour qu'aucun joueur ne soit favorisé.
    this.#reverseOrder = !this.#reverseOrder;
    const players = [...this.#players.values()];
    const ordered = this.#reverseOrder ? players.toReversed() : players;

    for (const player of ordered) {
      if (!player.alive) continue;
      this.#updateTimers(player, dt);
      this.#applyShieldRequest(player);
      this.#movePlayer(player, dt);
    }
    for (const player of ordered) {
      if (player.alive) this.#updateThrow(player, dt);
    }
    for (const orb of this.#orbs) {
      if (orb.status === 'pending' && this.#now >= orb.impact.expires) {
        this.#applyHit(orb, this.#players.get(orb.impact.victim));
      }
    }
    for (const orb of this.#orbs) this.#updateOrb(orb, dt);

    return { events: this.#events, eliminations: this.#eliminations };
  }

  getState() {
    return [...this.#players.values()].map((player) => {
      const position = toWorld(player.platform, player.body);
      const captured = player.captured === null ? null : this.#orbs[player.captured].owner;
      const own = this.#orbs[player.index];
      const shieldLeft = player.shield ? player.shield.end - this.#now : 0;
      return {
        id: player.id,
        x: round(position.x),
        y: round(position.y),
        z: round(position.z),
        ry: round(player.yaw + Math.PI),
        alive: player.alive,
        grounded: player.body.grounded,
        pitch: round(player.pitch),
        hp: player.hp,
        ownOrb: own.status === 'held' && own.holder === player.id,
        capturedFrom: captured,
        charge: round(player.charging ? this.#chargeOf(player) : (player.release?.charge ?? 0)),
        shield: player.alive ? round(clamp(shieldLeft / SHIELD.durationS, 0, 1)) : 0,
        cooldown: round(clamp(player.shieldCooldown / SHIELD.cooldownS, 0, 1)),
        invulnerable: player.alive && player.invulnerable > 0,
      };
    });
  }

  getGameState() {
    const visible = new Set(['flying', 'pending', 'deflected']);
    return {
      radius: round(this.#radius),
      standing: [...this.#standing],
      linked: this.#linked,
      disk: round(this.#disk),
      covers: [...this.#coverHealth],
      orbs: this.#orbs
        .filter((orb) => visible.has(orb.status))
        .map((orb) => ({
          id: orb.id,
          owner: orb.owner,
          thrower: orb.thrower,
          x: round(orb.x),
          y: round(orb.y),
          z: round(orb.z),
          vx: round(orb.vx),
          vy: round(orb.vy),
          vz: round(orb.vz),
          super: orb.super,
          state: orb.status,
        })),
    };
  }

  // À la fin du temps, les survivants sont départagés d'abord par leurs points de vie.
  getSurvivorScore(playerId) {
    return this.#players.get(playerId)?.hp ?? 0;
  }

  // Les plateformes avancent sans s'arrêter, plus vite à chaque élimination, jusqu'à se
  // toucher. Les murets avancent avec leur plateforme. Seul, l'arène reste fixe.
  #approach(dt) {
    if (this.#linked) return;
    const alive = [...this.#players.values()].filter((player) => player.alive).length;
    if (alive < 2) return;
    const dead = this.#players.size - alive;
    const speed = APPROACH.speed + APPROACH.speedPerElimination * dead;
    this.#radius = Math.max(this.#shape.touchRadius, this.#radius - speed * dt);
    for (const platform of this.#platforms) placePlatform(platform, this.#radius);
    if (this.#radius <= this.#shape.touchRadius + EPSILON) {
      this.#linked = true;
      this.#events.push({ type: 'ringLink' });
    }
  }

  // Une fois les plateformes en contact, le disque central apparaît puis grandit.
  #growDisk(dt) {
    if (!this.#linked || this.#disk >= 1) return;
    this.#linkedFor += dt;
    const before = this.#disk;
    this.#disk = clamp((this.#linkedFor - DISK.delayS) / DISK.growS, 0, 1);
    if (before === 0 && this.#disk > 0) this.#events.push({ type: 'diskOpen' });
  }

  #updateTimers(player, dt) {
    const decrease = (value) => (value - dt > EPSILON ? value - dt : 0);
    player.rest = decrease(player.rest);
    player.shieldCooldown = decrease(player.shieldCooldown);
    player.invulnerable = decrease(player.invulnerable);
    if (player.shield && this.#now > player.shield.end) player.shield = null;
  }

  // La fenêtre de parade commence à la date que le joueur voyait quand il a activé le
  // bouclier. Les impacts en suspens qui tombent dedans sont parés.
  #applyShieldRequest(player) {
    const request = player.shieldRequest;
    if (!request) return;
    player.shieldRequest = null;
    const start = clamp(request.viewTime ?? this.#now, this.#now - MAX_LAG_S, this.#now);
    player.shield = { start, end: start + SHIELD.durationS };
    player.shieldCooldown = SHIELD.cooldownS;
    this.#events.push({ type: 'shield', playerId: player.id });

    for (const orb of this.#orbs) {
      if (orb.status !== 'pending' || orb.impact.victim !== player.id) continue;
      const { time, approach } = orb.impact;
      if (time < start - EPSILON || time > player.shield.end || !isFacing(request, approach)) continue;
      this.#parry(orb, player, time, approach);
    }
  }

  // Vrai quand un point du repère de la plateforme hôte du joueur est praticable.
  #isWalkableFor(player, x, z) {
    const world = toWorld(player.platform, { x, y: 0, z });
    return isWalkable(this.#shape, this.#platforms, { linked: this.#linked, disk: this.#disk }, world.x, world.z);
  }

  // Les joueurs marchent sur toutes les plateformes et sur le disque central, sans jamais
  // pouvoir tomber : le centre reste sur un terrain praticable (parois invisibles).
  #movePlayer(player, dt) {
    const { body } = player;
    // Une plateforme qui a bougé peut avoir laissé le joueur hors terrain.
    if (!this.#isWalkableFor(player, body.x, body.z)) {
      const limits = boundsAt(this.#shape);
      body.x = clamp(body.x, limits.minX, limits.maxX);
      body.z = clamp(body.z, limits.minZ, limits.maxZ);
    }
    const first = player.host * 2;
    const boxes = [first, first + 1]
      .filter((cover) => this.#coverHealth[cover] > 0)
      .map((cover) => this.#covers[cover]);
    const move = turn(player.move, player.yaw - player.platform.angle);
    const before = { x: body.x, z: body.z };
    const { jumped } = stepBody(body, dt, move, RULES.speed, {
      boxes,
      bounds: OPEN_BOUNDS,
      others: this.#bodiesAround(player),
    });
    if (jumped) this.#events.push({ type: 'jump', playerId: player.id });

    if (!this.#isWalkableFor(player, body.x, body.z)) {
      if (this.#isWalkableFor(player, body.x, before.z)) {
        body.z = before.z;
        body.vz = 0;
      } else if (this.#isWalkableFor(player, before.x, body.z)) {
        body.x = before.x;
        body.vx = 0;
      } else {
        body.x = before.x;
        body.z = before.z;
        body.vx = 0;
        body.vz = 0;
      }
    }
    this.#rehost(player);
  }

  // Les autres joueurs en jeu et proches, dans le repère de l'hôte : des cylindres solides.
  #bodiesAround(player) {
    const here = toWorld(player.platform, player.body);
    const around = [];
    for (const other of this.#players.values()) {
      if (other === player || !other.alive) continue;
      const there = toWorld(other.platform, other.body);
      if (Math.hypot(there.x - here.x, there.z - here.z) > NEIGHBOUR_REACH) continue;
      const local = toLocal(player.platform, there);
      around.push({ x: local.x, y: local.y, z: local.z, crouched: other.body.crouched });
    }
    return around;
  }

  // Le repère du joueur devient celui de la plateforme dont il vient d'entrer dans l'emprise.
  #rehost(player) {
    const inside = (index, point) => {
      const local = toLocal(this.#platforms[index], point);
      return inTrapezoid(this.#shape, local.x, local.z, EPSILON);
    };
    const world = toWorld(player.platform, player.body);
    if (inside(player.host, world)) return;
    const next = this.#platforms.findIndex((_, index) => inside(index, world));
    if (next === -1) return;
    const { body } = player;
    const velocity = turn({ x: body.vx, z: body.vz }, player.platform.angle - this.#platforms[next].angle);
    const local = toLocal(this.#platforms[next], world);
    body.x = local.x;
    body.z = local.z;
    body.vx = velocity.x;
    body.vz = velocity.z;
    player.host = next;
    player.platform = this.#platforms[next];
  }

  // Orbe que le joueur lancerait maintenant : celle qu'il a capturée d'abord, sinon la
  // sienne, ou null.
  #handOrb(player) {
    if (player.captured !== null) return this.#orbs[player.captured];
    const own = this.#orbs[player.index];
    return own.status === 'held' && own.holder === player.id ? own : null;
  }

  #isShielding(player) {
    return Boolean(player.shieldRequest) || Boolean(player.shield && this.#now < player.shield.end);
  }

  #canCharge(player) {
    return !player.release && !this.#isShielding(player) && this.#handOrb(player) !== null;
  }

  #chargeOf(player) {
    const charge = player.chargeTime / RULES.chargeS;
    return charge >= 1 - EPSILON ? 1 : charge;
  }

  #dropCharge(player) {
    player.charging = false;
    player.chargeTime = 0;
    player.release = null;
  }

  #updateThrow(player, dt) {
    if (player.charging) player.chargeTime += dt;
    if (player.captured !== null) {
      player.heldFor += dt;
      // Temps de garde écoulé : l'orbe capturée part dans l'axe du regard.
      if (player.heldFor >= RULES.captureLimitS - EPSILON && !this.#isShielding(player)) {
        const charge = player.charging ? this.#chargeOf(player) : (player.release?.charge ?? 0);
        this.#dropCharge(player);
        this.#throwOrb(player, { yaw: player.yaw, pitch: player.pitch, charge });
        return;
      }
    }
    if (!player.release || player.rest > 0 || this.#isShielding(player)) return;
    const { release } = player;
    player.release = null;
    this.#throwOrb(player, release);
  }

  #throwOrb(player, { yaw, pitch, charge }) {
    const orb = this.#handOrb(player);
    if (!orb) return;
    const eye = toWorld(player.platform, {
      x: player.body.x,
      y: player.body.y + eyeHeightOf(player.body),
      z: player.body.z,
    });
    const aim = aimDirection(yaw, pitch);
    const speed = throwSpeed(charge);
    Object.assign(orb, eye, {
      status: 'flying',
      holder: null,
      thrower: player.id,
      vx: aim.x * speed,
      vy: aim.y * speed,
      vz: aim.z * speed,
      super: charge >= 1,
      age: 0,
      impact: null,
    });
    if (player.captured === orb.id) {
      player.captured = null;
      player.heldFor = 0;
    }
    player.rest = RULES.throwRestS;
    this.#events.push({
      type: 'orbThrow',
      playerId: player.id,
      orbId: orb.id,
      power: round(charge),
      super: orb.super,
    });
  }

  #updateOrb(orb, dt) {
    if (orb.status === 'deflected') {
      orb.vy -= DEFLECT_GRAVITY * dt;
      orb.x += orb.vx * dt;
      orb.y += orb.vy * dt;
      orb.z += orb.vz * dt;
    }
    if (orb.status === 'deflected' || orb.status === 'returning') {
      orb.timer -= dt;
      if (orb.timer <= EPSILON) this.#returnOrb(orb);
      return;
    }
    if (orb.status !== 'flying') return;

    const from = { x: orb.x, y: orb.y, z: orb.z };
    const next = advanceOrb(orb, dt);
    const contact = this.#firstContact(orb, from, next);
    if (!contact) {
      Object.assign(orb, next);
      orb.age += dt;
      if (orb.age >= ORB.maxFlight || isLost(orb, this.#startRadius)) {
        this.#reportImpact(orb, 'void');
        this.#endOrb(orb);
      }
      return;
    }

    const point = pointBetween(from, next, contact.fraction);
    const time = this.#now - dt * (1 - contact.fraction);
    Object.assign(orb, point);
    if (contact.surface === 'shield') {
      const approach = this.#fromShield(contact.player, point);
      this.#parry(orb, contact.player, time, approach);
    } else if (contact.surface === 'player') {
      this.#reachPlayer(orb, contact.player, time, dt);
    } else {
      if (contact.surface === 'cover') this.#damageCover(contact.cover, orb.super ? 2 : 1);
      this.#reportImpact(orb, contact.surface);
      this.#endOrb(orb);
    }
  }

  #shieldCenter(player) {
    return toWorld(player.platform, {
      x: player.body.x,
      y: player.body.y + SHIELD.height,
      z: player.body.z,
    });
  }

  #fromShield(player, point) {
    const center = this.#shieldCenter(player);
    return { x: point.x - center.x, y: point.y - center.y, z: point.z - center.z };
  }

  // Premier contact d'une orbe sur le segment parcouru : bouclier, joueur ou décor. Le
  // lanceur ne peut pas être touché, et une orbe traverse un joueur invulnérable.
  #firstContact(orb, from, to) {
    let first = sceneryContact(from, to, {
      shape: this.#shape,
      disk: this.#shape.diskRadius * this.#disk,
      platforms: this.#platforms,
      covers: this.#covers,
      isStanding: (cover) => this.#coverHealth[cover] > 0,
    });
    const keep = (fraction, surface, player) => {
      if (fraction !== null && (first === null || fraction < first.fraction)) {
        first = { fraction, surface, player };
      }
    };

    for (const player of this.#players.values()) {
      if (!player.alive || player.id === orb.thrower) continue;
      if (player.shield && this.#now - player.shield.end <= EPSILON) {
        const center = this.#shieldCenter(player);
        const fraction = sphereContact(from, to, center, SHIELD.radius);
        if (fraction !== null) {
          const point = pointBetween(from, to, fraction);
          if (isFacing(player, this.#fromShield(player, point))) keep(fraction, 'shield', player);
        }
      }
      if (player.invulnerable > 0) continue;
      const position = toWorld(player.platform, player.body);
      const cylinder = {
        x: position.x,
        z: position.z,
        y0: position.y - ORB.radius,
        y1: position.y + heightOf(player.body) + ORB.radius,
        radius: HIT_RADIUS,
      };
      keep(cylinderContact(from, to, cylinder), 'player', player);
    }
    return first;
  }

  // Une orbe atteint un joueur. S'il peut encore avoir activé son bouclier sans que le
  // message soit arrivé, l'impact reste en suspens le temps de son retard.
  #reachPlayer(orb, player, time, dt) {
    if (player.lag === 0 || player.shieldCooldown > 0) {
      this.#applyHit(orb, player);
      return;
    }
    const speed = Math.hypot(orb.vx, orb.vy, orb.vz) || 1;
    const behind = {
      x: orb.x - (orb.vx / speed) * SHIELD.radius * 3,
      y: orb.y - (orb.vy / speed) * SHIELD.radius * 3,
      z: orb.z - (orb.vz / speed) * SHIELD.radius * 3,
    };
    const entry = sphereContact(behind, orb, this.#shieldCenter(player), SHIELD.radius) ?? 1;
    orb.status = 'pending';
    orb.impact = {
      victim: player.id,
      time,
      expires: time + Math.min(MAX_LAG_S, player.lag + LAG_SLACK_S) - dt / 2,
      approach: this.#fromShield(player, pointBetween(behind, orb, entry)),
    };
  }

  // Parade parfaite : l'orbe est capturée (ou retrouve son propriétaire). Sinon elle est
  // renvoyée dans le vide, sans plus pouvoir blesser.
  #parry(orb, player, time, approach) {
    const perfect = time - player.shield.start <= SHIELD.perfectS + EPSILON;
    const isOwner = orb.owner === player.id;
    const captured = perfect && !orb.doomed && (isOwner || player.captured === null);
    this.#events.push({
      type: 'parry',
      playerId: player.id,
      by: orb.thrower,
      orbId: orb.id,
      perfect,
      captured,
      x: round(orb.x),
      y: round(orb.y),
      z: round(orb.z),
    });
    orb.impact = null;
    if (captured) {
      orb.status = 'held';
      orb.holder = player.id;
      orb.thrower = null;
      if (!isOwner) {
        player.captured = orb.id;
        player.heldFor = 0;
      }
      return;
    }
    const length = Math.hypot(approach.x, approach.z) || 1;
    orb.vx = (approach.x / length) * DEFLECT_SPEED;
    orb.vz = (approach.z / length) * DEFLECT_SPEED;
    orb.vy = DEFLECT_LIFT;
    this.#endOrb(orb, 'deflected');
  }

  #applyHit(orb, victim) {
    // Touché entre-temps par une autre orbe : celle-ci ne blesse plus.
    if (!victim.alive || victim.invulnerable > 0) {
      this.#endOrb(orb);
      return;
    }
    const damage = orb.super ? 2 : 1;
    const by = orb.thrower;
    victim.hp = Math.max(0, victim.hp - damage);
    victim.invulnerable = RULES.invulnerableS;
    this.#events.push({
      type: 'orbHit',
      playerId: victim.id,
      by,
      damage,
      hp: victim.hp,
      super: orb.super,
    });
    this.#endOrb(orb);
    if (victim.hp === 0) this.#eliminate(victim, by);
  }

  // Élimination : l'orbe capturée repart vers son propriétaire ; l'orbe du joueur reste
  // dangereuse si elle est en jeu, puis disparaît.
  #eliminate(victim, by) {
    for (const orb of this.#orbs) {
      if (orb.owner === victim.id) {
        const idle =
          orb.status === 'returning' || (orb.status === 'held' && orb.holder === victim.id);
        if (idle) this.#removeOrb(orb);
        else orb.doomed = true;
      } else if (orb.status === 'held' && orb.holder === victim.id) {
        this.#endOrb(orb);
      } else if (orb.status === 'pending' && orb.impact.victim === victim.id) {
        this.#endOrb(orb);
      }
    }
    this.#retire(victim);
    this.#eliminations.push({ playerId: victim.id, by, cause: 'orb' });
  }

  // La plateforme d'un joueur éliminé ou parti tombe dans le vide, murets compris.
  #retire(player) {
    player.alive = false;
    this.#standing[player.index] = false;
    this.#coverHealth[player.index * 2] = 0;
    this.#coverHealth[player.index * 2 + 1] = 0;
    player.captured = null;
    player.shield = null;
    player.shieldRequest = null;
    player.invulnerable = 0;
    this.#dropCharge(player);
  }

  // Fin d'un vol ou d'une capture : l'orbe reviendra à son propriétaire. Une orbe condamnée
  // disparaît aussitôt, sauf si elle retombe encore à la vue de tous.
  #endOrb(orb, status = 'returning') {
    this.#releaseHolder(orb);
    orb.impact = null;
    orb.holder = null;
    if (orb.status === 'gone') return;
    if (orb.doomed && status === 'returning') {
      orb.status = 'gone';
      return;
    }
    orb.status = status;
    orb.timer = RULES.returnS;
  }

  #returnOrb(orb) {
    const owner = this.#players.get(orb.owner);
    if (orb.doomed || !owner.alive) {
      this.#removeOrb(orb);
      return;
    }
    orb.status = 'held';
    orb.holder = owner.id;
    orb.thrower = null;
    this.#events.push({ type: 'orbReturn', playerId: owner.id });
  }

  #releaseHolder(orb) {
    if (orb.status !== 'held') return;
    const holder = this.#players.get(orb.holder);
    if (holder?.captured === orb.id) {
      holder.captured = null;
      holder.heldFor = 0;
      this.#dropCharge(holder);
    }
  }

  #removeOrb(orb) {
    this.#releaseHolder(orb);
    orb.status = 'gone';
    orb.holder = null;
    orb.impact = null;
  }

  #damageCover(cover, damage) {
    this.#coverHealth[cover] = Math.max(0, this.#coverHealth[cover] - damage);
    this.#events.push({ type: 'coverHit', index: cover, hp: this.#coverHealth[cover] });
  }

  #reportImpact(orb, surface) {
    this.#events.push({
      type: 'orbImpact',
      orbId: orb.id,
      x: round(orb.x),
      y: round(orb.y),
      z: round(orb.z),
      surface,
    });
  }
}

export default Object.freeze({
  id: 'orbital-bombardment',
  name: 'Bombardement Orbital',
  durationMs: 120_000,
  rules: Object.freeze([
    'Chacun combat depuis sa plateforme, en vue subjective. ZQSD ou flèches pour bouger, Espace pour sauter.',
    'Clic gauche : lancer son orbe. Maintenez 1,2 s pour un Super Tir, deux fois plus violent.',
    'Clic droit ou E : bouclier. Au tout dernier instant, la parade parfaite capture l’orbe adverse.',
    '3 points de vie. Vos murets cèdent après 2 impacts.',
    'Les plateformes se rapprochent peu à peu, plus vite à chaque élimination. Quand elles se touchent, les parois latérales tombent et un disque central fait tomber celles de devant : on peut marcher partout sur l’anneau, sans jamais tomber. Le dernier en vie gagne.',
  ]),
  create(playerIds) {
    return new OrbitalRound(playerIds);
  },
});
