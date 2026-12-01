// « Traversée sous Haute Surveillance » : les Fuyards traversent le hangar jusqu'au sas,
// sous la baie d'où les Chasseurs tirent. Le mini-jeu se joue en autant de rotations qu'il
// faut pour que chaque joueur passe Chasseur, une fois par cycle de rotations.

import { randomInt } from 'node:crypto';

import { HANGAR } from './HangarMap.js';
import {
  BODY,
  createBody,
  eyeHeightOf,
  heightOf,
  queueJump,
  rayCylinder,
  setCrouched,
  stepBody,
  traceScenery,
} from './shared/boxPhysics.js';

const ROUND_MS = 90_000;
const PREP_MS = 5_000;
// À partir de ce nombre de joueurs, deux Chasseurs par rotation.
const DOUBLE_SNIPER_FROM = 6;

const SPEEDS = Object.freeze({ fugitive: 6, sprint: 9, crouched: 3, sniper: 4 });
// Deux points de vie : l'armure, puis le Fuyard. Un tir à la tête les emporte tous.
const HIT_POINTS = 2;
// Élan de panique d'un Fuyard dont l'armure vient de céder.
const PANIC = Object.freeze({ duration: 1, factor: 1.35 });
const SPRINT = Object.freeze({
  // Durée d'un sprint à jauge pleine, et durée d'une recharge complète (secondes).
  duration: 2.5,
  recharge: 5,
  // Répit avant que la jauge remonte.
  rechargeDelay: 0.6,
  // Jauge à retrouver avant de repartir après l'avoir vidée.
  recovery: 0.25,
});
// Zone de la tête : la part haute de la silhouette (au-dessus de `base` fois sa hauteur),
// plus étroite que le corps.
export const HEAD = Object.freeze({ base: 0.72, radius: 0.37 });
const SHOT = Object.freeze({
  cooldown: 1.5,
  // Retour en arrière maximal pour juger un tir sur ce que le tireur voyait.
  maxRewindMs: 400,
  historyMs: 500,
});
const SCORE = Object.freeze({ escape: 3, kill: 2, speed: 1 });

const FUGITIVE_SPACING = 3;
const SNIPER_SPACING = 6;
const SNIPER_POST_Z = HANGAR.sniperArea.maxZ - 0.5;
const SNIPER_START_PITCH = -0.14;

const FUGITIVE_BOUNDS = Object.freeze({
  minX: -HANGAR.halfWidth + BODY.radius,
  maxX: HANGAR.halfWidth - BODY.radius,
  minZ: -HANGAR.halfLength + BODY.radius,
  maxZ: HANGAR.halfLength - BODY.radius,
});
// Pendant la préparation, la barrière retient les Fuyards dans la zone de départ.
const START_BOUNDS = Object.freeze({
  ...FUGITIVE_BOUNDS,
  minZ: HANGAR.startZone.minZ + BODY.radius,
});

const lerp = (from, to, alpha) => from + (to - from) * alpha;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const round = (value) => Math.round(value * 1000) / 1000;
const roundPoint = ({ x, y, z }) => ({ x: round(x), y: round(y), z: round(z) });

// Lacet 0 : regard vers la baie (z négatif). Tangage positif : regard vers le haut.
export function aimDirection(yaw, pitch) {
  return {
    x: -Math.sin(yaw) * Math.cos(pitch),
    y: Math.sin(pitch),
    z: -Math.cos(yaw) * Math.cos(pitch),
  };
}

// Les entrées sont relatives au regard : x vers la droite, z vers l'arrière.
function worldMove({ x, z }, yaw) {
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  return { x: x * cos + z * sin, z: z * cos - x * sin };
}

// Inverse de worldMove : les entrées qui font avancer dans une direction du monde.
export function worldToView({ x, z }, yaw) {
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  return { x: x * cos - z * sin, z: x * sin + z * cos };
}

// Touche d'un tir sur une silhouette de pieds (x, y, z) et de hauteur height :
// { distance, zone: 'body' | 'head' }, ou null.
function hitSilhouette(origin, direction, { x, y, z, height }) {
  const neck = y + height * HEAD.base;
  const body = rayCylinder(origin, direction, { x, z, y0: y, y1: neck, radius: BODY.radius });
  const head = rayCylinder(origin, direction, {
    x,
    z,
    y0: neck,
    y1: y + height,
    radius: HEAD.radius,
  });
  if (head !== null && (body === null || head <= body)) return { distance: head, zone: 'head' };
  return body === null ? null : { distance: body, zone: 'body' };
}

function eyeOf(body) {
  return { x: body.x, y: body.y + eyeHeightOf(body), z: body.z };
}

function isInExit(body) {
  const { exit } = HANGAR;
  return (
    body.x >= exit.minX &&
    body.x <= exit.maxX &&
    body.z >= exit.minZ &&
    body.z <= exit.maxZ &&
    body.y < exit.maxY
  );
}

function createPlayer(id, role, position, yaw, pitch) {
  return {
    id,
    role,
    body: createBody(position),
    yaw,
    pitch,
    move: { x: 0, z: 0 },
    jumpHeld: false,
    actionHeld: false,
    sprintHeld: false,
    zoom: false,
    shot: null,
    cooldown: 0,
    hp: role === 'fugitive' ? HIT_POINTS : 0,
    // Jauge d'endurance, de 0 à 1.
    stamina: 1,
    sprinting: false,
    winded: false,
    rest: 0,
    // Temps restant de l'élan de panique (secondes).
    panic: 0,
    active: true,
    escaped: false,
    speedBonus: false,
    kills: 0,
  };
}

// Met à jour la jauge d'endurance d'un Fuyard et indique s'il sprinte pendant ce pas.
function updateStamina(player, dt) {
  const moving = Math.hypot(player.move.x, player.move.z) > 0.1;
  player.sprinting =
    player.sprintHeld && moving && !player.body.crouched && !player.winded && player.stamina > 0;

  if (player.sprinting) {
    player.rest = SPRINT.rechargeDelay;
    player.stamina = Math.max(0, player.stamina - dt / SPRINT.duration);
    if (player.stamina < 1e-9) {
      player.stamina = 0;
      player.winded = true;
    }
    return;
  }
  if (player.rest > 0) {
    player.rest = Math.max(0, player.rest - dt);
    return;
  }
  player.stamina = Math.min(1, player.stamina + dt / SPRINT.recharge);
  if (player.stamina >= SPRINT.recovery) player.winded = false;
}

function fugitiveSpeed(player) {
  let speed = player.sprinting ? SPEEDS.sprint : SPEEDS.fugitive;
  if (player.body.crouched) speed = SPEEDS.crouched;
  return player.panic > 0 ? speed * PANIC.factor : speed;
}

class HangarRound {
  #players = new Map();
  #sniperIds;
  #fugitiveCount;
  #history = [];
  #hasEscape = false;
  #reverseOrder = false;

  constructor(sniperIds, fugitiveIds) {
    this.#sniperIds = [...sniperIds];
    this.#fugitiveCount = fugitiveIds.length;

    sniperIds.forEach((id, index) => {
      const x = (index - (sniperIds.length - 1) / 2) * SNIPER_SPACING;
      const position = { x, y: HANGAR.booth.floor, z: SNIPER_POST_Z };
      this.#players.set(id, createPlayer(id, 'sniper', position, Math.PI, SNIPER_START_PITCH));
    });
    fugitiveIds.forEach((id, index) => {
      const x = (index - (fugitiveIds.length - 1) / 2) * FUGITIVE_SPACING;
      const position = { x, z: HANGAR.startZone.spawnZ };
      this.#players.set(id, createPlayer(id, 'fugitive', position, 0, 0));
    });
  }

  // eye : hauteur des yeux, où le client place la caméra subjective.
  getSetup() {
    return {
      map: HANGAR,
      sniperIds: this.#sniperIds,
      eye: { standing: BODY.standingEye, crouched: BODY.crouchedEye },
      hitPoints: HIT_POINTS,
    };
  }

  // live vaut false pendant la préparation : les Chasseurs, aveuglés, ne peuvent alors ni
  // bouger, ni viser, ni zoomer, ni tirer.
  setInput(playerId, input, live) {
    const player = this.#players.get(playerId);
    if (!player?.active) return;
    const pressed = input.action && !player.actionHeld;
    player.actionHeld = input.action;
    if (player.role === 'sniper' && !live) return;

    player.move = { x: input.x, z: input.z };
    player.yaw = input.yaw ?? player.yaw;
    player.pitch = input.pitch ?? player.pitch;
    if (input.jump && !player.jumpHeld) queueJump(player.body);
    player.jumpHeld = input.jump;

    if (player.role !== 'sniper') {
      player.sprintHeld = input.sprint;
      return;
    }
    player.zoom = input.zoom;
    // La visée est figée à l'instant du clic.
    if (pressed && !player.shot) {
      player.shot = { yaw: player.yaw, pitch: player.pitch, viewTime: input.viewTime };
    }
  }

  // Renvoie true si ce départ vaut élimination : seul un Fuyard encore en jeu est éliminé.
  removePlayer(playerId) {
    const player = this.#players.get(playerId);
    if (!player?.active) return false;
    player.active = false;
    return player.role === 'fugitive';
  }

  // timeMs : date de la manche à la fin de ce pas, celle des états diffusés.
  step(dt, { live, timeMs }) {
    const events = [];
    const eliminations = [];

    if (this.#sniperIds.length > 0 && this.#active('sniper').length === 0) {
      // Plus aucun Chasseur : les Fuyards encore en jeu sont sauvés, sans bonus.
      for (const fugitive of this.#active('fugitive')) this.#escape(fugitive, events);
      return { events, eliminations };
    }

    for (const sniper of this.#active('sniper')) {
      sniper.cooldown = Math.max(0, sniper.cooldown - dt);
      if (sniper.cooldown < 1e-9) sniper.cooldown = 0;
      const { shot } = sniper;
      sniper.shot = null;
      if (live && shot && sniper.cooldown === 0) {
        this.#shoot(sniper, shot, events, eliminations);
      }
    }

    this.#move(dt, live, events);

    if (live) {
      const arrivals = this.#active('fugitive').filter((fugitive) => isInExit(fugitive.body));
      // Le bonus de rapidité revient au premier arrivé (à tous en cas d'arrivée
      // simultanée).
      if (arrivals.length > 0 && !this.#hasEscape) {
        this.#hasEscape = true;
        for (const fugitive of arrivals) fugitive.speedBonus = true;
      }
      for (const fugitive of arrivals) this.#escape(fugitive, events);
    }

    this.#record(timeMs);
    return { events, eliminations };
  }

  // La rotation s'arrête quand tous les Fuyards sont sauvés ou éliminés. Sans aucun
  // Fuyard (entraînement en solitaire), elle dure jusqu'à la fin du temps.
  isOver() {
    if (this.#fugitiveCount > 0) return this.#active('fugitive').length === 0;
    return this.#active('sniper').length === 0;
  }

  getReport() {
    return {
      players: [...this.#players.values()].map(({ id, escaped, speedBonus, kills }) => ({
        id,
        escaped,
        speedBonus,
        kills,
      })),
    };
  }

  getState() {
    return [...this.#players.values()].map((player) => {
      const { id, body, active } = player;
      const lasing = active && player.zoom;
      return {
        id,
        x: round(body.x),
        y: round(body.y),
        z: round(body.z),
        // Orientation de l'avatar : 0 vers les z positifs.
        ry: round(player.yaw + Math.PI),
        pitch: round(player.pitch),
        alive: active,
        grounded: body.grounded,
        crouched: body.crouched,
        escaped: player.escaped,
        hp: player.hp,
        stamina: round(player.stamina),
        sprinting: active && player.sprinting,
        boosted: active && player.panic > 0,
        zoom: player.zoom,
        // Longueur du laser, arrêté par le décor seul ; 0 : pas de laser.
        beam: lasing ? round(this.#sceneryDistance(player, player)) : 0,
        cooldown: round(player.cooldown / SHOT.cooldown),
      };
    });
  }

  #active(role) {
    return [...this.#players.values()].filter((player) => player.active && player.role === role);
  }

  #escape(fugitive, events) {
    fugitive.active = false;
    fugitive.escaped = true;
    events.push({ type: 'escaped', playerId: fugitive.id });
  }

  #move(dt, live, events) {
    const fugitives = this.#active('fugitive');
    const snipers = this.#active('sniper');
    const fugitiveBodies = fugitives.map((player) => player.body);
    const sniperBodies = snipers.map((player) => player.body);

    // L'ordre de déplacement alterne : lors d'un face-à-face, aucun joueur n'a toujours
    // la priorité.
    this.#reverseOrder = !this.#reverseOrder;
    for (const player of this.#reverseOrder ? fugitives.toReversed() : fugitives) {
      const { body } = player;
      setCrouched(body, player.actionHeld, HANGAR.boxes, fugitiveBodies);
      updateStamina(player, dt);
      const { jumped } = stepBody(
        body,
        dt,
        worldMove(player.move, player.yaw),
        fugitiveSpeed(player),
        {
          boxes: HANGAR.boxes,
          bounds: live ? FUGITIVE_BOUNDS : START_BOUNDS,
          others: fugitiveBodies,
        },
      );
      player.panic = Math.max(0, player.panic - dt);
      if (jumped) events.push({ type: 'jump', playerId: player.id });
    }

    if (!live) return;
    for (const player of this.#reverseOrder ? snipers.toReversed() : snipers) {
      // Le poste de tir n'a pas d'obstacle : ses limites et son plancher suffisent.
      const { jumped } = stepBody(
        player.body,
        dt,
        worldMove(player.move, player.yaw),
        SPEEDS.sniper,
        {
          boxes: [],
          bounds: HANGAR.sniperArea,
          floor: HANGAR.booth.floor,
          others: sniperBodies,
        },
      );
      if (jumped) events.push({ type: 'jump', playerId: player.id });
    }
  }

  #record(timeMs) {
    const targets = new Map(
      this.#active('fugitive').map(({ id, body }) => [
        id,
        { x: body.x, y: body.y, z: body.z, height: heightOf(body) },
      ]),
    );
    this.#history.push({ timeMs, targets });
    while (this.#history[0].timeMs < timeMs - SHOT.historyMs) this.#history.shift();
  }

  // Position et posture d'un Fuyard à une date passée.
  #targetAt(fugitive, timeMs) {
    const { id, body } = fugitive;
    const current = { x: body.x, y: body.y, z: body.z, height: heightOf(body) };
    if (this.#history.length === 0) return current;

    let index = this.#history.findIndex((entry) => entry.timeMs >= timeMs);
    if (index < 0) index = this.#history.length - 1;
    const after = this.#history[index];
    const before = this.#history[index - 1] ?? after;
    const from = before.targets.get(id);
    const to = after.targets.get(id);
    if (!from || !to) return current;

    const span = after.timeMs - before.timeMs;
    const alpha = span > 0 ? clamp((timeMs - before.timeMs) / span, 0, 1) : 1;
    return {
      x: lerp(from.x, to.x, alpha),
      y: lerp(from.y, to.y, alpha),
      z: lerp(from.z, to.z, alpha),
      height: alpha < 0.5 ? from.height : to.height,
    };
  }

  #sceneryDistance(player, { yaw, pitch }) {
    return traceScenery(eyeOf(player.body), aimDirection(yaw, pitch), HANGAR.boxes, HANGAR.volume);
  }

  // Tir instantané : seul le Fuyard le plus proche situé devant le premier obstacle est
  // touché.
  #shoot(sniper, shot, events, eliminations) {
    sniper.cooldown = SHOT.cooldown;
    const origin = eyeOf(sniper.body);
    const direction = aimDirection(shot.yaw, shot.pitch);
    const latest = this.#history.at(-1)?.timeMs ?? 0;
    const viewTime = clamp(shot.viewTime ?? latest, latest - SHOT.maxRewindMs, latest);

    let distance = this.#sceneryDistance(sniper, shot);
    let victim = null;
    let zone = null;
    for (const fugitive of this.#active('fugitive')) {
      const hit = hitSilhouette(origin, direction, this.#targetAt(fugitive, viewTime));
      if (hit !== null && hit.distance < distance) {
        distance = hit.distance;
        victim = fugitive;
        zone = hit.zone;
      }
    }

    const lethal = victim !== null && this.#damage(victim, zone);
    if (lethal) {
      sniper.kills += 1;
      eliminations.push({
        playerId: victim.id,
        by: sniper.id,
        cause: zone === 'head' ? 'headshot' : 'shot',
      });
    }
    events.push({
      type: 'shot',
      playerId: sniper.id,
      from: roundPoint(origin),
      to: roundPoint({
        x: origin.x + direction.x * distance,
        y: origin.y + direction.y * distance,
        z: origin.z + direction.z * distance,
      }),
      hit: victim?.id ?? null,
      zone,
      lethal,
    });
  }

  // Blesse un Fuyard et indique s'il est éliminé. Un survivant s'élance, pris de panique.
  #damage(victim, zone) {
    victim.hp = zone === 'head' ? 0 : victim.hp - 1;
    if (victim.hp > 0) {
      victim.panic = PANIC.duration;
      return false;
    }
    victim.active = false;
    return true;
  }
}

// Mélange de Fisher-Yates. random(n) renvoie un entier de 0 à n - 1.
function shuffle(values, random) {
  const result = [...values];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = random(index + 1);
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

// Un cycle de rotations : chaque joueur y passe Chasseur, dans un ordre tiré au sort.
function createCycle(playerIds, snipersPerRound, random) {
  // Seul : un tour en Fuyard sans Chasseur, puis un tour en Chasseur.
  if (playerIds.length === 1) return [{ snipers: [] }, { snipers: [...playerIds] }];

  const order = shuffle(playerIds, random);
  const turns = [];
  for (let start = 0; start < order.length; start += snipersPerRound) {
    turns.push({ snipers: order.slice(start, start + snipersPerRound) });
  }
  // Nombre impair avec deux Chasseurs : le dernier duo est complété par tirage au sort.
  const last = turns.at(-1);
  if (last && last.snipers.length < snipersPerRound) {
    const others = order.filter((id) => !last.snipers.includes(id));
    last.snipers.push(others[random(others.length)]);
  }
  return turns;
}

// Suite des rotations d'un mini-jeu : l'ordre de passage des Chasseurs et le cumul des
// performances.
class RotationSeries {
  #snipersPerRound;
  // Tours à venir : chacun liste ses Chasseurs (liste vide : tour sans Chasseur).
  #turns;
  #played = 0;
  #hunted = new Set();
  #stats = new Map();

  constructor(playerIds, cycles, random) {
    this.#snipersPerRound = playerIds.length >= DOUBLE_SNIPER_FROM ? 2 : 1;
    this.#turns = Array.from({ length: cycles }, () =>
      createCycle(playerIds, this.#snipersPerRound, random),
    ).flat();
  }

  // Rotations jouées et à venir.
  get roundCount() {
    return this.#played + this.#turns.length;
  }

  // Prépare la rotation suivante avec les joueurs connectés, ou renvoie null s'il n'en
  // reste aucune. Un tour dont les Chasseurs sont tous absents est sauté.
  nextRound(connectedIds) {
    if (connectedIds.length === 0) return null;
    this.#addMissingHunters(connectedIds);

    while (this.#turns.length > 0) {
      const turn = this.#turns.shift();
      const snipers = turn.snipers.filter((id) => connectedIds.includes(id));
      if (turn.snipers.length > 0 && snipers.length === 0) continue;

      this.#played += 1;
      for (const id of snipers) this.#hunted.add(id);
      const fugitives = connectedIds.filter((id) => !snipers.includes(id));
      return { playerIds: [...connectedIds], round: new HangarRound(snipers, fugitives) };
    }
    return null;
  }

  recordRound({ players }) {
    for (const entry of this.#stats.values()) entry.gain = 0;
    for (const { id, escaped, speedBonus, kills } of players) {
      const entry = this.#stats.get(id) ?? {
        id,
        saved: 0,
        kills: 0,
        bonus: 0,
        performance: 0,
        gain: 0,
      };
      const bonus = speedBonus ? SCORE.speed : 0;
      entry.gain = (escaped ? SCORE.escape : 0) + kills * SCORE.kill + bonus;
      entry.saved += escaped ? 1 : 0;
      entry.kills += kills;
      entry.bonus += bonus;
      entry.performance += entry.gain;
      this.#stats.set(id, entry);
    }
  }

  // Cumul de chaque joueur ayant disputé au moins une rotation.
  getStats() {
    return [...this.#stats.values()].map((entry) => ({ ...entry }));
  }

  // Un joueur connecté qui n'a pas été Chasseur et n'a aucun tour prévu (absent au début
  // du mini-jeu ou à son tour) en reçoit un à la fin.
  #addMissingHunters(connectedIds) {
    for (const id of connectedIds) {
      if (this.#hunted.has(id) || this.#turns.some((turn) => turn.snipers.includes(id))) continue;
      const open = this.#turns.find(
        (turn) => turn.added && turn.snipers.length < this.#snipersPerRound,
      );
      if (open) open.snipers.push(id);
      else this.#turns.push({ snipers: [id], added: true });
    }
  }
}

export default Object.freeze({
  id: 'hangar-escape',
  name: 'Traversée sous Haute Surveillance',
  durationMs: ROUND_MS,
  prepMs: PREP_MS,
  roundUnit: 'Rotation',
  rules: Object.freeze([
    'Fuyards : franchissez les trois zones du hangar jusqu’au sas aux balises vertes, en 90 secondes.',
    'Armure : un tir au corps la brise, le second élimine. Un tir à la tête élimine d’un coup.',
    'Chacun son tour dans la baie : un ou deux Chasseurs par rotation, tout le monde y passe.',
    'ZQSD : bouger. Espace : sauter. Fuyards : Maj pour sprinter, E maintenu pour s’accroupir.',
    'Chasseurs : maintenir le clic droit pour la lunette et le laser. Clic gauche : tirer (1,5 s).',
    'Cliquez pour prendre le contrôle de la souris, Échap pour la libérer.',
    'Évasion +3, élimination +2, premier évadé +1. Points officiels après la dernière rotation.',
  ]),
  // cycles : nombre de fois où chaque joueur passe Chasseur.
  createSeries(playerIds, { cycles = 1, random = randomInt } = {}) {
    return new RotationSeries(playerIds, cycles, random);
  },
});
