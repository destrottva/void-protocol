// Tampon des états reçus du serveur. L'affichage est légèrement retardé pour interpoler
// entre deux états, avec une horloge de lecture régulière : les irrégularités d'arrivée
// des messages ne se voient pas à l'écran.

// Retard d'affichage par rapport au message le plus rapide récemment reçu.
const DISPLAY_DELAY_MS = 100;
// Prolongation maximale du dernier mouvement quand un message tarde.
const MAX_EXTRAPOLATION_MS = 50;
const MAX_SNAPSHOTS = 30;
const CLOCK_SAMPLES = 30;
// L'horloge de lecture se corrige d'au plus 10 % du temps écoulé ; au-delà de l'écart
// de réinitialisation, elle est replacée d'un coup.
const CLOCK_MAX_SLEW = 0.1;
const CLOCK_RESET_MS = 250;

export function createSnapshotBuffer() {
  let snapshots = [];
  // Décalages « heure d'arrivée - temps de la manche » des derniers messages.
  let offsets = [];
  let clock = null;
  let sampledAt = null;

  function clear() {
    snapshots = [];
    offsets = [];
    clock = null;
    sampledAt = null;
  }

  // Le plus petit décalage correspond au message le moins retardé.
  function updateClock(now) {
    const target = Math.min(...offsets);
    if (clock === null || Math.abs(target - clock) > CLOCK_RESET_MS) {
      clock = target;
    } else {
      const limit = Math.max(0, now - sampledAt) * CLOCK_MAX_SLEW;
      clock += Math.min(limit, Math.max(-limit, target - clock));
    }
    sampledAt = now;
  }

  // Les deux états encadrant la date renderTime.
  function locate(renderTime) {
    const latest = snapshots.at(-1);

    if (renderTime >= latest.time) {
      const previous = snapshots.at(-2);
      if (!previous) return { from: latest, to: latest, alpha: 0 };
      const extra = Math.min(renderTime - latest.time, MAX_EXTRAPOLATION_MS);
      return { from: previous, to: latest, alpha: 1 + extra / (latest.time - previous.time) };
    }

    for (let i = snapshots.length - 2; i >= 0; i -= 1) {
      const from = snapshots[i];
      const to = snapshots[i + 1];
      if (renderTime >= from.time) {
        return { from, to, alpha: (renderTime - from.time) / (to.time - from.time) };
      }
    }
    return { from: snapshots[0], to: snapshots[0], alpha: 0 };
  }

  return {
    clear,

    // state : message game:state ; arrivedAt : heure de réception (performance.now()).
    push(state, arrivedAt) {
      // Tant que la manche n'a pas démarré, seul le dernier état compte pour l'horloge.
      if (state.tick === 0) {
        offsets = [];
        clock = null;
      }
      offsets.push(arrivedAt - state.timeMs);
      if (offsets.length > CLOCK_SAMPLES) offsets.shift();

      if (snapshots.at(-1)?.time >= state.timeMs) snapshots.pop();
      snapshots.push({
        time: state.timeMs,
        // État propre au mini-jeu (absent pour certains mini-jeux).
        game: state.game ?? null,
        players: new Map(state.players.map((player) => [player.id, player])),
      });
      if (snapshots.length > MAX_SNAPSHOTS) snapshots.shift();
    },

    // Renvoie { from, to, alpha, time } pour l'image affichée à l'heure now, ou null si
    // aucun état n'a été reçu. alpha dépasse 1 quand le dernier mouvement est prolongé.
    // time : date de la manche montrée par cette image.
    sample(now) {
      if (snapshots.length === 0) return null;
      updateClock(now);
      const frame = locate(now - clock - DISPLAY_DELAY_MS);
      const { from, to, alpha } = frame;
      return { ...frame, time: from.time + (to.time - from.time) * alpha };
    },
  };
}
