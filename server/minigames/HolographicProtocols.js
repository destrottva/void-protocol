// Mini-jeu « Protocoles Holographiques » : une grille de 9x9 dalles suspendue dans le vide.
// À chaque vague, les dalles reçoivent une forme, une forme cible est annoncée, puis toutes
// les dalles qui ne la portent pas tombent. Après chaque vague, une partie des dalles
// tombées disparaît définitivement : le terrain rétrécit jusqu'à une seule dalle.
//
// Le serveur décide de tout : formes, cible, chutes, éliminations, poussées et étourdissements.

import {
  PHYSICS,
  consumeAction,
  createAvatarBody,
  receiveInput,
  stepBody,
} from './shared/avatarPhysics.js';

const GRID = 9;
const PITCH = 2.4;
const TILE_HALF = 1.1;
// Le centre d'un avatar peut dépasser un peu du bord d'une dalle avant de tomber.
const SUPPORT_HALF = TILE_HALF + PHYSICS.radius * 0.4;
const GRID_OFFSET = (GRID - 1) / 2;

const SHAPES = Object.freeze(['circle', 'triangle', 'square', 'star']);

const TIMINGS = Object.freeze({
  firstWaveMs: 3000,
  announceMs: 3000,
  fallMs: 2000,
  riseMs: 600,
});

const TARGET_MIN_SHARE = 0.25;
const SHRINK_SHARE = 0.25;
const MIN_TILES = 1;

const KILL_HEIGHT = -8;
// Délai entre la chute d'une dalle et l'élimination de ses occupants : tous les joueurs
// condamnés par une même vague sont éliminés au même pas de simulation.
const DOOM_DELAY = 0.8;
const SPAWN_RING = 3;

const PUSH = Object.freeze({
  range: 2.6,
  minAlignment: Math.cos((70 * Math.PI) / 180),
  strength: 18,
  lift: 4.5,
  cooldown: 2.5,
  stun: 1,
  creditTime: 4,
  recoveryTime: 1,
});

const NEUTRAL_INPUT = Object.freeze({ x: 0, z: 0, jump: false, action: false });

const TILE_COUNT = GRID * GRID;

const tileX = (index) => ((index % GRID) - GRID_OFFSET) * PITCH;
const tileZ = (index) => (Math.floor(index / GRID) - GRID_OFFSET) * PITCH;

const randomInt = (count) => Math.floor(Math.random() * count);
const randomBetween = (min, max) => min + Math.random() * (max - min);

function shuffle(values) {
  const copy = [...values];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function round(value) {
  return Math.round(value * 1000) / 1000;
}

class HolographicRound {
  #fighters = new Map();
  #tiles = Array.from({ length: TILE_COUNT }, () => ({
    removed: false,
    fallen: false,
    vanishing: false,
    shape: -1,
  }));
  #stage = 'idle';
  #stageLeft = TIMINGS.firstWaveMs / 1000;
  #wave = 0;
  #target = -1;
  #lastTick = 0;
  #paused = false;
  #reverseOrder = false;

  constructor(playerIds) {
    const free = new Set(this.#tiles.keys());
    playerIds.forEach((id, index) => {
      const angle = (index / playerIds.length) * Math.PI * 2;
      const wantedX = Math.sin(angle) * SPAWN_RING * PITCH;
      const wantedZ = Math.cos(angle) * SPAWN_RING * PITCH;
      const tile = [...free].sort(
        (a, b) =>
          Math.hypot(tileX(a) - wantedX, tileZ(a) - wantedZ) -
          Math.hypot(tileX(b) - wantedX, tileZ(b) - wantedZ),
      )[0];
      free.delete(tile);
      const x = tileX(tile);
      const z = tileZ(tile);
      this.#fighters.set(id, {
        id,
        body: createAvatarBody({ x, z, facing: Math.atan2(-x, -z) }),
        alive: true,
        cooldown: 0,
        stun: 0,
        // Dernières entrées reçues et direction du regard (null pour un bot : ses entrées
        // sont déjà exprimées dans le repère du monde).
        rawInput: { ...NEUTRAL_INPUT },
        yaw: null,
        pushedBy: null,
        creditLeft: 0,
        recovery: 0,
        doomLeft: null,
        brain: null,
      });
    });
  }

  getSetup() {
    return {
      grid: GRID,
      pitch: PITCH,
      tileHalf: TILE_HALF,
      supportHalf: SUPPORT_HALF,
      shapes: SHAPES,
      announceMs: TIMINGS.announceMs,
      fallMs: TIMINGS.fallMs,
      riseMs: TIMINGS.riseMs,
      firstWaveMs: TIMINGS.firstWaveMs,
    };
  }

  setInput(playerId, input, live) {
    const fighter = this.#fighters.get(playerId);
    if (!fighter?.alive) return;
    fighter.rawInput = { x: input.x, z: input.z, jump: input.jump, action: input.action };
    // Avec un yaw (vue à la première personne), x et z sont relatifs au regard.
    if (typeof input.yaw === 'number') fighter.yaw = input.yaw;
    receiveInput(fighter.body, this.#worldInput(fighter), live);
  }

  // Entrées du joueur dans le repère du monde. Le regard donne l'avant (sin yaw, cos yaw) ;
  // x > 0 va à droite du regard, z > 0 en arrière.
  #worldInput(fighter) {
    const { x, z, jump, action } = fighter.rawInput;
    if (fighter.yaw === null) return { x, z, jump, action };
    const sin = Math.sin(fighter.yaw);
    const cos = Math.cos(fighter.yaw);
    return { x: -x * cos - z * sin, z: x * sin - z * cos, jump, action };
  }

  removePlayer(playerId) {
    const fighter = this.#fighters.get(playerId);
    if (fighter) fighter.alive = false;
  }

  step(dt) {
    const events = [];
    const eliminations = [];

    if (!this.#paused) this.#advanceStage(dt, events);

    const alive = [...this.#fighters.values()].filter((fighter) => fighter.alive);
    for (const fighter of alive) {
      fighter.cooldown = Math.max(0, fighter.cooldown - dt);
      this.#updateStun(fighter, dt);
      if (fighter.yaw !== null) {
        // Le joueur regarde où pointe sa caméra : la poussée part dans cette direction.
        fighter.body.facing = fighter.yaw;
        if (fighter.stun === 0) fighter.body.input = this.#worldInput(fighter);
      }
      const wantsPush = consumeAction(fighter.body);
      const canPush =
        fighter.cooldown === 0 &&
        fighter.stun === 0 &&
        fighter.doomLeft === null &&
        !fighter.body.falling;
      if (wantsPush && canPush) events.push(...this.#push(fighter, alive));
    }

    // L'ordre de déplacement alterne : lors d'un face-à-face, aucun joueur n'a toujours
    // la priorité.
    const bodies = alive.map((fighter) => fighter.body);
    this.#reverseOrder = !this.#reverseOrder;
    for (const fighter of this.#reverseOrder ? alive.toReversed() : alive) {
      const { jumped } = stepBody(fighter.body, dt, (x, z) => this.#isSupported(x, z), bodies);
      if (fighter.yaw !== null) fighter.body.facing = fighter.yaw;
      if (jumped) events.push({ type: 'jump', playerId: fighter.id });
    }

    for (const fighter of alive) {
      this.#updatePushCredit(fighter, dt);
      if (fighter.doomLeft !== null) {
        fighter.doomLeft -= dt;
        if (fighter.doomLeft <= 0) {
          fighter.alive = false;
          eliminations.push({ playerId: fighter.id, by: fighter.pushedBy });
        }
      } else if (fighter.body.y < KILL_HEIGHT) {
        fighter.alive = false;
        eliminations.push({ playerId: fighter.id, by: fighter.pushedBy });
      }
    }

    return { events, eliminations };
  }

  getState() {
    return [...this.#fighters.values()].map(({ id, body, alive, cooldown, stun }) => ({
      id,
      x: round(body.x),
      y: round(body.y),
      z: round(body.z),
      ry: round(body.facing),
      alive,
      grounded: body.grounded,
      cooldown: round(cooldown / PUSH.cooldown),
      stun: round(stun / PUSH.stun),
    }));
  }

  // Un caractère par dalle : « 0 » à « 3 » (forme), « . » (dalle sans forme encore),
  // « v » (dalle tombée qui se désintègre) ou « - » (dalle disparue).
  getGameState() {
    const stageMs = Math.round(Math.max(0, this.#stageLeft) * 1000);
    const tiles = this.#tiles
      .map((tile) => {
        if (tile.removed) return '-';
        if (tile.vanishing) return 'v';
        return tile.shape < 0 ? '.' : String(tile.shape);
      })
      .join('');
    return {
      wave: this.#wave,
      stage: this.#stage,
      stageMs,
      target: this.#target,
      paused: this.#paused,
      tiles,
    };
  }

  // Décision d'un bot : mêmes intentions qu'un joueur humain.
  botInput(playerId, dt) {
    const fighter = this.#fighters.get(playerId);
    if (!fighter?.alive || fighter.doomLeft !== null || fighter.stun > 0) {
      return { ...NEUTRAL_INPUT };
    }
    const brain = (fighter.brain ??= { wave: -1, react: 0, goal: null, aim: false, pushWait: 1 });
    const { body } = fighter;
    brain.pushWait = Math.max(0, brain.pushWait - dt);

    // Une poussée se prépare en deux décisions : se tourner, puis frapper.
    if (brain.aim) {
      brain.aim = false;
      const enemy = this.#pushTarget(fighter);
      if (enemy) {
        const aim = this.#aimAt(body, enemy.body);
        return { x: aim.x * 0.05, z: aim.z * 0.05, jump: false, action: true };
      }
    }
    if (fighter.cooldown === 0 && brain.pushWait === 0 && !body.falling) {
      const enemy = this.#pushTarget(fighter);
      if (enemy) {
        brain.aim = true;
        brain.pushWait = randomBetween(1.2, 3);
        const aim = this.#aimAt(body, enemy.body);
        return { x: aim.x * 0.05, z: aim.z * 0.05, jump: false, action: false };
      }
    }

    if (this.#stage !== 'announce') return { ...NEUTRAL_INPUT };

    if (brain.wave !== this.#wave) {
      brain.wave = this.#wave;
      brain.react = randomBetween(0.3, 0.9);
      brain.goal = null;
    }
    brain.react -= dt;
    if (brain.react > 0) return { ...NEUTRAL_INPUT };

    if (brain.goal === null) brain.goal = this.#chooseGoal(body);
    const dx = tileX(brain.goal) - body.x;
    const dz = tileZ(brain.goal) - body.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 0.3) return { ...NEUTRAL_INPUT };
    const heading = this.#safeHeading(body, dx / distance, dz / distance);
    return { x: heading.x, z: heading.z, jump: false, action: false };
  }

  // Actions de debug réservées aux administrateurs. Renvoie false si l'action est refusée.
  debug(action) {
    const events = [];
    switch (action) {
      case 'pause':
        this.#paused = true;
        return true;
      case 'resume':
        this.#paused = false;
        return true;
      case 'nextWave':
        if (this.#stage === 'fall') this.#beginRise(events);
        if (this.#stage === 'rise') this.#completeRise(events);
        else this.#startWave(events);
        return true;
      case 'dropNow':
        if (this.#stage !== 'announce') return false;
        this.#drop(events);
        return true;
      case 'resetArena':
        for (const tile of this.#tiles) {
          tile.removed = false;
          tile.fallen = false;
          tile.vanishing = false;
        }
        this.#startWave(events);
        return true;
      default:
        return false;
    }
  }

  #isSupported(x, z) {
    const column = Math.round(x / PITCH + GRID_OFFSET);
    const row = Math.round(z / PITCH + GRID_OFFSET);
    for (let r = row - 1; r <= row + 1; r += 1) {
      for (let c = column - 1; c <= column + 1; c += 1) {
        if (r < 0 || c < 0 || r >= GRID || c >= GRID) continue;
        const index = r * GRID + c;
        const tile = this.#tiles[index];
        if (tile.removed || tile.fallen) continue;
        if (Math.abs(x - tileX(index)) <= SUPPORT_HALF && Math.abs(z - tileZ(index)) <= SUPPORT_HALF) {
          return true;
        }
      }
    }
    return false;
  }

  #activeIndexes() {
    const indexes = [];
    this.#tiles.forEach((tile, index) => {
      if (!tile.removed) indexes.push(index);
    });
    return indexes;
  }

  // Nombre de dalles qui disparaissent après une vague, en gardant MIN_TILES dalles.
  #shrinkCount(activeCount) {
    return Math.max(
      0,
      Math.min(Math.max(1, Math.floor(activeCount * SHRINK_SHARE)), activeCount - MIN_TILES),
    );
  }

  #advanceStage(dt, events) {
    this.#stageLeft -= dt;

    if (this.#stage === 'announce') {
      const value = Math.ceil(this.#stageLeft - 1e-9);
      if (value < this.#lastTick && value >= 1) {
        this.#lastTick = value;
        events.push({ type: 'waveTick', value });
      }
    }
    if (this.#stageLeft > 0) return;

    if (this.#stage === 'idle') this.#startWave(events);
    else if (this.#stage === 'announce') this.#drop(events);
    else if (this.#stage === 'fall') this.#beginRise(events);
    else if (this.#stage === 'rise') this.#completeRise(events);
  }

  // Phases 1 et 2 : distribution des formes et tirage de la cible.
  #startWave(events) {
    this.#wave += 1;
    const active = this.#activeIndexes();
    const count = active.length;
    for (const index of active) {
      this.#tiles[index].shape = randomInt(SHAPES.length);
      this.#tiles[index].fallen = false;
      this.#tiles[index].vanishing = false;
    }
    this.#target = randomInt(SHAPES.length);

    // Au moins 25 % de dalles-cible (une au minimum) pour qu'il reste du terrain, et assez
    // de dalles tombées pour la disparition qui suit la vague.
    const minTarget = Math.max(1, Math.floor(count * TARGET_MIN_SHARE));
    const maxTarget = Math.max(minTarget, count - this.#shrinkCount(count));
    const isTarget = (index) => this.#tiles[index].shape === this.#target;
    let targetCount = active.filter(isTarget).length;
    for (const index of shuffle(active)) {
      if (targetCount < minTarget && !isTarget(index)) {
        this.#tiles[index].shape = this.#target;
        targetCount += 1;
      } else if (targetCount > maxTarget && isTarget(index)) {
        this.#tiles[index].shape =
          (this.#target + 1 + randomInt(SHAPES.length - 1)) % SHAPES.length;
        targetCount -= 1;
      }
    }

    this.#stage = 'announce';
    this.#stageLeft = TIMINGS.announceMs / 1000;
    this.#lastTick = Math.ceil(this.#stageLeft);
    events.push({ type: 'waveTick', value: this.#lastTick });
  }

  // Phase 3 : les dalles qui ne portent pas la forme cible tombent.
  #drop(events) {
    const supportedBefore = new Map();
    for (const fighter of this.#fighters.values()) {
      if (fighter.alive) supportedBefore.set(fighter, this.#isSupported(fighter.body.x, fighter.body.z));
    }

    const fallen = [];
    this.#tiles.forEach((tile, index) => {
      if (tile.removed || tile.shape === this.#target) return;
      tile.fallen = true;
      fallen.push(index);
    });

    // Tout joueur qui reposait sur une dalle tombée est condamné, même en plein saut.
    for (const [fighter, wasSupported] of supportedBefore) {
      const isLost = wasSupported && !this.#isSupported(fighter.body.x, fighter.body.z);
      if (isLost && !fighter.body.falling && fighter.doomLeft === null) {
        fighter.doomLeft = DOOM_DELAY;
      }
    }

    if (fallen.length > 0) events.push({ type: 'tilesFall', tiles: fallen });
    this.#stage = 'fall';
    this.#stageLeft = TIMINGS.fallMs / 1000;
  }

  // Phase 4 : les dalles remontent, et une partie d'entre elles disparaît.
  #beginRise(events) {
    const fallen = [];
    this.#tiles.forEach((tile, index) => {
      if (tile.fallen) fallen.push(index);
    });
    const vanishing = shuffle(fallen).slice(0, this.#shrinkCount(this.#activeIndexes().length));
    for (const index of vanishing) this.#tiles[index].vanishing = true;

    if (fallen.length > 0) events.push({ type: 'tilesRise' });
    if (vanishing.length > 0) events.push({ type: 'tilesVanish', tiles: vanishing.toSorted((a, b) => a - b) });
    this.#stage = 'rise';
    this.#stageLeft = TIMINGS.riseMs / 1000;
  }

  #completeRise(events) {
    for (const tile of this.#tiles) {
      if (tile.vanishing) {
        tile.removed = true;
        tile.vanishing = false;
      }
      tile.fallen = false;
    }
    this.#startWave(events);
  }

  // Tuile libre la plus proche d'un bot portant la forme cible (avec une petite chance de
  // se tromper et de viser une dalle quelconque).
  #chooseGoal(body) {
    const active = this.#activeIndexes();
    const mistaken = Math.random() < 0.1;
    const candidates = mistaken
      ? active
      : active.filter((index) => this.#tiles[index].shape === this.#target);
    const pool = candidates.length > 0 ? candidates : active;
    return pool.reduce((best, index) => {
      const distance = Math.hypot(tileX(index) - body.x, tileZ(index) - body.z);
      const bestDistance = Math.hypot(tileX(best) - body.x, tileZ(best) - body.z);
      return distance < bestDistance ? index : best;
    });
  }

  // Direction la plus proche de celle voulue qui reste au-dessus de dalles : un bot ne
  // traverse pas volontairement un trou laissé par une dalle disparue.
  #safeHeading(body, wantedX, wantedZ) {
    for (const turn of [0, 0.5, -0.5, 1, -1, 1.5, -1.5]) {
      const cos = Math.cos(turn);
      const sin = Math.sin(turn);
      const x = wantedX * cos - wantedZ * sin;
      const z = wantedX * sin + wantedZ * cos;
      const isSafe = [0.8, 1.6].every((reach) => this.#isSupported(body.x + x * reach, body.z + z * reach));
      if (isSafe) return { x, z };
    }
    return { x: wantedX, z: wantedZ };
  }

  // Adversaire que le bot pourrait pousser dans l'instant, ou undefined.
  #pushTarget(fighter) {
    let best;
    let bestDistance = PUSH.range * 0.85;
    for (const other of this.#fighters.values()) {
      if (other === fighter || !other.alive || other.stun > 0 || other.doomLeft !== null) continue;
      if (other.body.falling) continue;
      const distance = Math.hypot(other.body.x - fighter.body.x, other.body.z - fighter.body.z);
      if (distance < bestDistance) {
        best = other;
        bestDistance = distance;
      }
    }
    return best;
  }

  #aimAt(from, to) {
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const distance = Math.hypot(dx, dz) || 1;
    return { x: dx / distance, z: dz / distance };
  }

  // Pendant l'étourdissement, les entrées sont neutralisées ; les touches encore maintenues
  // reprennent à la fin.
  #updateStun(fighter, dt) {
    if (fighter.stun <= 0) return;
    fighter.stun = Math.max(0, fighter.stun - dt);
    if (fighter.stun > 0) {
      fighter.body.input = { ...NEUTRAL_INPUT };
      fighter.body.jumpBuffer = 0;
      fighter.body.actionQueued = false;
    } else {
      fighter.body.input = this.#worldInput(fighter);
    }
  }

  #push(attacker, alive) {
    attacker.cooldown = PUSH.cooldown;
    const forwardX = Math.sin(attacker.body.facing);
    const forwardZ = Math.cos(attacker.body.facing);
    const hits = [];
    const stuns = [];

    for (const target of alive) {
      if (target === attacker || target.body.falling || target.doomLeft !== null) continue;
      if (target.stun > 0) continue;
      const dx = target.body.x - attacker.body.x;
      const dz = target.body.z - attacker.body.z;
      const distance = Math.hypot(dx, dz);
      if (distance > PUSH.range || distance < 0.0001) continue;
      if (Math.abs(target.body.y - attacker.body.y) >= PHYSICS.height) continue;
      if ((dx * forwardX + dz * forwardZ) / distance < PUSH.minAlignment) continue;

      target.body.knockX = (dx / distance) * PUSH.strength;
      target.body.knockZ = (dz / distance) * PUSH.strength;
      target.body.vy = Math.max(target.body.vy, PUSH.lift);
      target.body.grounded = false;
      target.body.input = { ...NEUTRAL_INPUT };
      target.body.jumpBuffer = 0;
      target.body.actionQueued = false;
      target.stun = PUSH.stun;
      target.pushedBy = attacker.id;
      target.creditLeft = PUSH.creditTime;
      target.recovery = 0;
      hits.push(target.id);
      stuns.push({ type: 'stun', playerId: target.id, by: attacker.id });
    }

    return [{ type: 'push', playerId: attacker.id, hits }, ...stuns];
  }

  // Le crédit d'une poussée expire après un délai, ou dès que la cible s'est rétablie.
  #updatePushCredit(fighter, dt) {
    if (!fighter.pushedBy || fighter.body.falling || fighter.doomLeft !== null) return;
    fighter.creditLeft -= dt;
    fighter.recovery = fighter.body.grounded ? fighter.recovery + dt : 0;
    if (fighter.creditLeft <= 0 || fighter.recovery >= PUSH.recoveryTime) {
      fighter.pushedBy = null;
    }
  }
}

export default Object.freeze({
  id: 'holographic-protocols',
  name: 'Protocoles Holographiques',
  durationMs: 120_000,
  allowSimulateEnd: false,
  rules: Object.freeze([
    'Une forme holographique apparaît au-dessus de chaque dalle. Une forme cible est annoncée.',
    'Après 3 secondes, toutes les dalles qui ne portent pas la forme cible tombent : rejoignez-en une à temps.',
    'À chaque vague, des dalles disparaissent pour toujours. À la fin, il n’en reste qu’une.',
    'ZQSD ou flèches : se déplacer. Espace : sauter.',
    'E ou clic gauche : onde de choc (recharge 2,5 s). Un joueur touché est projeté et étourdi 1 s.',
    'Le dernier survivant l’emporte. À égalité, le plus grand nombre de joueurs éliminés passe devant.',
  ]),
  create(playerIds) {
    return new HolographicRound(playerIds);
  },
});
