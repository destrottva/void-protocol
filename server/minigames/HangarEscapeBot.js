// Pilotes des bots de « Traversée sous Haute Surveillance » : un Fuyard ou un Chasseur
// selon la rotation. Ils ne lisent que l'état diffusé aux joueurs (game:state) et la carte,
// et ne produisent que des entrées de joueur : la manche leur applique les mêmes collisions,
// recharges et blocages qu'à un humain.

import { aimDirection, HEAD, worldToView } from './HangarEscape.js';
import { CROUCHING, getGrid, isVisible } from './HangarPaths.js';
import { BODY } from './shared/boxPhysics.js';

// ---------------------------------------------------------------------------------------
// Fuyard

// Délai avant de s'élancer au « GO ».
const START_DELAY_S = Object.freeze([0, 0.6]);
// Poids de l'exposition à la baie dans le choix du chemin, propre à chaque bot.
const EXPOSURE_WEIGHT = Object.freeze([2.5, 6]);
// Préférence propre à chaque bot : prix multiplié, zone par zone, jusqu'à cette valeur.
const ZONE_BIAS = 0.45;
const ZONE_SIZE = 5;
// Passer par un conduit, lent, et chercher l'abri d'un muret.
const CROUCH_COST = 1.7;
const COVER_COST = 0.7;
// Nombre de cases d'avance visées sur le chemin, et distance à laquelle se baisser.
const LOOKAHEAD = 4;
const CROUCH_AHEAD = 3;
// Sprint : sur une case aussi exposée, quand la jauge atteint le seuil propre au bot.
const SPRINT_EXPOSURE = 0.3;
const SPRINT_START = Object.freeze([0.3, 0.8]);
// Pause accroupie derrière un muret.
const PAUSE_S = Object.freeze([0.6, 1.5]);
// Marge par rapport aux extrémités d'un muret pour s'y arrêter.
const COVER_MARGIN = 0.3;
// Bloqué : vitesse inférieure à STUCK_SPEED pendant STUCK_S.
const STUCK_SPEED = 1;
const STUCK_S = 1;
const SIDESTEP_S = 0.35;
const DETOUR_RADIUS = 1.2;
const DETOUR_COST = 4;
const TURN_RATE = 7;
// Pendant la préparation.
const WANDER_S = Object.freeze([0.7, 1.5]);
const WANDER_REACH = 3;
const WANDER_STRENGTH = 0.6;
const WANDER_CROUCH_CHANCE = 0.2;

// ---------------------------------------------------------------------------------------
// Chasseur

// Temps de visibilité d'un Fuyard avant que le bot ne réagisse.
const REACTION_S = Object.freeze([0.35, 0.7]);
// Durée pendant laquelle un Fuyard disparu reste visé à sa dernière position.
const MEMORY_S = 0.5;
// Suivi minimal avant le premier tir : le laser prévient la cible.
const MIN_TRACK_S = 0.25;
// Écart de visée, en unités à la hauteur de la cible : il diminue pendant le suivi.
const ERROR = Object.freeze({ start: 2.4, end: 0.55, settleS: 0.9, vertical: 0.7 });
// Écart multiplié quand seule la tête dépasse d'un abri : une cible petite et fugace.
const PEEK_ERROR = 1.7;
const ERROR_CHANGE_S = Object.freeze([0.3, 0.7]);
// Retard avec lequel le bot anticipe le déplacement de sa cible, en secondes.
const LEAD_S = Object.freeze([0.04, 0.12]);
// Part du suivi conservée après un tir.
const RECOIL = 0.5;
const AIM = Object.freeze({ sharpness: 7, maxRate: 2.5, scanRate: 1 });
// Écart à la visée voulue en deçà duquel le bot juge la cible alignée.
const ALIGN_RADIUS = 0.3;
// Points testés sur un Fuyard, en fraction de sa hauteur et en décalage de côté. Le torse
// d'abord, sauf quand le bot cherche la tête.
const HEAD_SHARE = (HEAD.base + 1) / 2;
const SIGHT_HEIGHTS = Object.freeze([0.5, 0.3, 0.82]);
const HEAD_HEIGHTS = Object.freeze([HEAD_SHARE, 0.5, 0.3]);
// Chance qu'un bot vise la tête d'un Fuyard qu'il vient de repérer.
const HEAD_CHANCE = 0.1;
const SIGHT_SIDES = Object.freeze([0, -0.35, 0.35]);
const SCAN_S = Object.freeze([1.2, 2.5]);
// Marges du balayage du regard par rapport aux parois et à la baie.
const SCAN_MARGIN = Object.freeze({ side: 2, north: 4 });
const POST_S = Object.freeze([2.5, 5]);
const POST_STRENGTH = 0.7;
const PITCH_LIMIT = 1.5;

const IDLE = Object.freeze({
  x: 0,
  z: 0,
  jump: false,
  action: false,
  sprint: false,
  zoom: false,
});

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
// Angle ramené dans [-π, π[.
const wrap = (angle) => angle - 2 * Math.PI * Math.floor((angle + Math.PI) / (2 * Math.PI));
// Lacet et tangage qui font regarder de from vers to (lacet 0 vers les z négatifs).
function lookAt(from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
}
// Lacet d'un joueur d'après l'orientation diffusée de son avatar.
const yawOf = (player) => wrap(player.ry - Math.PI);

class Pilot {
  constructor(playerId, setup, random) {
    this.id = playerId;
    this.map = setup.map;
    this.random = random;
  }

  between([min, max]) {
    return min + this.random() * (max - min);
  }

  // Entrées d'un joueur qui veut aller dans la direction (x, z) du monde en regardant
  // selon yaw.
  moveInput(x, z, yaw) {
    const view = worldToView({ x, z }, yaw);
    return { x: clamp(view.x, -1, 1), z: clamp(view.z, -1, 1) };
  }
}

class FugitivePilot extends Pilot {
  #grid;
  #route = null;
  #costs;
  #exposureWeight;
  #zones = new Map();
  #startDelay;
  #yaw = 0;
  #pause = 0;
  #visitedCover = new Set();
  #previous = null;
  #stuck = 0;
  #sidestep = null;
  #wander = null;
  #sprintStart;
  #sprinting = false;

  constructor(playerId, setup, random) {
    super(playerId, setup, random);
    this.#grid = getGrid(setup.map);
    this.#costs = new Float64Array(this.#grid.type.length).fill(1);
    this.#exposureWeight = this.between(EXPOSURE_WEIGHT);
    this.#startDelay = this.between(START_DELAY_S);
    this.#sprintStart = this.between(SPRINT_START);
  }

  think(state, dt) {
    const self = state.players.find((player) => player.id === this.id);
    if (!self?.alive) return IDLE;
    if (state.timeMs < 0) return this.#wait(self, dt);
    if (this.#startDelay > 0) {
      this.#startDelay -= dt;
      return this.#hold(false);
    }
    // Touché, il quitte son abri et file.
    if (self.boosted) this.#pause = 0;
    if (this.#pause > 0) {
      this.#pause -= dt;
      this.#previous = null;
      return this.#hold(true);
    }
    return this.#advance(self, dt);
  }

  // Sans bouger, accroupi ou non.
  #hold(crouch) {
    return { ...IDLE, action: crouch, yaw: this.#yaw, pitch: 0 };
  }

  // Sprinte à découvert ou après un tir encaissé, jusqu'à vider la jauge ou se mettre à
  // l'abri.
  #wantsSprint(self) {
    const exposed =
      self.boosted ||
      this.#grid.exposure[this.#grid.indexAt(self.x, self.z)] >= SPRINT_EXPOSURE;
    if (!exposed || self.stamina <= 0) this.#sprinting = false;
    else if (self.boosted || self.stamina >= this.#sprintStart) this.#sprinting = true;
    return this.#sprinting;
  }

  #walk(dx, dz, strength, crouch, dt) {
    const wanted = Math.atan2(-dx, -dz);
    const turn = wrap(wanted - this.#yaw);
    this.#yaw = wrap(this.#yaw + clamp(turn, -TURN_RATE * dt, TURN_RATE * dt));
    const length = Math.hypot(dx, dz) || 1;
    const move = this.moveInput((dx / length) * strength, (dz / length) * strength, this.#yaw);
    return { ...IDLE, ...move, action: crouch, yaw: this.#yaw, pitch: 0 };
  }

  // Préparation : le bot s'agite dans la zone de départ.
  #wait(self, dt) {
    if (this.#wander) this.#wander.left -= dt;
    if (!this.#wander || this.#wander.left <= 0) {
      const { startZone, halfWidth, halfLength } = this.map;
      const limit = halfWidth - 1;
      this.#wander = {
        left: this.between(WANDER_S),
        x: clamp(self.x + this.between([-WANDER_REACH, WANDER_REACH]), -limit, limit),
        z: this.between([startZone.minZ + 0.8, halfLength - 1]),
        crouch: this.random() < WANDER_CROUCH_CHANCE,
      };
    }
    const dx = this.#wander.x - self.x;
    const dz = this.#wander.z - self.z;
    if (Math.hypot(dx, dz) < 0.4) return this.#hold(this.#wander.crouch);
    return this.#walk(dx, dz, WANDER_STRENGTH, this.#wander.crouch, dt);
  }

  // Prix d'une unité parcourue dans une case.
  #cost(index) {
    const grid = this.#grid;
    const { x, z } = grid.center(index);
    const zone = `${Math.floor(x / ZONE_SIZE)},${Math.floor(z / ZONE_SIZE)}`;
    let bias = this.#zones.get(zone);
    if (bias === undefined) {
      bias = 1 + this.random() * ZONE_BIAS;
      this.#zones.set(zone, bias);
    }
    let cost = (1 + this.#exposureWeight * grid.exposure[index]) * bias * this.#costs[index];
    if (grid.type[index] === CROUCHING) cost *= CROUCH_COST;
    if (grid.cover[index] >= 0) cost *= COVER_COST;
    return cost;
  }

  // Vrai à l'arrivée derrière un muret pas encore utilisé.
  #reachesCover(self) {
    const grid = this.#grid;
    const wall = grid.cover[grid.indexAt(self.x, self.z)];
    if (wall < 0 || this.#visitedCover.has(wall)) return false;
    const box = this.map.boxes.filter((entry) => entry.kind === 'lowWall')[wall];
    if (self.x < box.x0 + COVER_MARGIN || self.x > box.x1 - COVER_MARGIN) return false;
    this.#visitedCover.add(wall);
    return true;
  }

  #advance(self, dt) {
    if (!self.boosted && this.#reachesCover(self)) {
      this.#pause = this.between(PAUSE_S);
      return this.#hold(true);
    }
    const grid = this.#grid;
    this.#route ??= grid.routeToExit((index) => this.#cost(index));
    const start = grid.startCell(self.x, self.z, this.#route);
    // Hors de tout chemin (sur le toit d'un obstacle) : filer vers la baie.
    if (start === null) return this.#walk(0, -1, 1, false, dt);

    const path = [start];
    while (path.length <= LOOKAHEAD) {
      const next = this.#route.next[path.at(-1)];
      if (next < 0) break;
      path.push(next);
    }
    // Baissé à l'approche d'un conduit et tant qu'on y est.
    const crouch = path
      .slice(0, CROUCH_AHEAD + 1)
      .some((index) => grid.type[index] === CROUCHING);

    // Le point le plus avancé du chemin atteignable en ligne droite.
    let aim = grid.center(path[Math.min(1, path.length - 1)]);
    for (let step = 2; step < path.length; step += 1) {
      const point = grid.center(path[step]);
      if (!grid.isClear(self, point, crouch)) break;
      aim = point;
    }
    // Dans le sas, il n'y a plus de case suivante : continuer vers la baie.
    if (path.length === 1) aim = { x: aim.x, z: aim.z - 1 };

    if (this.#sidestep) {
      this.#sidestep.left -= dt;
      const { x, z } = this.#sidestep;
      if (this.#sidestep.left <= 0) this.#sidestep = null;
      return this.#walk(x, z, 1, crouch, dt);
    }
    if (this.#isStuck(self, dt)) this.#reroute(self, aim);
    return {
      ...this.#walk(aim.x - self.x, aim.z - self.z, 1, crouch, dt),
      sprint: !crouch && this.#wantsSprint(self),
    };
  }

  #isStuck(self, dt) {
    const previous = this.#previous;
    this.#previous = { x: self.x, z: self.z };
    if (!previous) {
      this.#stuck = 0;
      return false;
    }
    const speed = Math.hypot(self.x - previous.x, self.z - previous.z) / dt;
    this.#stuck = speed < STUCK_SPEED ? this.#stuck + dt : 0;
    if (this.#stuck < STUCK_S) return false;
    this.#stuck = 0;
    return true;
  }

  // Renchérit les cases autour de l'endroit qui bloque, s'écarte, puis recalcule la route.
  #reroute(self, aim) {
    const grid = this.#grid;
    for (let index = 0; index < this.#costs.length; index += 1) {
      const { x, z } = grid.center(index);
      if (Math.hypot(x - aim.x, z - aim.z) <= DETOUR_RADIUS) this.#costs[index] *= DETOUR_COST;
    }
    this.#route = null;
    const side = this.random() < 0.5 ? -1 : 1;
    const dx = aim.x - self.x;
    const dz = aim.z - self.z;
    this.#sidestep = { left: SIDESTEP_S, x: -dz * side, z: dx * side };
  }
}

class SniperPilot extends Pilot {
  #sniperIds;
  #eyeHeight;
  #claims;
  #yaw = null;
  #pitch = 0;
  // Ce que le bot sait de chaque Fuyard.
  #memory = new Map();
  #targetId = null;
  #error = null;
  #lead;
  #fired = false;
  #scan = null;
  #post = null;

  constructor(playerId, setup, shared, random) {
    super(playerId, setup, random);
    this.#sniperIds = new Set(setup.sniperIds);
    this.#eyeHeight = setup.eye.standing;
    // Cible de chaque bot Chasseur de la rotation.
    shared.claims ??= new Map();
    this.#claims = shared.claims;
    this.#lead = this.between(LEAD_S);
  }

  think(state, dt) {
    const self = state.players.find((player) => player.id === this.id);
    // Pendant la préparation, le Chasseur est aveuglé : il ne fait rien.
    if (!self?.alive || state.timeMs < 0) return IDLE;
    if (this.#yaw === null) {
      this.#yaw = yawOf(self);
      this.#pitch = self.pitch;
    }
    const eye = { x: self.x, y: self.y + this.#eyeHeight, z: self.z };
    const fugitives = state.players.filter(
      (player) => player.alive && !this.#sniperIds.has(player.id),
    );
    this.#observe(eye, fugitives, dt);
    const target = this.#chooseTarget(eye);

    if (!target) {
      this.#fired = false;
      const move = this.#reposition(self, dt);
      this.#sweep(eye, dt);
      return { ...IDLE, ...move, yaw: this.#yaw, pitch: this.#pitch, viewTime: state.timeMs };
    }

    const wanted = lookAt(eye, this.#aimPoint(eye, target, dt));
    this.#turn(wanted, AIM.maxRate, dt);
    const distance = Math.hypot(target.point.x - eye.x, target.point.z - eye.z);
    const aligned = this.#angleTo(wanted) <= Math.atan2(ALIGN_RADIUS, distance);
    // Le tir se déclenche à l'appui : l'action est relâchée au pas suivant.
    const action =
      !this.#fired &&
      aligned &&
      self.cooldown === 0 &&
      target.hidden === 0 &&
      target.tracked >= MIN_TRACK_S;
    this.#fired = action;
    if (action) target.tracked *= RECOIL;
    return {
      ...IDLE,
      zoom: true,
      action,
      yaw: this.#yaw,
      pitch: this.#pitch,
      viewTime: state.timeMs,
    };
  }

  #heightOf(fugitive) {
    return fugitive.crouched ? BODY.crouchedHeight : BODY.standingHeight;
  }

  // Point visible d'un Fuyard, ou null s'il est entièrement caché.
  #sight(eye, fugitive, heights) {
    const height = this.#heightOf(fugitive);
    const dx = fugitive.x - eye.x;
    const dz = fugitive.z - eye.z;
    const length = Math.hypot(dx, dz) || 1;
    for (const share of heights) {
      for (const side of SIGHT_SIDES) {
        const point = {
          x: fugitive.x - (dz / length) * side,
          y: fugitive.y + height * share,
          z: fugitive.z + (dx / length) * side,
        };
        if (isVisible(this.map, eye, point)) return point;
      }
    }
    return null;
  }

  #observe(eye, fugitives, dt) {
    const present = new Set(fugitives.map((fugitive) => fugitive.id));
    for (const id of this.#memory.keys()) {
      if (!present.has(id)) this.#memory.delete(id);
    }
    for (const fugitive of fugitives) {
      let record = this.#memory.get(fugitive.id);
      if (!record) {
        record = {
          id: fugitive.id,
          seen: 0,
          hidden: 0,
          tracked: 0,
          reaction: this.between(REACTION_S),
          heights: this.random() < HEAD_CHANCE ? HEAD_HEIGHTS : SIGHT_HEIGHTS,
          point: null,
          // Vrai quand ni le torse ni les jambes ne sont visibles.
          peeking: false,
          velocity: { x: 0, z: 0 },
          last: null,
        };
        this.#memory.set(fugitive.id, record);
      }
      const point = this.#sight(eye, fugitive, record.heights);
      if (point) {
        if (record.last) {
          record.velocity = {
            x: (fugitive.x - record.last.x) / dt,
            z: (fugitive.z - record.last.z) / dt,
          };
        }
        record.last = { x: fugitive.x, z: fugitive.z };
        record.point = point;
        record.peeking = point.y - fugitive.y > this.#heightOf(fugitive) * HEAD.base;
        record.seen += dt;
        record.hidden = 0;
        continue;
      }
      record.last = null;
      record.hidden += dt;
      if (record.hidden > MEMORY_S && record.seen > 0) {
        // Perdu de vue : il faudra réagir de nouveau.
        record.seen = 0;
        record.tracked = 0;
        record.reaction = this.between(REACTION_S);
      }
    }
  }

  #angleTo({ yaw, pitch }) {
    const a = aimDirection(this.#yaw, this.#pitch);
    const b = aimDirection(yaw, pitch);
    return Math.acos(clamp(a.x * b.x + a.y * b.y + a.z * b.z, -1, 1));
  }

  // La cible la plus facile à rejoindre parmi celles que le bot a eu le temps de voir, en
  // laissant à l'autre bot Chasseur la sienne.
  #chooseTarget(eye) {
    const claimed = new Set(
      [...this.#claims].filter(([id]) => id !== this.id).map(([, targetId]) => targetId),
    );
    let best = null;
    let bestScore = Infinity;
    for (const record of this.#memory.values()) {
      const current = record.id === this.#targetId;
      const noticed = record.seen >= record.reaction;
      if (!noticed || (record.hidden > 0 && !(current && record.hidden <= MEMORY_S))) continue;
      const distance = Math.hypot(record.point.x - eye.x, record.point.z - eye.z);
      let score = this.#angleTo(lookAt(eye, record.point)) + distance * 0.004;
      if (claimed.has(record.id)) score += 10;
      if (current) score -= 0.25;
      if (score < bestScore) {
        best = record;
        bestScore = score;
      }
    }
    if (best?.id !== this.#targetId) {
      this.#targetId = best?.id ?? null;
      this.#error = null;
    }
    if (best) this.#claims.set(this.id, best.id);
    else this.#claims.delete(this.id);
    return best;
  }

  #randomOffset() {
    const angle = this.random() * 2 * Math.PI;
    const radius = Math.sqrt(this.random());
    return { side: Math.cos(angle) * radius, up: Math.sin(angle) * radius };
  }

  // Le point que le bot croit viser : la cible, un peu anticipée, avec une erreur qui
  // dérive et se resserre pendant le suivi.
  #aimPoint(eye, target, dt) {
    if (target.hidden === 0) target.tracked += dt;
    if (!this.#error || this.#error.left <= 0) {
      const duration = this.between(ERROR_CHANGE_S);
      const from = this.#error?.to ?? this.#randomOffset();
      this.#error = { from, to: this.#randomOffset(), left: duration, duration };
    }
    this.#error.left -= dt;
    const { from, to, left, duration } = this.#error;
    const alpha = clamp(1 - left / duration, 0, 1);
    const side = from.side + (to.side - from.side) * alpha;
    const up = from.up + (to.up - from.up) * alpha;
    const amplitude =
      (ERROR.end + (ERROR.start - ERROR.end) * Math.exp(-target.tracked / ERROR.settleS)) *
      (target.peeking ? PEEK_ERROR : 1);

    const dx = target.point.x - eye.x;
    const dz = target.point.z - eye.z;
    const length = Math.hypot(dx, dz) || 1;
    const lead = target.hidden === 0 ? this.#lead : 0;
    return {
      x: target.point.x + target.velocity.x * lead - (dz / length) * side * amplitude,
      y: target.point.y + up * amplitude * ERROR.vertical,
      z: target.point.z + target.velocity.z * lead + (dx / length) * side * amplitude,
    };
  }

  // La visée tourne vers l'angle voulu, vite au début puis en douceur, sans dépasser rate.
  #turn({ yaw, pitch }, rate, dt) {
    const blend = 1 - Math.exp(-AIM.sharpness * dt);
    const limit = rate * dt;
    this.#yaw = wrap(this.#yaw + clamp(wrap(yaw - this.#yaw) * blend, -limit, limit));
    this.#pitch = clamp(
      this.#pitch + clamp((pitch - this.#pitch) * blend, -limit, limit),
      -PITCH_LIMIT,
      PITCH_LIMIT,
    );
  }

  // Sans cible, le bot balaie le hangar du regard.
  #sweep(eye, dt) {
    if (this.#scan) this.#scan.left -= dt;
    if (!this.#scan || this.#scan.left <= 0) {
      const { halfWidth, halfLength, startZone } = this.map;
      const side = halfWidth - SCAN_MARGIN.side;
      this.#scan = {
        left: this.between(SCAN_S),
        x: this.between([-side, side]),
        y: 1,
        z: this.between([-halfLength + SCAN_MARGIN.north, startZone.minZ]),
      };
    }
    this.#turn(lookAt(eye, this.#scan), AIM.scanRate, dt);
  }

  // Sans cible, il change de poste de temps en temps pour découvrir d'autres angles.
  #reposition(self, dt) {
    if (this.#post) this.#post.left -= dt;
    if (!this.#post || this.#post.left <= 0) {
      const { minX, maxX, maxZ } = this.map.sniperArea;
      this.#post = {
        left: this.between(POST_S),
        x: this.between([minX, maxX]),
        z: this.between([maxZ - 1, maxZ]),
      };
    }
    const dx = this.#post.x - self.x;
    const dz = this.#post.z - self.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 0.4) return { x: 0, z: 0 };
    return this.moveInput(
      (dx / distance) * POST_STRENGTH,
      (dz / distance) * POST_STRENGTH,
      this.#yaw,
    );
  }
}

export function createPilot({ playerId, setup, shared, random = Math.random }) {
  if (setup.sniperIds.includes(playerId)) {
    return new SniperPilot(playerId, setup, shared, random);
  }
  return new FugitivePilot(playerId, setup, random);
}
