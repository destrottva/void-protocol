// Physique des avatars, utilisable par n'importe quel mini-jeu. Le serveur est seul à
// calculer les positions. Repère : y vers le haut, y = 0 au niveau du sol, la position
// d'un avatar est celle de ses pieds.
//
// Les avatars sont des cylindres solides : un contact bloque uniquement celui qui avance,
// sans jamais déplacer l'autre. Seule une action d'un mini-jeu (une poussée, par exemple)
// peut déplacer un autre joueur.

export const PHYSICS = Object.freeze({
  moveSpeed: 8,
  // Vitesses d'interpolation de la vélocité (par seconde) : plus la valeur est haute,
  // plus la vitesse visée est atteinte rapidement.
  accelerationRate: 9,
  brakingRate: 11,
  airControlRate: 5,
  restSpeed: 0.05,
  gravity: 28,
  jumpVelocity: 10.5,
  coyoteTime: 0.1,
  jumpBufferTime: 0.12,
  knockbackDamping: 5,
  radius: 0.55,
  height: 1.8,
  headSlideSpeed: 6,
  ledgeDepth: 0.35,
});

const CONTACT_DISTANCE = PHYSICS.radius * 2;
const MAX_SLIDE_PASSES = 3;
const EPSILON = 1e-6;

const NEUTRAL_INPUT = Object.freeze({ x: 0, z: 0, jump: false, action: false });

export function createAvatarBody({ x, z, facing }) {
  return {
    x,
    y: 0,
    z,
    vx: 0,
    vy: 0,
    vz: 0,
    knockX: 0,
    knockZ: 0,
    facing,
    grounded: true,
    falling: false,
    coyote: PHYSICS.coyoteTime,
    jumpBuffer: 0,
    actionQueued: false,
    input: { ...NEUTRAL_INPUT },
  };
}

// Mémorise les entrées. Les appuis sur saut et action sont retenus jusqu'au prochain pas
// de simulation pour qu'un appui très bref ne soit pas perdu. Avant le départ de la
// manche (live = false), seuls les états maintenus sont enregistrés.
export function receiveInput(body, input, live) {
  if (live) {
    if (input.jump && !body.input.jump) body.jumpBuffer = PHYSICS.jumpBufferTime;
    if (input.action && !body.input.action) body.actionQueued = true;
  }
  body.input = { ...input };
}

export function consumeAction(body) {
  const queued = body.actionQueued;
  body.actionQueued = false;
  return queued;
}

// Rapproche progressivement la vitesse de la vitesse visée.
function easeVelocity(current, target, blend) {
  const next = current + (target - current) * blend;
  return Math.abs(target - next) < PHYSICS.restSpeed ? target : next;
}

// Direction horizontale (unitaire) allant de l'obstacle vers l'avatar. Des centres
// confondus renvoient la direction regardée par l'avatar.
function normalFrom(obstacle, body) {
  const dx = body.x - obstacle.x;
  const dz = body.z - obstacle.z;
  const distance = Math.hypot(dx, dz);
  if (distance < EPSILON) {
    return { x: Math.sin(body.facing), z: Math.cos(body.facing), distance: 0 };
  }
  return { x: dx / distance, z: dz / distance, distance };
}

// Retire d'un vecteur (body[keyX], body[keyZ]) sa composante dirigée contre la normale.
function removeInward(body, keyX, keyZ, normal) {
  const inward = body[keyX] * normal.x + body[keyZ] * normal.z;
  if (inward >= 0) return;
  body[keyX] -= inward * normal.x;
  body[keyZ] -= inward * normal.z;
}

// Premier obstacle rencontré pendant le déplacement (dx, dz) et fraction parcourue.
function firstContact(body, dx, dz, obstacles) {
  let fraction = 1;
  let obstacle = null;
  const lengthSquared = dx * dx + dz * dz;
  for (const other of obstacles) {
    if (Math.abs(body.y - other.y) >= PHYSICS.height - EPSILON) continue;
    const offsetX = body.x - other.x;
    const offsetZ = body.z - other.z;
    const closing = dx * offsetX + dz * offsetZ;
    // S'éloigner d'un obstacle ou le longer reste toujours possible.
    if (closing >= -EPSILON * EPSILON) continue;
    const gap = offsetX * offsetX + offsetZ * offsetZ - CONTACT_DISTANCE * CONTACT_DISTANCE;
    let contact = 0;
    if (gap > 0) {
      const discriminant = closing * closing - lengthSquared * gap;
      if (discriminant <= 0) continue;
      contact = Math.max(0, (-closing - Math.sqrt(discriminant)) / lengthSquared);
    }
    if (contact < fraction) {
      fraction = contact;
      obstacle = other;
    }
  }
  return { fraction, obstacle };
}

// Déplace l'avatar à l'horizontale : au contact, le mouvement restant glisse le long du
// cylindre rencontré. Les obstacles ne sont jamais modifiés.
function moveHorizontally(body, dx, dz, obstacles) {
  let remainingX = dx;
  let remainingZ = dz;
  for (let pass = 0; pass < MAX_SLIDE_PASSES; pass += 1) {
    const { fraction, obstacle } = firstContact(body, remainingX, remainingZ, obstacles);
    body.x += remainingX * fraction;
    body.z += remainingZ * fraction;
    if (!obstacle) return;

    const normal = normalFrom(obstacle, body);
    remainingX *= 1 - fraction;
    remainingZ *= 1 - fraction;
    const inward = remainingX * normal.x + remainingZ * normal.z;
    if (inward < 0) {
      remainingX -= inward * normal.x;
      remainingZ -= inward * normal.z;
    }
    // L'élan d'une poussée est absorbé par l'obstacle.
    removeInward(body, 'knockX', 'knockZ', normal);
  }
}

// Déplacement vertical contre les autres cylindres. Renvoie l'avatar sur la tête duquel
// on retombe, ou null.
function moveVertically(body, dy, obstacles) {
  let nextY = body.y + dy;
  let support = null;
  for (const other of obstacles) {
    if (normalFrom(other, body).distance >= CONTACT_DISTANCE - EPSILON) continue;
    const top = other.y + PHYSICS.height;
    if (dy <= 0 && body.y >= top - EPSILON && nextY < top) {
      nextY = top;
      support = other;
      body.vy = 0;
    } else if (
      dy > 0 &&
      body.y + PHYSICS.height <= other.y + EPSILON &&
      nextY + PHYSICS.height > other.y
    ) {
      nextY = other.y - PHYSICS.height;
      body.vy = 0;
    }
  }
  body.y = nextY;
  return support;
}

// On ne tient pas sur la tête d'un autre : seul l'avatar du dessus glisse vers le bord.
function slideOffHead(body, support, previousDistance, dt, obstacles) {
  const normal = normalFrom(support, body);
  const wanted = Math.min(CONTACT_DISTANCE, previousDistance + PHYSICS.headSlideSpeed * dt);
  const missing = wanted - normal.distance;
  if (missing > 0) moveHorizontally(body, normal.x * missing, normal.z * missing, obstacles);
  removeInward(body, 'vx', 'vz', normal);
}

// Avance un avatar d'un pas. isSupported(x, z) indique si un sol existe à cet endroit ;
// bodies liste les avatars solides (celui qui avance peut y figurer).
// gravityScale multiplie la gravité (1 par défaut : comportement habituel).
// Renvoie { jumped } pour permettre au mini-jeu de diffuser l'événement.
export function stepBody(body, dt, isSupported, bodies = [], gravityScale = 1) {
  const obstacles = body.falling ? [] : bodies.filter((o) => o !== body && !o.falling);

  let { x: inputX, z: inputZ } = body.input;
  const length = Math.hypot(inputX, inputZ);
  if (length > 1) {
    inputX /= length;
    inputZ /= length;
  }
  const steering = length > 0.01;
  if (steering) body.facing = Math.atan2(inputX, inputZ);

  let rate = PHYSICS.airControlRate;
  if (body.grounded) rate = steering ? PHYSICS.accelerationRate : PHYSICS.brakingRate;
  const blend = 1 - Math.exp(-rate * dt);
  body.vx = easeVelocity(body.vx, inputX * PHYSICS.moveSpeed, blend);
  body.vz = easeVelocity(body.vz, inputZ * PHYSICS.moveSpeed, blend);

  body.coyote = body.grounded ? PHYSICS.coyoteTime : Math.max(0, body.coyote - dt);

  let jumped = false;
  if (body.jumpBuffer > 0 && body.coyote > 0 && !body.falling) {
    body.vy = PHYSICS.jumpVelocity;
    body.grounded = false;
    body.coyote = 0;
    body.jumpBuffer = 0;
    jumped = true;
  } else {
    body.jumpBuffer = Math.max(0, body.jumpBuffer - dt);
  }

  const damping = Math.exp(-PHYSICS.knockbackDamping * dt);
  body.knockX *= damping;
  body.knockZ *= damping;

  const wasAbove = body.y >= -PHYSICS.ledgeDepth;
  const previousX = body.x;
  const previousZ = body.z;
  moveHorizontally(body, (body.vx + body.knockX) * dt, (body.vz + body.knockZ) * dt, obstacles);

  // Un avatar tombé sous le rebord ne peut pas revenir à travers la plateforme.
  if (body.falling && isSupported(body.x, body.z)) {
    body.x = previousX;
    body.z = previousZ;
  }

  body.vy -= PHYSICS.gravity * gravityScale * dt;
  const support = moveVertically(body, body.vy * dt, obstacles);
  if (support) {
    const previousDistance = Math.hypot(previousX - support.x, previousZ - support.z);
    slideOffHead(body, support, previousDistance, dt, obstacles);
  }

  if (!body.falling && wasAbove && body.y <= 0 && isSupported(body.x, body.z)) {
    body.y = 0;
    body.vy = 0;
    body.grounded = true;
  } else {
    body.grounded = false;
    if (body.y < -PHYSICS.ledgeDepth) body.falling = true;
  }

  return { jumped };
}
