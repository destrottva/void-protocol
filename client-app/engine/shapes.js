// Les 4 formes holographiques : source unique pour la scène 3D et le HUD.
// Chaque forme est un polygone de rayon voisin de 1, orienté vers le haut (axe y).

const CIRCLE_SEGMENTS = 48;
const STAR_POINTS = 5;

function circlePoints() {
  return Array.from({ length: CIRCLE_SEGMENTS }, (_, i) => {
    const angle = (i / CIRCLE_SEGMENTS) * Math.PI * 2;
    return [Math.cos(angle), Math.sin(angle)];
  });
}

function trianglePoints() {
  return [0, 1, 2].map((i) => {
    const angle = Math.PI / 2 + (i / 3) * Math.PI * 2;
    return [Math.cos(angle) * 1.12, Math.sin(angle) * 1.12 - 0.12];
  });
}

function squarePoints() {
  const half = 0.82;
  return [
    [-half, -half],
    [half, -half],
    [half, half],
    [-half, half],
  ];
}

function starPoints() {
  return Array.from({ length: STAR_POINTS * 2 }, (_, i) => {
    const radius = i % 2 === 0 ? 1.12 : 0.46;
    const angle = Math.PI / 2 + (i / (STAR_POINTS * 2)) * Math.PI * 2;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius - 0.06];
  });
}

// Identifiants envoyés par le serveur dans setup.shapes.
export const SHAPES = Object.freeze({
  circle: Object.freeze({ label: 'Cercle', color: '#00f0ff', points: circlePoints() }),
  triangle: Object.freeze({ label: 'Triangle', color: '#ff7a00', points: trianglePoints() }),
  square: Object.freeze({ label: 'Carré', color: '#39ff14', points: squarePoints() }),
  star: Object.freeze({ label: 'Étoile', color: '#ff2bd6', points: starPoints() }),
});

// Valeur de l'attribut `points` d'un <polygon> SVG.
export function svgPoints(id) {
  return SHAPES[id].points.map(([x, y]) => `${x.toFixed(3)},${(-y).toFixed(3)}`).join(' ');
}
