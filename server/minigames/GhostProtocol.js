// « Protocole Fantôme » : infiltration en vue subjective dans un labyrinthe de coursives
// presque noir. Courir fait du bruit (anneaux au sol, pas métalliques) ; rester immobile ou
// avancer accroupi rend quasi invisible. Le sonar révèle les silhouettes proches à travers les
// murs, puis la ruée plasma élimine d'un contact. Le serveur fait autorité sur les positions,
// les révélations, la ruée et les éliminations.

import { BOUNDS, describeArena, generateArena, pickSpawns } from './GhostArena.js';
import { BODY, createBody, queueJump, setCrouched, stepBody } from './shared/boxPhysics.js';
import { clamp, forwardOf, round, shuffle, worldMove, yawToward } from './shared/fpsMath.js';

export const RULES = Object.freeze({
  speed: 6.2,
  // Maj maintenue : déplacement accroupi et silencieux.
  sneakSpeed: 2.8,
  // Au-dessus de cette vitesse horizontale, un joueur qui ne se faufile pas fait du bruit.
  noiseSpeed: 1.2,
  sonar: Object.freeze({
    cooldownS: 3.5,
    // Durée de l'impulsion, puis temps pendant lequel la ruée reste armée.
    pulseS: 0.5,
    armedS: 1.5,
    range: 26,
    revealS: 1.5,
    // Le lanceur ralentit pendant l'impulsion.
    slow: 0.35,
  }),
  dash: Object.freeze({ speed: 23, durationS: 0.4, reach: 1.15, revealS: 1 }),
  // Anti-camping : après `startMs`, un flash rouge révèle tout le monde toutes les `everyMs`.
  flash: Object.freeze({ startMs: 45_000, everyMs: 5_000, revealS: 1.2 }),
});

const EPSILON = 1e-6;

class GhostRound {
  #players = new Map();
  #events = [];
  #eliminations = [];
  #arena = generateArena();
  #elapsedMs = 0;
  #flashes = 0;

  constructor(playerIds) {
    const order = shuffle(playerIds);
    const spawns = pickSpawns(this.#arena, order.length);
    order.forEach((id, index) => {
      const { x, z } = spawns[index];
      this.#players.set(id, {
        id,
        body: createBody({ x, y: 0, z }),
        yaw: yawToward(-x, -z),
        pitch: 0,
        move: { x: 0, z: 0 },
        alive: true,
        jumpHeld: false,
        actionHeld: false,
        sneak: false,
        noisy: false,
        // Temps restant pendant lequel la silhouette est révélée à tous.
        revealed: 0,
        cooldown: 0,
        // Impulsion en cours : { time, hit: Set }, ou null.
        sonar: null,
        // Temps restant pendant lequel la ruée est armée.
        armed: 0,
        // Ruée en cours : { time, x, z }, ou null.
        dash: null,
      });
    });
  }

  getSetup() {
    return {
      arena: describeArena(this.#arena),
      eyeHeight: BODY.standingEye,
      crouchedEye: BODY.crouchedEye,
      speed: RULES.speed,
      sneakSpeed: RULES.sneakSpeed,
      sonar: {
        range: RULES.sonar.range,
        pulseMs: RULES.sonar.pulseS * 1000,
        revealMs: RULES.sonar.revealS * 1000,
        cooldownMs: RULES.sonar.cooldownS * 1000,
      },
      dash: { durationMs: RULES.dash.durationS * 1000, speed: RULES.dash.speed },
      flash: { startMs: RULES.flash.startMs, everyMs: RULES.flash.everyMs },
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
    player.sneak = Boolean(input.sprint);

    const jumpPressed = input.jump && !player.jumpHeld;
    const actionPressed = input.action && !player.actionHeld;
    player.jumpHeld = input.jump;
    player.actionHeld = input.action;
    if (!live) return;
    if (jumpPressed) queueJump(player.body);
    if (actionPressed) this.#pressAction(player);
  }

  removePlayer(playerId) {
    const player = this.#players.get(playerId);
    if (!player?.alive) return;
    this.#kill(player);
  }

  step(dt, { live }) {
    const running = live !== false;
    if (running) {
      this.#elapsedMs += dt * 1000;
      this.#updateFlash();
    }

    const bodies = [...this.#players.values()].filter((p) => p.alive).map((p) => p.body);
    for (const player of this.#players.values()) {
      if (!player.alive) continue;
      this.#updateTimers(player, dt);
      this.#movePlayer(player, dt, bodies, running);
    }
    if (running) {
      this.#advanceSonar(dt);
      this.#resolveDashes();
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
      crouched: player.body.crouched,
      noisy: player.alive && player.noisy,
      revealed: round(player.alive ? clamp(player.revealed / RULES.sonar.revealS, 0, 1) : 0),
      ability: this.#abilityOf(player),
      cooldown: round(clamp(player.cooldown / RULES.sonar.cooldownS, 0, 1)),
    }));
  }

  getGameState() {
    const { startMs, everyMs } = RULES.flash;
    const next =
      this.#elapsedMs < startMs
        ? startMs
        : startMs + (Math.floor((this.#elapsedMs - startMs) / everyMs) + 1) * everyMs;
    return { nextFlashMs: Math.round(next - this.#elapsedMs) };
  }

  #abilityOf(player) {
    if (player.dash) return 'dash';
    if (player.sonar) return 'sonar';
    if (player.armed > 0) return 'armed';
    return 'idle';
  }

  #kill(player) {
    player.alive = false;
    player.sonar = null;
    player.dash = null;
    player.armed = 0;
    player.noisy = false;
  }

  #updateTimers(player, dt) {
    const decrease = (value) => (value - dt > EPSILON ? value - dt : 0);
    player.cooldown = decrease(player.cooldown);
    player.revealed = decrease(player.revealed);
    player.armed = decrease(player.armed);
  }

  // Flash rouge global : tous les survivants sont révélés quelques instants.
  #updateFlash() {
    const { startMs, everyMs, revealS } = RULES.flash;
    if (this.#elapsedMs < startMs + this.#flashes * everyMs) return;
    this.#flashes += 1;
    for (const player of this.#players.values()) {
      if (player.alive) player.revealed = Math.max(player.revealed, revealS);
    }
    this.#events.push({ type: 'redFlash' });
  }

  #movePlayer(player, dt, bodies, running) {
    const { body } = player;
    setCrouched(body, player.sneak && !player.dash, this.#arena.boxes, bodies);

    let move = running ? worldMove(player.move, player.yaw) : { x: 0, z: 0 };
    let speed = body.crouched ? RULES.sneakSpeed : RULES.speed;
    if (player.sonar) speed *= RULES.sonar.slow;
    if (player.dash) {
      const spec = RULES.dash;
      player.dash.time += dt;
      move = { x: player.dash.x, z: player.dash.z };
      speed = spec.speed;
      body.vx = move.x * speed;
      body.vz = move.z * speed;
    }

    const { jumped } = stepBody(body, dt, move, speed, {
      boxes: this.#arena.boxes,
      bounds: BOUNDS,
      floor: 0,
      others: bodies,
    });
    if (jumped) this.#events.push({ type: 'jump', playerId: player.id });

    if (player.dash) {
      const blocked = player.dash.time > 0.1 && Math.hypot(body.vx, body.vz) < 6;
      if (player.dash.time >= RULES.dash.durationS || blocked) player.dash = null;
    }
    const horizontal = Math.hypot(body.vx, body.vz);
    player.noisy = Boolean(
      running && (player.dash || (!body.crouched && horizontal > RULES.noiseSpeed)),
    );
  }

  // Premier appui : sonar. Appui suivant, ruée armée : ruée plasma dans le sens du regard.
  #pressAction(player) {
    if (player.dash || player.sonar) return;
    if (player.armed > 0) {
      this.#startDash(player);
      return;
    }
    if (player.cooldown > 0) return;
    player.cooldown = RULES.sonar.cooldownS;
    player.sonar = { time: 0, hit: new Set() };
    player.revealed = Math.max(player.revealed, RULES.sonar.revealS);
    this.#events.push({
      type: 'sonar',
      playerId: player.id,
      x: round(player.body.x),
      z: round(player.body.z),
    });
  }

  #startDash(player) {
    const forward = forwardOf(player.yaw);
    player.armed = 0;
    player.dash = { time: 0, x: forward.x, z: forward.z };
    player.revealed = Math.max(player.revealed, RULES.dash.revealS);
    player.body.crouched = false;
    this.#events.push({ type: 'ghostDash', playerId: player.id });
  }

  // L'onde grandit jusqu'à la portée : chaque joueur qu'elle atteint est révélé.
  #advanceSonar(dt) {
    const { pulseS, range, revealS, armedS } = RULES.sonar;
    for (const player of this.#players.values()) {
      if (!player.alive || !player.sonar) continue;
      player.sonar.time += dt;
      const radius = range * Math.min(1, player.sonar.time / pulseS);
      for (const other of this.#players.values()) {
        if (other === player || !other.alive || player.sonar.hit.has(other.id)) continue;
        const distance = Math.hypot(other.body.x - player.body.x, other.body.z - player.body.z);
        if (distance > radius) continue;
        player.sonar.hit.add(other.id);
        other.revealed = Math.max(other.revealed, revealS);
      }
      if (player.sonar.time >= pulseS) {
        player.sonar = null;
        player.armed = armedS;
      }
    }
  }

  // Un contact pendant la ruée élimine. Les contacts sont jugés sur les positions du même pas :
  // deux ruées qui se percutent éliminent les deux joueurs.
  #resolveDashes() {
    const kills = [];
    for (const player of this.#players.values()) {
      if (!player.alive || !player.dash) continue;
      for (const other of this.#players.values()) {
        if (other === player || !other.alive) continue;
        if (Math.hypot(other.body.x - player.body.x, other.body.z - player.body.z) > RULES.dash.reach) {
          continue;
        }
        if (
          player.body.y + BODY.standingHeight <= other.body.y ||
          other.body.y + BODY.standingHeight <= player.body.y
        ) {
          continue;
        }
        kills.push({ victim: other, by: player.id });
      }
    }
    for (const { victim, by } of kills) {
      if (!victim.alive) continue;
      this.#kill(victim);
      this.#eliminations.push({ playerId: victim.id, by, cause: 'plasma' });
    }
  }
}

export default Object.freeze({
  id: 'ghost-protocol',
  name: 'Protocole Fantôme',
  durationMs: 70_000,
  rules: Object.freeze([
    'Labyrinthe de coursives presque noir, en vue subjective. ZQSD ou flèches pour bouger, Espace pour sauter.',
    'Courir fait du bruit : anneaux lumineux au sol et pas métalliques. Immobile, ou accroupi en maintenant Maj, vous êtes quasi invisible.',
    'E ou clic gauche : sonar (3,5 s de recharge). Il révèle à travers les murs les silhouettes proches, mais révèle aussi votre position.',
    'Juste après le sonar, un second appui lance la ruée plasma dans la direction du regard : toucher un adversaire l’élimine.',
    'Après 45 s, un flash rouge révèle tout le monde toutes les 5 s. Le dernier survivant gagne.',
  ]),
  create(playerIds) {
    return new GhostRound(playerIds);
  },
});
