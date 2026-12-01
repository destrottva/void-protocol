// « Zone de Quarantaine » : roi de la colline mobile en vue subjective, sur le pont d'un
// croiseur balayé par les radiations. Un dôme énergétique se déplace et rétrécit ; hors du
// dôme, la jauge d'oxygène descend de 4 s à 0 (élimination). L'onde répulsive éjecte les
// adversaires. Le serveur fait autorité sur le dôme, la jauge, les poussées et les éliminations.

import {
  BOUNDS,
  BOXES,
  DECK,
  DOME,
  SPAWN_RING,
  describeArena,
  domeRadiusAt,
} from './QuarantineArena.js';
import { BODY, createBody, queueJump, stepBody } from './shared/boxPhysics.js';
import { clamp, round, shuffle, wrapAngle, worldMove, yawToward } from './shared/fpsMath.js';

export const RULES = Object.freeze({
  speed: 7,
  // Jauge d'oxygène : durée hors du dôme avant l'élimination, et durée de la recharge.
  oxygenMs: 4_000,
  rechargeMs: 2_000,
  wave: Object.freeze({
    cooldownS: 3.5,
    range: 7,
    // Cosinus du demi-angle du cône frontal (60°).
    cone: 0.5,
    knockSpeed: 22,
    knockS: 0.45,
  }),
  // Une élimination par radiation est créditée au dernier qui a repoussé la victime.
  creditS: 6,
});

const EPSILON = 1e-6;

class QuarantineRound {
  #players = new Map();
  #events = [];
  #eliminations = [];
  #elapsedMs = 0;
  #shrinkAnnounced = false;
  #dome = { x: 0, z: 0, radius: DOME.startRadius, heading: 0, goal: null };

  constructor(playerIds) {
    const order = shuffle(playerIds);
    order.forEach((id, index) => {
      const angle = (index / order.length) * Math.PI * 2 + Math.random() * 0.2;
      const x = Math.cos(angle) * SPAWN_RING;
      const z = Math.sin(angle) * SPAWN_RING;
      this.#players.set(id, {
        id,
        body: createBody({ x, y: 0, z }),
        yaw: yawToward(-x, -z),
        pitch: 0,
        move: { x: 0, z: 0 },
        alive: true,
        jumpHeld: false,
        actionHeld: false,
        oxygen: 1,
        cooldown: 0,
        // Poussée subie : { x, z, time }.
        knock: null,
        // Dernier joueur à l'avoir repoussé, et temps écoulé depuis.
        pusher: null,
        pushedAgo: Infinity,
      });
    });
  }

  getSetup() {
    return {
      arena: describeArena(),
      dome: {
        startRadius: DOME.startRadius,
        minRadius: DOME.minRadius,
        shrinkStartMs: DOME.shrinkStartMs,
        shrinkEndMs: DOME.shrinkEndMs,
      },
      oxygenMs: RULES.oxygenMs,
      eyeHeight: BODY.standingEye,
      speed: RULES.speed,
      waveCooldownMs: RULES.wave.cooldownS * 1000,
      wave: { range: RULES.wave.range, cone: RULES.wave.cone },
      spawns: [...this.#players.values()].map(({ id, body, yaw }) => ({
        id,
        x: round(body.x),
        z: round(body.z),
        yaw: round(yaw),
      })),
    };
  }

  setInput(playerId, input, live) {
    const player = this.#players.get(playerId);
    if (!player?.alive) return;
    player.move = { x: input.x, z: input.z };
    player.yaw = input.yaw ?? player.yaw;
    player.pitch = input.pitch ?? player.pitch;

    const jumpPressed = input.jump && !player.jumpHeld;
    const actionPressed = input.action && !player.actionHeld;
    player.jumpHeld = input.jump;
    player.actionHeld = input.action;
    if (!live) return;
    if (jumpPressed) queueJump(player.body);
    if (actionPressed) this.#useWave(player);
  }

  removePlayer(playerId) {
    const player = this.#players.get(playerId);
    if (!player?.alive) return;
    player.alive = false;
    player.knock = null;
  }

  step(dt, { live }) {
    const running = live !== false;

    if (running) {
      this.#elapsedMs += dt * 1000;
      this.#moveDome(dt);
    }

    const bodies = [...this.#players.values()].filter((p) => p.alive).map((p) => p.body);
    for (const player of this.#players.values()) {
      if (!player.alive) continue;
      this.#updateTimers(player, dt);
      this.#movePlayer(player, dt, bodies, running);
    }
    if (running) this.#updateOxygen(dt);
    const result = { events: this.#events, eliminations: this.#eliminations };
    // Les événements nés des entrées (setInput) sont conservés jusqu'au pas suivant.
    this.#events = [];
    this.#eliminations = [];
    return result;
  }

  getState() {
    return [...this.#players.values()].map((player) => ({
      id: player.id,
      x: round(player.body.x),
      y: round(player.body.y),
      z: round(player.body.z),
      ry: round(player.yaw + Math.PI),
      alive: player.alive,
      grounded: player.body.grounded,
      pitch: round(player.pitch),
      oxygen: round(player.alive ? player.oxygen : 0),
      inDome: player.alive && this.#inDome(player.body),
      cooldown: round(clamp(player.cooldown / RULES.wave.cooldownS, 0, 1)),
      knocked: player.knock !== null,
    }));
  }

  getGameState() {
    return {
      x: round(this.#dome.x),
      z: round(this.#dome.z),
      radius: round(this.#dome.radius),
      shrinking: this.#elapsedMs >= DOME.shrinkStartMs && this.#elapsedMs < DOME.shrinkEndMs,
    };
  }

  getSurvivorScore(playerId) {
    return this.#players.get(playerId)?.oxygen ?? 0;
  }

  #inDome(body) {
    return Math.hypot(body.x - this.#dome.x, body.z - this.#dome.z) < this.#dome.radius;
  }

  // Le dôme glisse vers un point tiré au hasard, en tournant progressivement : son trajet
  // est imprévisible mais jamais brusque.
  #moveDome(dt) {
    const dome = this.#dome;
    dome.radius = domeRadiusAt(this.#elapsedMs);
    if (!this.#shrinkAnnounced && this.#elapsedMs >= DOME.shrinkStartMs) {
      this.#shrinkAnnounced = true;
      this.#events.push({ type: 'domeShrink' });
    }

    if (!dome.goal || Math.hypot(dome.goal.x - dome.x, dome.goal.z - dome.z) < DOME.waypointReach) {
      dome.goal = this.#pickWaypoint(dome);
    }
    const wanted = Math.atan2(dome.goal.z - dome.z, dome.goal.x - dome.x);
    const turn = DOME.turnRate * dt;
    dome.heading = wrapAngle(
      dome.heading + clamp(wrapAngle(wanted - dome.heading), -turn, turn),
    );
    dome.x += Math.cos(dome.heading) * DOME.speed * dt;
    dome.z += Math.sin(dome.heading) * DOME.speed * dt;
    const limitX = DECK.halfX - DOME.margin;
    const limitZ = DECK.halfZ - DOME.margin;
    dome.x = clamp(dome.x, -limitX, limitX);
    dome.z = clamp(dome.z, -limitZ, limitZ);
  }

  #pickWaypoint(dome) {
    const limitX = DECK.halfX - DOME.margin;
    const limitZ = DECK.halfZ - DOME.margin;
    let best = { x: 0, z: 0 };
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const point = {
        x: (Math.random() * 2 - 1) * limitX,
        z: (Math.random() * 2 - 1) * limitZ,
      };
      best = point;
      if (Math.hypot(point.x - dome.x, point.z - dome.z) >= 12) break;
    }
    return best;
  }

  #updateTimers(player, dt) {
    const decrease = (value) => (value - dt > EPSILON ? value - dt : 0);
    player.cooldown = decrease(player.cooldown);
    player.pushedAgo += dt;
    if (player.pushedAgo > RULES.creditS) player.pusher = null;
  }

  #movePlayer(player, dt, bodies, running) {
    const { body } = player;
    let move = running ? worldMove(player.move, player.yaw) : { x: 0, z: 0 };
    let speed = RULES.speed;
    if (player.knock) {
      const spec = RULES.wave;
      player.knock.time += dt;
      const strength = Math.max(0, 1 - player.knock.time / spec.knockS);
      move = { x: player.knock.x, z: player.knock.z };
      speed = spec.knockSpeed * strength;
      body.vx = move.x * speed;
      body.vz = move.z * speed;
      if (player.knock.time >= spec.knockS) player.knock = null;
    }
    const { jumped } = stepBody(body, dt, move, speed, {
      boxes: BOXES,
      bounds: BOUNDS,
      floor: 0,
      others: bodies,
    });
    if (jumped) this.#events.push({ type: 'jump', playerId: player.id });
  }

  #useWave(player) {
    if (player.cooldown > 0) return;
    player.cooldown = RULES.wave.cooldownS;
    const forward = { x: -Math.sin(player.yaw), z: -Math.cos(player.yaw) };
    const { range, cone } = RULES.wave;
    const hits = [];
    for (const other of this.#players.values()) {
      if (other === player || !other.alive) continue;
      const dx = other.body.x - player.body.x;
      const dz = other.body.z - player.body.z;
      const distance = Math.hypot(dx, dz);
      if (distance > range || distance < EPSILON) continue;
      if ((dx * forward.x + dz * forward.z) / distance < cone) continue;
      if (
        player.body.y + BODY.standingHeight <= other.body.y ||
        other.body.y + BODY.standingHeight <= player.body.y
      ) {
        continue;
      }
      other.knock = { x: dx / distance, z: dz / distance, time: 0 };
      other.pusher = player.id;
      other.pushedAgo = 0;
      hits.push(other.id);
    }
    this.#events.push({
      type: 'wave',
      playerId: player.id,
      hits,
    });
  }

  // Dans le dôme, la jauge se recharge ; dehors, elle se vide. À zéro : élimination.
  #updateOxygen(dt) {
    const drain = (dt * 1000) / RULES.oxygenMs;
    const refill = (dt * 1000) / RULES.rechargeMs;
    for (const player of this.#players.values()) {
      if (!player.alive) continue;
      if (this.#inDome(player.body)) {
        player.oxygen = Math.min(1, player.oxygen + refill);
        continue;
      }
      player.oxygen = Math.max(0, player.oxygen - drain);
      if (player.oxygen > 0) continue;
      player.alive = false;
      player.knock = null;
      this.#eliminations.push({
        playerId: player.id,
        by: player.pusher,
        cause: 'radiation',
      });
    }
  }
}

export default Object.freeze({
  id: 'quarantine-zone',
  name: 'Zone de Quarantaine',
  durationMs: 120_000,
  rules: Object.freeze([
    'Pont d’un croiseur envahi par les radiations, en vue subjective. ZQSD ou flèches pour bouger, Espace pour sauter.',
    'Seul le dôme cyan vous protège : il se déplace sans prévenir et rétrécit au fil de la manche.',
    'Hors du dôme, votre oxygène tombe de 4 s à 0 et vous êtes éliminé. Rentrer dans le dôme le recharge.',
    'E ou clic gauche : onde répulsive (3,5 s de recharge). Elle projette les adversaires devant vous, sans dégâts : éjectez-les du dôme !',
    'Le dernier survivant gagne. À la fin du temps, le plus d’oxygène l’emporte.',
  ]),
  create(playerIds) {
    return new QuarantineRound(playerIds);
  },
});
