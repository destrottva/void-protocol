// Outils de calcul communs aux mini-jeux en vue subjective. Repère : y vers le haut ; le
// lacet 0 regarde vers les z négatifs ; les entrées de joueur sont relatives au regard
// (x vers la droite, z vers l'arrière).

export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
export const round = (value) => Math.round(value * 1000) / 1000;
export const lerp = (from, to, alpha) => from + (to - from) * alpha;
export const wrapAngle = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));

export function shuffle(items, random = Math.random) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

// Direction du regard (vecteur unitaire).
export function aimDirection(yaw, pitch = 0) {
  return {
    x: -Math.sin(yaw) * Math.cos(pitch),
    y: Math.sin(pitch),
    z: -Math.cos(yaw) * Math.cos(pitch),
  };
}

// Direction horizontale du regard.
export function forwardOf(yaw) {
  return { x: -Math.sin(yaw), z: -Math.cos(yaw) };
}

// Lacet qui regarde vers le vecteur (dx, dz) du monde.
export function yawToward(dx, dz) {
  return Math.atan2(-dx, -dz);
}

// Entrées relatives au regard -> direction dans le monde.
export function worldMove({ x, z }, yaw) {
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

// Vecteur unitaire de (dx, dz), ou { x: 0, z: 0 } s'il est nul.
export function normalize(dx, dz) {
  const length = Math.hypot(dx, dz);
  return length < 1e-6 ? { x: 0, z: 0 } : { x: dx / length, z: dz / length };
}
