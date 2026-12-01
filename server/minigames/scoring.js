// Classements et points. Fonctions pures.

import { POINTS_BY_RANK } from '../config.js';

// Trie les entrées (meilleure en premier) et attribue les places : les entrées égales
// partagent la même place et la place suivante est sautée (1, 1, 3).
function assignRanks(entries, compare) {
  const sorted = [...entries].sort(compare);
  let rank = 0;
  return sorted.map((entry, index) => {
    if (index === 0 || compare(sorted[index - 1], entry) !== 0) rank = index + 1;
    return { ...entry, rank };
  });
}

// Un survivant (eliminatedTick === null) passe devant tout joueur éliminé.
function survivalValue(entry) {
  return entry.eliminatedTick === null ? Number.MAX_SAFE_INTEGER : entry.eliminatedTick;
}

function withPoints(ranked) {
  return ranked.map((entry) => ({ ...entry, points: POINTS_BY_RANK[entry.rank - 1] ?? 0 }));
}

// Classement d'une manche : durée de survie, puis note de survivant propre au mini-jeu
// (survivorScore, 0 sans elle), puis nombre d'éliminations causées.
export function rankRound(participants) {
  const ranked = assignRanks(
    participants,
    (a, b) =>
      survivalValue(b) - survivalValue(a) ||
      (b.survivorScore ?? 0) - (a.survivorScore ?? 0) ||
      b.kills - a.kills,
  );
  return withPoints(ranked);
}

// Classement d'un mini-jeu noté à la performance sur l'ensemble de ses rotations :
// performance, puis nombre d'éliminations causées.
export function rankPerformances(entries) {
  const ranked = assignRanks(
    entries,
    (a, b) => b.performance - a.performance || b.kills - a.kills,
  );
  return withPoints(ranked);
}

// Classement du tournoi : total de points, puis total d'éliminations causées.
export function rankStandings(entries) {
  return assignRanks(entries, (a, b) => b.score - a.score || b.eliminations - a.eliminations);
}
