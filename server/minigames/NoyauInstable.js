// « Noyau Instable » : patate chaude explosive en vue subjective, dans une salle de réacteur
// à deux niveaux. Un joueur porte le Noyau ; à la fin de son compte à rebours, il explose.
// Le serveur fait autorité sur les positions, les transferts et les explosions.

import {
  BOUNDS,
  BOXES,
  PAD_LAUNCH,
  SPAWNS,
  describeArena,
  floorAt,
  padAt,
} from './ReactorArena.js';
import { BODY, createBody, queueJump, stepBody } from './shared/boxPhysics.js';
import {
  clamp,
  forwardOf,
  normalize,
  round,
  shuffle,
  worldMove,
  yawToward,
} from './shared/fpsMath.js';

export const RULES = Object.freeze({
  // Compte à rebours d'un Noyau (ms), et durée minimale laissée à un Noyau réattribué
  // quand son porteur quitte la partie.
  bombMs: 15_000,
  minReassignMs: 5_000,
  speed: 7,
  carrierSpeed: 7 * 1.2,
  // Dash électrique du porteur.
  dash: Object.freeze({ cooldownS: 1.5, speed: 22, durationS: 0.22, reach: 1.45, cone: 0.35 }),
  // Bond d'esquive des autres joueurs.
  leap: Object.freeze({ cooldownS: 3, speed: 18, durationS: 0.18 }),
  // Après un transfert : le donneur ne peut pas être visé, et le receveur ne peut pas dasher.
  transferImmuneS: 0.8,
  transferLockS: 0.8,
  // Onde de l'explosion : repousse les voisins sans les blesser.
  blastRadius: 6,
  blastPush: 9,
  padCooldownS: 0.6,
});

const EPSILON = 1e-6;

class CoreRound {
  #players = new Map();
  #bomb = null;
  #started = false;
  #events = [];
  #eliminations = [];

  constructor(playerIds) {
    const spawns = shuffle(SPAWNS);
    playerIds.forEach((id, index) => {
      const spawn = spawns[index % spawns.length];
      this.#players.set(id, {
        id,
        body: createBody({ x: spawn.x, y: 0, z: spawn.z }),
        yaw: yawToward(-spawn.x, -spawn.z),
        pitch: 0,
        move: { x: 0, z: 0 },
        alive: true,
        jumpHeld: false,
        actionHeld: false,
        // Secondes avant que l'action (dash ou bond) soit de nouveau possible.
        cooldown: 0,
        // Dash ou bond en cours : { kind, time, x, z }.
        burst: null,
        immune: 0,
        padRest: 0,
      });
    });
  }

  getSetup() {
    return {
      arena: describeArena(),
      bombMs: RULES.bombMs,
      eyeHeight: BODY.standingEye,
      speed: RULES.speed,
      carrierSpeed: RULES.carrierSpeed,
      dashCooldownMs: RULES.dash.cooldownS * 1000,
      leapCooldownMs: RULES.leap.cooldownS * 1000,
      blastRadius: RULES.blastRadius,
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
    if (actionPressed) this.#useAction(player);
  }

  // Un départ vaut élimination ; si le joueur portait le Noyau, il passe à un autre survivant.
  removePlayer(playerId) {
    const player = this.#players.get(playerId);
    if (!player?.alive) return;
    player.alive = false;
    player.burst = null;
    if (this.#bomb?.carrier === playerId) {
      const remaining = Math.max(this.#bomb.remainingMs, RULES.minReassignMs);
      this.#bomb = null;
      const survivors = [...this.#players.values()].filter((other) => other.alive);
      if (survivors.length >= 2) this.#assignBomb(remaining, 'next');
    }
  }

  step(dt, { live }) {

    if (live !== false) {
      if (!this.#started) {
        this.#started = true;
        this.#assignBomb(RULES.bombMs, 'start');
      }
    }

    const bodies = [...this.#players.values()].filter((p) => p.alive).map((p) => p.body);
    for (const player of this.#players.values()) {
      if (!player.alive) continue;
      this.#updateTimers(player, dt);
      this.#movePlayer(player, dt, bodies, live !== false);
    }

    if (live !== false && this.#bomb) {
      this.#bomb.remainingMs -= dt * 1000;
      if (this.#bomb.remainingMs <= 0) this.#explode();
    }
    const result = { events: this.#events, eliminations: this.#eliminations };
    // Les événements nés des entrées (setInput) sont conservés jusqu'au pas suivant.
    this.#events = [];
    this.#eliminations = [];
    return result;
  }

  getState() {
    return [...this.#players.values()].map((player) => {
      const carrier = this.#bomb?.carrier === player.id;
      const total = carrier ? RULES.dash.cooldownS : RULES.leap.cooldownS;
      return {
        id: player.id,
        x: round(player.body.x),
        y: round(player.body.y),
        z: round(player.body.z),
        ry: round(player.yaw + Math.PI),
        alive: player.alive,
        grounded: player.body.grounded,
        pitch: round(player.pitch),
        carrier: player.alive && carrier,
        cooldown: round(clamp(player.cooldown / total, 0, 1)),
        bursting: player.burst !== null,
        immune: player.alive && player.immune > 0,
      };
    });
  }

  getGameState() {
    return {
      carrier: this.#bomb?.carrier ?? null,
      remainingMs: this.#bomb ? Math.max(0, Math.round(this.#bomb.remainingMs)) : 0,
      totalMs: RULES.bombMs,
    };
  }

  #useAction(player) {
    if (player.cooldown > 0 || player.burst) return;
    const carrier = this.#bomb?.carrier === player.id;
    const direction = this.#actionDirection(player, carrier);
    if (carrier) {
      player.cooldown = RULES.dash.cooldownS;
      player.burst = { kind: 'dash', time: 0, ...direction };
      this.#events.push({ type: 'dash', playerId: player.id });
    } else {
      player.cooldown = RULES.leap.cooldownS;
      player.burst = { kind: 'leap', time: 0, ...direction };
      this.#events.push({ type: 'leap', playerId: player.id });
    }
  }

  // Le dash part droit devant ; le bond suit le mouvement demandé, ou le regard à l'arrêt.
  #actionDirection(player, carrier) {
    const forward = forwardOf(player.yaw);
    if (carrier) return forward;
    const wanted = worldMove(player.move, player.yaw);
    const direction = normalize(wanted.x, wanted.z);
    return direction.x === 0 && direction.z === 0 ? forward : direction;
  }

  #updateTimers(player, dt) {
    const decrease = (value) => (value - dt > EPSILON ? value - dt : 0);
    player.cooldown = decrease(player.cooldown);
    player.immune = decrease(player.immune);
    player.padRest = decrease(player.padRest);
  }

  #movePlayer(player, dt, bodies, live) {
    const { body } = player;
    let move = { x: 0, z: 0 };
    let speed = this.#bomb?.carrier === player.id ? RULES.carrierSpeed : RULES.speed;
    if (live) move = worldMove(player.move, player.yaw);

    if (player.burst) {
      const spec = player.burst.kind === 'dash' ? RULES.dash : RULES.leap;
      player.burst.time += dt;
      move = { x: player.burst.x, z: player.burst.z };
      speed = spec.speed;
      body.vx = move.x * speed;
      body.vz = move.z * speed;
    }

    const floor = floorAt(body.x + body.vx * dt, body.z + body.vz * dt);
    const wasGrounded = body.grounded;
    const { jumped } = stepBody(body, dt, move, speed, {
      boxes: BOXES,
      bounds: BOUNDS,
      floor,
      others: bodies,
    });
    if (jumped) this.#events.push({ type: 'jump', playerId: player.id });

    // Descente d'une rampe : l'avatar reste collé au sol.
    const below = floorAt(body.x, body.z);
    if (wasGrounded && !jumped && body.vy <= 0 && body.y > below && body.y - below <= 0.6) {
      // Sur le dessus d'une boîte, l'avatar n'est pas recollé au sol.
      if (!this.#isOverBox(body)) {
        body.y = below;
        body.vy = 0;
        body.grounded = true;
      }
    }

    this.#touchPad(player);
    if (player.burst) this.#continueBurst(player);
  }

  #isOverBox(body) {
    return BOXES.some(
      (box) =>
        body.x + BODY.radius > box.x0 &&
        body.x - BODY.radius < box.x1 &&
        body.z + BODY.radius > box.z0 &&
        body.z - BODY.radius < box.z1 &&
        Math.abs(body.y - box.y1) < 0.05,
    );
  }

  #touchPad(player) {
    const { body } = player;
    if (!body.grounded || player.padRest > 0 || body.y > 0.3) return;
    const pad = padAt(body.x, body.z);
    if (!pad) return;
    body.vy = PAD_LAUNCH;
    body.grounded = false;
    body.coyote = 0;
    body.vx += pad.pushX;
    body.vz += pad.pushZ;
    player.padRest = RULES.padCooldownS;
    this.#events.push({ type: 'pad', playerId: player.id, x: pad.x, z: pad.z });
  }

  // Un dash qui touche un adversaire devant le porteur lui passe le Noyau.
  #continueBurst(player) {
    const { burst } = player;
    const spec = burst.kind === 'dash' ? RULES.dash : RULES.leap;
    if (burst.kind === 'dash' && this.#bomb?.carrier === player.id) {
      const target = this.#dashTarget(player, burst);
      if (target) {
        this.#transfer(player, target);
        player.burst = null;
        return;
      }
    }
    if (burst.time >= spec.durationS) player.burst = null;
  }

  #dashTarget(player, burst) {
    let best = null;
    let bestDistance = Infinity;
    for (const other of this.#players.values()) {
      if (other === player || !other.alive || other.immune > 0) continue;
      const dx = other.body.x - player.body.x;
      const dz = other.body.z - player.body.z;
      const distance = Math.hypot(dx, dz);
      if (distance > RULES.dash.reach || distance < EPSILON) continue;
      if (
        player.body.y + BODY.standingHeight <= other.body.y ||
        other.body.y + BODY.standingHeight <= player.body.y
      ) {
        continue;
      }
      if ((dx * burst.x + dz * burst.z) / distance < RULES.dash.cone) continue;
      if (distance < bestDistance) {
        best = other;
        bestDistance = distance;
      }
    }
    return best;
  }

  #transfer(from, to) {
    this.#bomb.carrier = to.id;
    this.#bomb.lastPasser = from.id;
    from.immune = RULES.transferImmuneS;
    from.cooldown = Math.min(from.cooldown, 0.5);
    to.cooldown = Math.max(to.cooldown, RULES.transferLockS);
    this.#events.push({ type: 'bombPass', from: from.id, to: to.id });
  }

  #assignBomb(remainingMs, reason) {
    const alive = [...this.#players.values()].filter((player) => player.alive);
    if (alive.length === 0) return;
    const carrier = alive[Math.floor(Math.random() * alive.length)];
    this.#bomb = { carrier: carrier.id, remainingMs, lastPasser: null };
    carrier.cooldown = Math.max(carrier.cooldown, 0.5);
    this.#events.push({ type: 'bombStart', playerId: carrier.id, ms: remainingMs, reason });
  }

  #explode() {
    const victim = this.#players.get(this.#bomb.carrier);
    const by = this.#bomb.lastPasser;
    this.#bomb = null;
    victim.alive = false;
    victim.burst = null;
    const { x, y, z } = victim.body;
    this.#events.push({
      type: 'explosion',
      playerId: victim.id,
      x: round(x),
      y: round(y),
      z: round(z),
      radius: RULES.blastRadius,
    });
    this.#eliminations.push({ playerId: victim.id, by, cause: 'explosion' });

    // L'onde de choc repousse les voisins.
    for (const other of this.#players.values()) {
      if (!other.alive) continue;
      const dx = other.body.x - x;
      const dz = other.body.z - z;
      const distance = Math.hypot(dx, dz);
      if (distance >= RULES.blastRadius) continue;
      const push = RULES.blastPush * (1 - distance / RULES.blastRadius);
      const direction = distance < EPSILON ? { x: 1, z: 0 } : { x: dx / distance, z: dz / distance };
      other.body.vx += direction.x * push;
      other.body.vz += direction.z * push;
    }

    const survivors = [...this.#players.values()].filter((player) => player.alive);
    if (survivors.length >= 2) this.#assignBomb(RULES.bombMs, 'next');
  }
}

export default Object.freeze({
  id: 'unstable-core',
  name: 'Noyau Instable',
  durationMs: 150_000,
  rules: Object.freeze([
    'Salle de réacteur à deux niveaux, en vue subjective. ZQSD ou flèches pour bouger, Espace pour sauter.',
    'Un joueur porte le Noyau Instable : 15 s avant l’explosion. Il court 20 % plus vite et brille en rouge.',
    'Porteur : E ou clic gauche, dash électrique. Toucher un adversaire lui passe le Noyau (le temps restant continue).',
    'Autres joueurs : E ou clic gauche, bond d’esquive (3 s de recharge). Les tremplins lumineux vous propulsent vers les passerelles.',
    'À zéro, le porteur explose et une nouvelle bombe de 15 s apparaît sur un autre survivant. Le dernier en vie gagne.',
  ]),
  create(playerIds) {
    return new CoreRound(playerIds);
  },
});
