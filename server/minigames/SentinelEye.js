// « L'Œil de la Sentinelle » : « 1, 2, 3, Soleil » mortel en vue subjective. Une tourelle IA
// géante alterne phase verte (on court vers le terminal), alerte d'une seconde puis phase
// rouge : tout joueur exposé qui bouge ou tourne brusquement la caméra est touché. L'onde de
// brouillage fait glisser un adversaire en pleine phase rouge, ou protège d'un tir. Le serveur
// fait autorité sur les phases, les lignes de vue, les tirs et les arrivées.

import {
  BOUNDS,
  BOXES,
  FINISH_Z,
  SENTINEL,
  START_Z,
  VOLUME,
  describeArena,
} from './SentinelArena.js';
import { BODY, createBody, queueJump, stepBody, traceScenery } from './shared/boxPhysics.js';
import {
  aimDirection,
  clamp,
  forwardOf,
  round,
  shuffle,
  wrapAngle,
  worldMove,
} from './shared/fpsMath.js';

export const RULES = Object.freeze({
  hitPoints: 3,
  speed: 6.5,
  invulnerableS: 1.2,
  phases: Object.freeze({
    firstGreenS: 5,
    greenS: Object.freeze([3.5, 5.5]),
    alertS: 1,
    redS: Object.freeze([2.2, 3.8]),
    // Au début de la phase rouge, l'élan restant n'est pas puni pendant ce délai.
    graceS: 0.25,
  }),
  // Mouvement de caméra qui trahit : angle cumulé (lacet et tangage) sur une fenêtre glissante.
  turn: Object.freeze({ windowS: 0.25, limit: 0.7 }),
  // Vitesse horizontale au-dessus de laquelle un joueur est considéré en mouvement.
  moveSpeed: 0.8,
  knock: Object.freeze({ speed: 10, durationS: 0.25 }),
  jam: Object.freeze({
    cooldownS: 4,
    range: 14,
    // Cosinus du demi-angle de visée (15°).
    cone: 0.966,
    glideS: 0.6,
    glideSpeed: 8.5,
    // Un tir de la Sentinelle sur un joueur brouillé est crédité à l'auteur pendant ce délai.
    creditS: 5,
  }),
  shield: Object.freeze({ durationS: 0.8 }),
});

const EPSILON = 1e-6;
const randomBetween = ([low, high]) => low + Math.random() * (high - low);

class SentinelRound {
  #players = new Map();
  #events = [];
  #eliminations = [];
  #phase = 'green';
  #phaseLeft = RULES.phases.firstGreenS;
  #redElapsed = 0;
  #arrivals = 0;

  constructor(playerIds) {
    const order = shuffle(playerIds);
    const spacing = 2.4;
    order.forEach((id, index) => {
      const x = (index - (order.length - 1) / 2) * spacing;
      this.#players.set(id, {
        id,
        body: createBody({ x, y: 0, z: START_Z }),
        yaw: 0,
        pitch: 0,
        lastYaw: 0,
        lastPitch: 0,
        turnAcc: 0,
        move: { x: 0, z: 0 },
        alive: true,
        jumpHeld: false,
        actionHeld: false,
        hp: RULES.hitPoints,
        invulnerable: 0,
        // Rang d'arrivée (1 pour le premier), ou 0 tant que le joueur n'a pas atteint le terminal.
        saved: 0,
        shield: 0,
        cooldown: 0,
        exposed: false,
        knock: null,
        glide: null,
        jammedBy: null,
        jammedAgo: Infinity,
      });
    });
  }

  getSetup() {
    return {
      arena: describeArena(),
      hitPoints: RULES.hitPoints,
      eyeHeight: BODY.standingEye,
      speed: RULES.speed,
      alertMs: RULES.phases.alertS * 1000,
      jamCooldownMs: RULES.jam.cooldownS * 1000,
      jam: { range: RULES.jam.range, cone: RULES.jam.cone, glideMs: RULES.jam.glideS * 1000 },
      shieldMs: RULES.shield.durationS * 1000,
      invulnerableMs: RULES.invulnerableS * 1000,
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
    if (!live || player.saved) return;
    if (jumpPressed) queueJump(player.body);
    if (actionPressed) this.#useJam(player);
  }

  removePlayer(playerId) {
    const player = this.#players.get(playerId);
    if (!player?.alive) return;
    player.alive = false;
    player.knock = null;
    player.glide = null;
  }

  step(dt, { live }) {
    const running = live !== false;
    if (running) this.#advancePhase(dt);

    const bodies = [...this.#players.values()]
      .filter((player) => player.alive && !player.saved)
      .map((player) => player.body);
    for (const player of this.#players.values()) {
      if (!player.alive) continue;
      this.#updateTimers(player, dt);
      if (player.saved) continue;
      this.#movePlayer(player, dt, bodies, running);
      if (running) {
        this.#trackTurn(player, dt);
        this.#checkFinish(player);
      }
    }
    if (running && this.#phase === 'red') this.#fire();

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
      hp: player.alive ? player.hp : 0,
      invulnerable: player.invulnerable > 0,
      saved: player.saved > 0,
      rank: player.saved,
      shield: round(clamp(player.shield / RULES.shield.durationS, 0, 1)),
      exposed: player.exposed,
      cooldown: round(clamp(player.cooldown / RULES.jam.cooldownS, 0, 1)),
      gliding: player.glide !== null,
    }));
  }

  getGameState() {
    return { phase: this.#phase, phaseLeftMs: Math.max(0, Math.round(this.#phaseLeft * 1000)) };
  }

  // Les arrivés devant, par ordre d'arrivée, puis les autres selon leur avancée.
  getSurvivorScore(playerId) {
    const player = this.#players.get(playerId);
    if (!player) return 0;
    if (player.saved) return 1000 - player.saved;
    return clamp((START_Z - player.body.z) / (START_Z - FINISH_Z), 0, 1);
  }

  // La manche s'arrête quand plus personne n'est en course : tous arrivés ou éliminés.
  isOver() {
    return ![...this.#players.values()].some((player) => player.alive && !player.saved);
  }

  #advancePhase(dt) {
    this.#phaseLeft -= dt;
    if (this.#phase === 'red') this.#redElapsed += dt;
    if (this.#phaseLeft > 0) return;
    const phases = RULES.phases;
    if (this.#phase === 'green') {
      this.#phase = 'alert';
      this.#phaseLeft = phases.alertS;
      this.#events.push({ type: 'sentinelAlert' });
    } else if (this.#phase === 'alert') {
      this.#phase = 'red';
      this.#phaseLeft = randomBetween(phases.redS);
      this.#redElapsed = 0;
      for (const player of this.#players.values()) player.turnAcc = 0;
      this.#events.push({ type: 'sentinelRed' });
    } else {
      this.#phase = 'green';
      this.#phaseLeft = randomBetween(phases.greenS);
      this.#events.push({ type: 'sentinelGreen' });
    }
  }

  #updateTimers(player, dt) {
    const decrease = (value) => (value - dt > EPSILON ? value - dt : 0);
    player.cooldown = decrease(player.cooldown);
    player.invulnerable = decrease(player.invulnerable);
    player.shield = decrease(player.shield);
    player.jammedAgo += dt;
    if (player.jammedAgo > RULES.jam.creditS) player.jammedBy = null;
  }

  #movePlayer(player, dt, bodies, running) {
    const { body } = player;
    let move = running ? worldMove(player.move, player.yaw) : { x: 0, z: 0 };
    let speed = RULES.speed;
    if (player.knock) {
      const spec = RULES.knock;
      player.knock.time += dt;
      move = { x: player.knock.x, z: player.knock.z };
      speed = spec.speed * Math.max(0, 1 - player.knock.time / spec.durationS);
      body.vx = move.x * speed;
      body.vz = move.z * speed;
      if (player.knock.time >= spec.durationS) player.knock = null;
    } else if (player.glide) {
      const spec = RULES.jam;
      player.glide.time += dt;
      move = { x: player.glide.x, z: player.glide.z };
      speed = spec.glideSpeed;
      body.vx = move.x * speed;
      body.vz = move.z * speed;
      if (player.glide.time >= spec.glideS) player.glide = null;
    }
    const { jumped } = stepBody(body, dt, move, speed, {
      boxes: BOXES,
      bounds: BOUNDS,
      floor: 0,
      others: bodies,
    });
    if (jumped) this.#events.push({ type: 'jump', playerId: player.id });
  }

  // Angle de caméra balayé récemment : une fenêtre glissante qui oublie le passé.
  #trackTurn(player, dt) {
    const delta = Math.hypot(
      wrapAngle(player.yaw - player.lastYaw),
      player.pitch - player.lastPitch,
    );
    player.lastYaw = player.yaw;
    player.lastPitch = player.pitch;
    player.turnAcc = player.turnAcc * Math.exp(-dt / RULES.turn.windowS) + delta;
  }

  #checkFinish(player) {
    if (player.body.z > FINISH_Z) return;
    this.#arrivals += 1;
    player.saved = this.#arrivals;
    player.exposed = false;
    player.knock = null;
    player.glide = null;
    player.body.vx = 0;
    player.body.vz = 0;
    this.#events.push({ type: 'escaped', playerId: player.id });
  }

  // La Sentinelle voit-elle ce joueur ? Le buste ou la tête doivent dépasser du décor.
  #isVisible(player) {
    const { body } = player;
    return [1, 1.7].some((height) => {
      const target = { x: body.x, y: body.y + height, z: body.z };
      const dx = target.x - SENTINEL.x;
      const dy = target.y - SENTINEL.y;
      const dz = target.z - SENTINEL.z;
      const distance = Math.hypot(dx, dy, dz);
      const direction = { x: dx / distance, y: dy / distance, z: dz / distance };
      return traceScenery(SENTINEL, direction, BOXES, VOLUME) >= distance - 0.3;
    });
  }

  #isMoving(player) {
    const { body } = player;
    return (
      Math.hypot(body.vx, body.vz) > RULES.moveSpeed ||
      Math.hypot(player.move.x, player.move.z) > 0.15 ||
      !body.grounded
    );
  }

  // Phase rouge : chaque joueur exposé qui bouge ou tourne la caméra est verrouillé et touché.
  #fire() {
    const grace = this.#redElapsed < RULES.phases.graceS;
    for (const player of this.#players.values()) {
      player.exposed = false;
      if (!player.alive || player.saved) continue;
      const betrays = this.#isMoving(player) || player.turnAcc > RULES.turn.limit;
      if (!betrays || !this.#isVisible(player)) continue;
      // L'élan restant au début de la phase rouge n'est pas puni : seule une intention de
      // mouvement ou un coup de caméra l'est, une fois le délai de grâce passé.
      if (grace) continue;
      player.exposed = true;
      if (player.invulnerable > 0) continue;
      this.#hit(player);
    }
  }

  #hit(player) {
    player.invulnerable = RULES.invulnerableS;
    if (player.shield > 0) {
      player.shield = 0;
      this.#events.push({ type: 'sentinelHit', playerId: player.id, hp: player.hp, blocked: true });
      return;
    }
    player.hp -= 1;
    player.knock = { x: 0, z: 1, time: 0 };
    player.glide = null;
    this.#events.push({ type: 'sentinelHit', playerId: player.id, hp: player.hp, blocked: false });
    if (player.hp > 0) return;
    player.alive = false;
    player.knock = null;
    this.#eliminations.push({ playerId: player.id, by: player.jammedBy, cause: 'sentinel' });
  }

  // Onde de brouillage sur l'adversaire visé à portée moyenne, sinon micro-bouclier.
  #useJam(player) {
    if (player.cooldown > 0) return;
    player.cooldown = RULES.jam.cooldownS;
    const target = this.#aimedTarget(player);
    if (!target) {
      player.shield = RULES.shield.durationS;
      this.#events.push({ type: 'sentinelShield', playerId: player.id });
      return;
    }
    const forward = forwardOf(target.yaw);
    target.glide = { x: forward.x, z: forward.z, time: 0 };
    target.knock = null;
    target.jammedBy = player.id;
    target.jammedAgo = 0;
    this.#events.push({ type: 'jam', playerId: player.id, hits: [target.id] });
  }

  // Adversaire en course, devant le regard, à portée et sans décor entre les deux.
  #aimedTarget(player) {
    const origin = {
      x: player.body.x,
      y: player.body.y + BODY.standingEye,
      z: player.body.z,
    };
    const direction = aimDirection(player.yaw, player.pitch);
    let best = null;
    let bestDistance = Infinity;
    for (const other of this.#players.values()) {
      if (other === player || !other.alive || other.saved) continue;
      const dx = other.body.x - origin.x;
      const dy = other.body.y + 1 - origin.y;
      const dz = other.body.z - origin.z;
      const distance = Math.hypot(dx, dy, dz);
      if (distance > RULES.jam.range || distance < EPSILON) continue;
      const alignment = (dx * direction.x + dy * direction.y + dz * direction.z) / distance;
      if (alignment < RULES.jam.cone) continue;
      const toTarget = { x: dx / distance, y: dy / distance, z: dz / distance };
      if (traceScenery(origin, toTarget, BOXES, VOLUME) < distance - 0.3) continue;
      if (distance < bestDistance) {
        best = other;
        bestDistance = distance;
      }
    }
    return best;
  }
}

export default Object.freeze({
  id: 'sentinel-eye',
  name: 'L’Œil de la Sentinelle',
  durationMs: 60_000,
  rules: Object.freeze([
    'Salle des machines surveillée par une tourelle IA géante, en vue subjective. ZQSD ou flèches pour bouger, Espace pour sauter.',
    'Phase verte : courez vers le terminal d’arrêt. Quand l’œil passe à l’orange, un bip strident vous laisse 1 s pour vous figer.',
    'Phase rouge : tout joueur exposé qui bouge ou tourne brusquement la caméra est touché (3 points de vie). Cachez-vous derrière le décor.',
    'E ou clic gauche : onde de brouillage (4 s de recharge). Sur un adversaire visé, elle le fait glisser malgré lui ; sinon, elle vous protège d’un tir pendant 0,8 s.',
    'Les joueurs qui atteignent le terminal sont sauvés, classés par ordre d’arrivée.',
  ]),
  create(playerIds) {
    return new SentinelRound(playerIds);
  },
});
