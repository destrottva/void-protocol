// Physique d'avatars dans un décor de boîtes alignées sur les axes, avec accroupissement,
// et lancer de rayon. Utilisable par n'importe quel mini-jeu ; le serveur est seul à
// calculer. Repère : y vers le haut, la position d'un avatar est celle de ses pieds.
//
// Contre le décor, un avatar occupe un carré de côté 2 x radius. Entre eux, les avatars
// sont des cylindres solides : un contact ne déplace que celui qui avance.

export const BODY = Object.freeze({
  radius: 0.5,
  standingHeight: 1.9,
  crouchedHeight: 1.1,
  standingEye: 1.55,
  crouchedEye: 0.85,
  // Vitesses d'interpolation de la vélocité (par seconde).
  accelerationRate: 9,
  brakingRate: 11,
  airControlRate: 5,
  restSpeed: 0.05,
  gravity: 28,
  jumpVelocity: 10.5,
  coyoteTime: 0.1,
  jumpBufferTime: 0.12,
  headSlideSpeed: 6,
});

const CONTACT_DISTANCE = BODY.radius * 2;
const EPSILON = 1e-6;

export function createBody({ x, y = 0, z }) {
  return {
    x,
    y,
    z,
    vx: 0,
    vy: 0,
    vz: 0,
    crouched: false,
    grounded: true,
    coyote: BODY.coyoteTime,
    jumpBuffer: 0,
  };
}

export function heightOf(body) {
  return body.crouched ? BODY.crouchedHeight : BODY.standingHeight;
}

export function eyeHeightOf(body) {
  return body.crouched ? BODY.crouchedEye : BODY.standingEye;
}

export function queueJump(body) {
  body.jumpBuffer = BODY.jumpBufferTime;
}

function overlapsBox(x, y, z, height, box) {
  return (
    x + BODY.radius > box.x0 + EPSILON &&
    x - BODY.radius < box.x1 - EPSILON &&
    z + BODY.radius > box.z0 + EPSILON &&
    z - BODY.radius < box.z1 - EPSILON &&
    y + height > box.y0 + EPSILON &&
    y < box.y1 - EPSILON
  );
}

function overlapsVertically(y, height, other) {
  return y + height > other.y + EPSILON && y < other.y + heightOf(other) - EPSILON;
}

function isBlocked(x, y, z, height, boxes) {
  return boxes.some((box) => overlapsBox(x, y, z, height, box));
}

// S'accroupir est toujours possible ; se relever exige la place au-dessus de la tête.
export function setCrouched(body, crouched, boxes, others = []) {
  if (body.crouched === crouched) return;
  if (!crouched) {
    const height = BODY.standingHeight;
    if (isBlocked(body.x, body.y, body.z, height, boxes)) return;
    const headTaken = others.some(
      (other) =>
        other !== body &&
        Math.hypot(body.x - other.x, body.z - other.z) < CONTACT_DISTANCE - EPSILON &&
        overlapsVertically(body.y, height, other),
    );
    if (headTaken) return;
  }
  body.crouched = crouched;
}

function easeVelocity(current, target, blend) {
  const next = current + (target - current) * blend;
  return Math.abs(target - next) < BODY.restSpeed ? target : next;
}

// Déplacement le long d'un seul axe horizontal, arrêté au contact du décor et des limites.
function moveAxis(body, axis, delta, boxes, bounds) {
  if (delta === 0) return;
  const velocity = axis === 'x' ? 'vx' : 'vz';
  const low = axis === 'x' ? bounds.minX : bounds.minZ;
  const high = axis === 'x' ? bounds.maxX : bounds.maxZ;
  let next = body[axis] + delta;

  if (next < low || next > high) {
    next = Math.max(low, Math.min(high, next));
    body[velocity] = 0;
  }
  const height = heightOf(body);
  for (const box of boxes) {
    const x = axis === 'x' ? next : body.x;
    const z = axis === 'z' ? next : body.z;
    if (!overlapsBox(x, body.y, z, height, box)) continue;
    next = delta > 0 ? box[`${axis}0`] - BODY.radius : box[`${axis}1`] + BODY.radius;
    body[velocity] = 0;
  }
  body[axis] = next;
}

function isInside(x, z, bounds) {
  return x >= bounds.minX && x <= bounds.maxX && z >= bounds.minZ && z <= bounds.maxZ;
}

// Replace l'avatar au bord du cylindre rencontré, ce qui le fait glisser autour. Si la
// place est prise par le décor, il reste où il était.
function resolveContacts(body, previousX, previousZ, others, boxes, bounds) {
  const height = heightOf(body);
  for (const other of others) {
    if (!overlapsVertically(body.y, height, other)) continue;
    const dx = body.x - other.x;
    const dz = body.z - other.z;
    const distance = Math.hypot(dx, dz);
    if (distance >= CONTACT_DISTANCE - EPSILON) continue;
    // S'éloigner d'un avatar reste toujours possible.
    if (distance >= Math.hypot(previousX - other.x, previousZ - other.z)) continue;

    const normalX = distance < EPSILON ? 1 : dx / distance;
    const normalZ = distance < EPSILON ? 0 : dz / distance;
    const x = other.x + normalX * CONTACT_DISTANCE;
    const z = other.z + normalZ * CONTACT_DISTANCE;
    if (isInside(x, z, bounds) && !isBlocked(x, body.y, z, height, boxes)) {
      body.x = x;
      body.z = z;
    } else {
      body.x = previousX;
      body.z = previousZ;
    }
  }
}

// Déplacement vertical contre le sol, le décor et la tête des autres. Renvoie l'avatar sur
// lequel on retombe, ou null.
function moveVertically(body, dy, boxes, floor, others) {
  const height = heightOf(body);
  const falling = dy <= 0;
  let next = body.y + dy;
  let landed = false;
  let support = null;

  if (next <= floor) {
    next = floor;
    landed = true;
  }
  for (const box of boxes) {
    if (!overlapsBox(body.x, next, body.z, height, box)) continue;
    if (falling) {
      next = box.y1;
      landed = true;
    } else {
      next = box.y0 - height;
      body.vy = 0;
    }
  }
  for (const other of others) {
    if (Math.hypot(body.x - other.x, body.z - other.z) >= CONTACT_DISTANCE - EPSILON) continue;
    const top = other.y + heightOf(other);
    if (falling && body.y >= top - EPSILON && next < top) {
      next = top;
      landed = true;
      support = other;
    } else if (!falling && body.y + height <= other.y + EPSILON && next + height > other.y) {
      next = other.y - height;
      body.vy = 0;
    }
  }

  body.y = next;
  body.grounded = landed;
  if (landed) body.vy = 0;
  return support;
}

// On ne tient pas sur la tête d'un autre : seul l'avatar du dessus glisse vers le bord.
function slideOffHead(body, support, dt, boxes, bounds) {
  const dx = body.x - support.x;
  const dz = body.z - support.z;
  const distance = Math.hypot(dx, dz);
  const normalX = distance < EPSILON ? 1 : dx / distance;
  const normalZ = distance < EPSILON ? 0 : dz / distance;
  moveAxis(body, 'x', normalX * BODY.headSlideSpeed * dt, boxes, bounds);
  moveAxis(body, 'z', normalZ * BODY.headSlideSpeed * dt, boxes, bounds);
}

// Avance un avatar d'un pas.
// move : { x, z } direction voulue dans le repère du monde (longueur au plus 1).
// world : { boxes, bounds: { minX, maxX, minZ, maxZ } (limites du centre), floor, others }.
// Renvoie { jumped } pour permettre au mini-jeu de diffuser l'événement.
export function stepBody(body, dt, move, speed, { boxes, bounds, floor = 0, others = [] }) {
  const obstacles = others.filter((other) => other !== body);
  const length = Math.hypot(move.x, move.z);
  const scale = length > 1 ? 1 / length : 1;
  const steering = length > 0.01;

  let rate = BODY.airControlRate;
  if (body.grounded) rate = steering ? BODY.accelerationRate : BODY.brakingRate;
  const blend = 1 - Math.exp(-rate * dt);
  body.vx = easeVelocity(body.vx, move.x * scale * speed, blend);
  body.vz = easeVelocity(body.vz, move.z * scale * speed, blend);

  body.coyote = body.grounded ? BODY.coyoteTime : Math.max(0, body.coyote - dt);

  let jumped = false;
  if (body.jumpBuffer > 0 && body.coyote > 0) {
    body.vy = BODY.jumpVelocity;
    body.grounded = false;
    body.coyote = 0;
    body.jumpBuffer = 0;
    jumped = true;
  } else {
    body.jumpBuffer = Math.max(0, body.jumpBuffer - dt);
  }

  const previousX = body.x;
  const previousZ = body.z;
  moveAxis(body, 'x', body.vx * dt, boxes, bounds);
  moveAxis(body, 'z', body.vz * dt, boxes, bounds);
  resolveContacts(body, previousX, previousZ, obstacles, boxes, bounds);

  body.vy -= BODY.gravity * dt;
  const support = moveVertically(body, body.vy * dt, boxes, floor, obstacles);
  if (support) slideOffHead(body, support, dt, boxes, bounds);

  return { jumped };
}

// ---------------------------------------------------------------------------------------
// Lancer de rayon. origin et direction : { x, y, z }, direction unitaire. Les distances
// renvoyées sont mesurées le long du rayon.

const AXES = ['x', 'y', 'z'];

// Intervalle [entrée, sortie] du rayon dans une boîte, ou null s'il la manque.
function boxInterval(origin, direction, box) {
  let enter = -Infinity;
  let exit = Infinity;
  for (const axis of AXES) {
    const min = box[`${axis}0`];
    const max = box[`${axis}1`];
    if (Math.abs(direction[axis]) < EPSILON) {
      if (origin[axis] < min || origin[axis] > max) return null;
      continue;
    }
    let near = (min - origin[axis]) / direction[axis];
    let far = (max - origin[axis]) / direction[axis];
    if (near > far) [near, far] = [far, near];
    enter = Math.max(enter, near);
    exit = Math.min(exit, far);
    if (enter > exit) return null;
  }
  return exit < 0 ? null : [Math.max(0, enter), exit];
}

// Distance jusqu'au premier élément du décor, au plus jusqu'à la sortie de volume.
export function traceScenery(origin, direction, boxes, volume) {
  let distance = boxInterval(origin, direction, volume)?.[1] ?? 0;
  for (const box of boxes) {
    const interval = boxInterval(origin, direction, box);
    if (interval && interval[0] < distance) distance = interval[0];
  }
  return distance;
}

// Distance jusqu'à un cylindre vertical (flancs et dessus ou dessous), ou null.
export function rayCylinder(origin, direction, { x, z, y0, y1, radius }) {
  // Intervalle du rayon dans le cylindre infini.
  const offsetX = origin.x - x;
  const offsetZ = origin.z - z;
  const a = direction.x ** 2 + direction.z ** 2;
  const outside = offsetX ** 2 + offsetZ ** 2 - radius ** 2;
  let enter = -Infinity;
  let exit = Infinity;
  if (a < EPSILON) {
    if (outside > 0) return null;
  } else {
    const b = offsetX * direction.x + offsetZ * direction.z;
    const discriminant = b * b - a * outside;
    if (discriminant < 0) return null;
    const root = Math.sqrt(discriminant);
    enter = (-b - root) / a;
    exit = (-b + root) / a;
  }
  // Puis restriction à la tranche de hauteur.
  if (Math.abs(direction.y) < EPSILON) {
    if (origin.y < y0 || origin.y > y1) return null;
  } else {
    let near = (y0 - origin.y) / direction.y;
    let far = (y1 - origin.y) / direction.y;
    if (near > far) [near, far] = [far, near];
    enter = Math.max(enter, near);
    exit = Math.min(exit, far);
  }
  if (enter > exit || exit < 0) return null;
  return Math.max(0, enter);
}
