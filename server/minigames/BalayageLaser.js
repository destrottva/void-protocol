// « Balayage Laser » : survie et réflexes en vue subjective, dans un anneau de confinement
// dont le pilier central émet des faisceaux rotatifs. Les faisceaux bas se sautent, les
// faisceaux hauts se passent en glissade ; des dalles du sol s'électrifient par salves.
// Le serveur fait autorité sur les positions, les faisceaux, les dalles et les dégâts.

import {
  ALARM_MS,
  ARENA,
  BEAM,
  BOUNDS,
  BOXES,
  PHASE_MS,
  START_DELAY_MS,
  TILE_COUNT,
  TILE_LIVE_MS,
  TILE_WARN_MS,
  angleGap,
  describeArena,
  directionOf,
  phaseSpec,
  tileAt,
  volleysOf,
} from './LaserArena.js';
import {
  BODY,
  createBody,
  heightOf,
  queueJump,
  setCrouched,
  stepBody,
} from './shared/boxPhysics.js';
import { clamp, forwardOf, normalize, round, shuffle, worldMove, yawToward } from './shared/fpsMath.js';

export const RULES = Object.freeze({
  hitPoints: 3,
  invulnerableS: 1,
  speed: 6.5,
  slide: Object.freeze({ durationS: 0.7, cooldownS: 1.2, speed: 8.5 }),
  spawnRadius: 12,
});

const EPSILON = 1e-6;

class LaserRound {
  #players = new Map();
  #events = [];
  #eliminations = [];
  // Temps de jeu écoulé depuis le « GO » (ms) et angle de base des faisceaux (rad, cumulé).
  #elapsedMs = 0;
  #base = 0;
  #phase = -1;
  #spec = null;
  #alarmed = false;
  #volleys = [];
  // État de chaque dalle : 0 inactive, 1 alerte, 2 décharge.
  #tiles = new Array(TILE_COUNT).fill(0);

  constructor(playerIds) {
    const order = shuffle(playerIds);
    order.forEach((id, index) => {
      const angle = (index / order.length) * Math.PI * 2 + Math.random() * 0.2;
      const x = Math.cos(angle) * RULES.spawnRadius;
      const z = Math.sin(angle) * RULES.spawnRadius;
      this.#players.set(id, {
        id,
        body: createBody({ x, y: 0, z }),
        yaw: yawToward(-x, -z),
        pitch: 0,
        move: { x: 0, z: 0 },
        alive: true,
        jumpHeld: false,
        actionHeld: false,
        hp: RULES.hitPoints,
        invulnerable: 0,
        // Glissade en cours : { time, x, z }, et temps avant la suivante.
        slide: null,
        cooldown: 0,
      });
    });
  }

  getSetup() {
    return {
      arena: describeArena(),
      hitPoints: RULES.hitPoints,
      eyeHeight: BODY.standingEye,
      crouchedEye: BODY.crouchedEye,
      speed: RULES.speed,
      slideCooldownMs: RULES.slide.cooldownS * 1000,
      slideDurationMs: RULES.slide.durationS * 1000,
      phaseMs: PHASE_MS,
      startDelayMs: START_DELAY_MS,
      alarmMs: ALARM_MS,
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
    if (!live) return;
    if (jumpPressed) queueJump(player.body);
    if (actionPressed) this.#startSlide(player);
  }

  removePlayer(playerId) {
    const player = this.#players.get(playerId);
    if (!player?.alive) return;
    player.alive = false;
    player.slide = null;
  }

  step(dt, { live }) {
    const running = live !== false;

    if (running) {
      const previousBase = this.#base;
      this.#advanceSchedule(dt);
      this.#advanceBeams(dt);
      this.#advanceTiles(dt);
      this.#movePlayers(dt, true);
      this.#applyDamage(previousBase);
    } else {
      this.#movePlayers(dt, false);
    }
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
      invulnerable: player.alive && player.invulnerable > 0,
      crouched: player.body.crouched,
      sliding: player.slide !== null,
      cooldown: round(clamp(player.cooldown / RULES.slide.cooldownS, 0, 1)),
    }));
  }

  getGameState() {
    const spec = this.#spec;
    return {
      phase: this.#phase,
      active: this.#phase >= 0,
      angle: round(this.#base),
      speed: spec ? spec.speed : 0,
      dir: spec ? spec.dir : 1,
      beams: spec ? spec.beams.map(({ offset, kind }) => ({ offset: round(offset), kind })) : [],
      alarm: this.#alarmed,
      phaseLeftMs: this.#phase >= 0 ? Math.max(0, this.#phaseEnd() - this.#elapsedMs) : 0,
      tiles: this.#tiles.map((state) => '.wx'[state]).join(''),
    };
  }

  getSurvivorScore(playerId) {
    return this.#players.get(playerId)?.hp ?? 0;
  }

  #phaseEnd() {
    return START_DELAY_MS + (this.#phase + 1) * PHASE_MS;
  }

  // Passage de phase, alarme avant une inversion de sens, lancement des salves de dalles.
  #advanceSchedule(dt) {
    this.#elapsedMs += dt * 1000;
    const sinceStart = this.#elapsedMs - START_DELAY_MS;
    if (sinceStart < 0) return;

    const phase = Math.floor(sinceStart / PHASE_MS);
    if (phase !== this.#phase) {
      this.#phase = phase;
      this.#spec = phaseSpec(phase);
      this.#alarmed = false;
      this.#volleys = volleysOf(phase).map((volley) => ({ ...volley, fired: false, tiles: [] }));
      this.#events.push({
        type: 'laserPhase',
        phase,
        speed: round(this.#spec.speed),
        dir: this.#spec.dir,
      });
    }

    const intoPhase = sinceStart - phase * PHASE_MS;
    const reverses = directionOf(phase + 1) !== directionOf(phase);
    if (reverses && !this.#alarmed && intoPhase >= PHASE_MS - ALARM_MS) {
      this.#alarmed = true;
      this.#events.push({ type: 'laserAlarm' });
    }

    for (const volley of this.#volleys) {
      if (!volley.fired && intoPhase >= volley.atMs) this.#fireVolley(volley, sinceStart);
    }
  }

  #fireVolley(volley, sinceStart) {
    volley.fired = true;
    const free = [];
    for (let index = 0; index < TILE_COUNT; index += 1) {
      if (this.#tiles[index] === 0) free.push(index);
    }
    volley.tiles = shuffle(free).slice(0, volley.count);
    volley.startedAt = sinceStart;
    for (const index of volley.tiles) this.#tiles[index] = 1;
    this.#events.push({ type: 'tilesWarn', tiles: [...volley.tiles] });
  }

  #advanceBeams(dt) {
    if (!this.#spec) return;
    // Le sens s'inverse à la phase suivante : l'angle de base reste continu.
    this.#base += this.#spec.dir * this.#spec.speed * dt;
  }

  #advanceTiles() {
    const sinceStart = this.#elapsedMs - START_DELAY_MS;
    for (const volley of this.#volleys) {
      if (!volley.fired || volley.tiles.length === 0) continue;
      const age = sinceStart - volley.startedAt;
      if (age >= TILE_WARN_MS + TILE_LIVE_MS) {
        for (const index of volley.tiles) this.#tiles[index] = 0;
        volley.tiles = [];
      } else if (age >= TILE_WARN_MS && this.#tiles[volley.tiles[0]] === 1) {
        for (const index of volley.tiles) this.#tiles[index] = 2;
        this.#events.push({ type: 'tilesZap', tiles: [...volley.tiles] });
      }
    }
  }

  #startSlide(player) {
    if (player.cooldown > 0 || player.slide || !player.body.grounded) return;
    const wanted = worldMove(player.move, player.yaw);
    const direction = normalize(wanted.x, wanted.z);
    const heading =
      direction.x === 0 && direction.z === 0 ? forwardOf(player.yaw) : direction;
    player.slide = { time: 0, x: heading.x, z: heading.z };
    player.cooldown = RULES.slide.cooldownS;
    setCrouched(player.body, true, BOXES, this.#bodies());
    this.#events.push({ type: 'slide', playerId: player.id });
  }

  #bodies() {
    return [...this.#players.values()].filter((p) => p.alive).map((p) => p.body);
  }

  #movePlayers(dt, running) {
    const bodies = this.#bodies();
    for (const player of this.#players.values()) {
      if (!player.alive) continue;
      const decrease = (value) => (value - dt > EPSILON ? value - dt : 0);
      player.cooldown = decrease(player.cooldown);
      player.invulnerable = decrease(player.invulnerable);

      const { body } = player;
      let move = running ? worldMove(player.move, player.yaw) : { x: 0, z: 0 };
      let speed = RULES.speed;
      if (player.slide) {
        player.slide.time += dt;
        move = { x: player.slide.x, z: player.slide.z };
        speed = RULES.slide.speed;
        if (player.slide.time >= RULES.slide.durationS) {
          player.slide = null;
        }
      } else if (body.crouched) {
        setCrouched(body, false, BOXES, bodies);
      }

      const { jumped } = stepBody(body, dt, move, speed, {
        boxes: BOXES,
        bounds: BOUNDS,
        floor: 0,
        others: bodies,
      });
      if (jumped) this.#events.push({ type: 'jump', playerId: player.id });
      this.#keepInside(body);
    }
  }

  // Le champ d'énergie est un cercle : on ramène le centre de l'avatar sur le bord.
  #keepInside(body) {
    const distance = Math.hypot(body.x, body.z);
    if (distance <= ARENA.walkRadius) return;
    const nx = body.x / distance;
    const nz = body.z / distance;
    body.x = nx * ARENA.walkRadius;
    body.z = nz * ARENA.walkRadius;
    const outward = body.vx * nx + body.vz * nz;
    if (outward > 0) {
      body.vx -= outward * nx;
      body.vz -= outward * nz;
    }
  }

  #applyDamage(previousBase) {
    for (const player of this.#players.values()) {
      if (!player.alive || player.invulnerable > 0) continue;
      const source = this.#hitSource(player, previousBase);
      if (!source) continue;
      player.hp -= 1;
      player.invulnerable = RULES.invulnerableS;
      this.#events.push({
        type: 'laserHit',
        playerId: player.id,
        source,
        hp: Math.max(0, player.hp),
      });
      if (player.hp <= 0) {
        player.alive = false;
        player.slide = null;
        this.#eliminations.push({ playerId: player.id, by: null, cause: 'laser' });
      }
    }
  }

  // 'beam', 'floor' ou null. Le test d'un faisceau couvre l'arc balayé pendant le pas, pour
  // qu'une rotation rapide ne le fasse pas traverser un joueur sans le toucher.
  #hitSource(player, previousBase) {
    const { body } = player;
    if (this.#spec) {
      const distance = Math.hypot(body.x, body.z);
      const half = Math.atan2(BEAM.halfWidth + BODY.radius, Math.max(distance, 0.1));
      const top = body.y + heightOf(body);
      for (const { offset, kind } of this.#spec.beams) {
        const range = kind === 'low' ? BEAM.low : BEAM.high;
        if (body.y >= range.y1 || top <= range.y0) continue;
        const now = angleGap(this.#base + offset, body.x, body.z);
        const before = angleGap(previousBase + offset, body.x, body.z);
        const crossed = now * before < 0 && Math.abs(now) < Math.PI / 2 && Math.abs(before) < Math.PI / 2;
        if (Math.abs(now) < half || Math.abs(before) < half || crossed) return 'beam';
      }
    }
    if (body.grounded && body.y < 0.25) {
      const tile = tileAt(body.x, body.z);
      if (tile >= 0 && this.#tiles[tile] === 2) return 'floor';
    }
    return null;
  }
}

export default Object.freeze({
  id: 'laser-sweep',
  name: 'Balayage Laser',
  durationMs: 120_000,
  rules: Object.freeze([
    'Anneau de confinement en vue subjective. ZQSD ou flèches pour bouger, Espace pour sauter.',
    'Le pilier central balaie l’arène de faisceaux rouges. Faisceau bas : sautez. Faisceau haut : E ou clic gauche pour glisser dessous.',
    'Chaque joueur a 3 points de vie. Un laser ou une dalle électrifiée en retire 1, puis 1 s d’invulnérabilité.',
    'Toutes les 10 s, la rotation accélère, le sens peut s’inverser (alarme 1,5 s avant) et des dalles s’électrifient : orange, puis décharge.',
    'Le dernier survivant gagne. À la fin du temps, le plus de points de vie l’emporte.',
  ]),
  create(playerIds) {
    return new LaserRound(playerIds);
  },
});
