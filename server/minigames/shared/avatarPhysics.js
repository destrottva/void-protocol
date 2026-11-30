// Physique des avatars, utilisable par n'importe quel mini-jeu. Le serveur est seul à
// calculer les positions. Repère : y vers le haut, y = 0 au niveau du sol, la position
// d'un avatar est celle de ses pieds.

export const PHYSICS = Object.freeze({
  moveSpeed: 8,
  groundAcceleration: 60,
  airAcceleration: 28,
  gravity: 28,
  jumpVelocity: 10.5,
  coyoteTime: 0.1,
  jumpBufferTime: 0.12,
  knockbackDamping: 5,
  radius: 0.55,
  height: 1.8,
  ledgeDepth: 0.35,
});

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

function approach(current, target, maxDelta) {
  if (current < target) return Math.min(current + maxDelta, target);
  return Math.max(current - maxDelta, target);
}

// Avance un avatar d'un pas. isSupported(x, z) indique si un sol existe à cet endroit.
// Renvoie { jumped } pour permettre au mini-jeu de diffuser l'événement.
export function stepBody(body, dt, isSupported) {
  let { x: inputX, z: inputZ } = body.input;
  const length = Math.hypot(inputX, inputZ);
  if (length > 1) {
    inputX /= length;
    inputZ /= length;
  }
  if (length > 0.01) body.facing = Math.atan2(inputX, inputZ);

  const acceleration = body.grounded ? PHYSICS.groundAcceleration : PHYSICS.airAcceleration;
  body.vx = approach(body.vx, inputX * PHYSICS.moveSpeed, acceleration * dt);
  body.vz = approach(body.vz, inputZ * PHYSICS.moveSpeed, acceleration * dt);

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
  body.x += (body.vx + body.knockX) * dt;
  body.z += (body.vz + body.knockZ) * dt;
  body.vy -= PHYSICS.gravity * dt;
  body.y += body.vy * dt;

  // Un avatar tombé sous le rebord ne peut pas revenir à travers la plateforme.
  if (body.falling && isSupported(body.x, body.z)) {
    body.x = previousX;
    body.z = previousZ;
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

// Écarte les avatars qui se chevauchent.
export function separateBodies(bodies) {
  const minimum = PHYSICS.radius * 2;
  for (let i = 0; i < bodies.length; i += 1) {
    for (let j = i + 1; j < bodies.length; j += 1) {
      const a = bodies[i];
      const b = bodies[j];
      if (a.falling || b.falling || Math.abs(a.y - b.y) >= PHYSICS.height) continue;
      let dx = b.x - a.x;
      let dz = b.z - a.z;
      let distance = Math.hypot(dx, dz);
      if (distance >= minimum) continue;
      if (distance < 0.0001) {
        dx = 1;
        dz = 0;
        distance = 1;
      }
      const correction = (minimum - distance) / 2;
      const normalX = dx / distance;
      const normalZ = dz / distance;
      a.x -= normalX * correction;
      a.z -= normalZ * correction;
      b.x += normalX * correction;
      b.z += normalZ * correction;
    }
  }
}
