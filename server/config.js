// Constantes de règles du serveur. Toute modification doit être reportée dans CLAUDE.md.

export const DEFAULT_PORT = 3000;

export const ROOM_CODE_LENGTH = 4;
export const MIN_ROOM_CAPACITY = 3;
export const MAX_ROOM_CAPACITY = 8;
export const DEFAULT_ROOM_CAPACITY = 8;
export const MIN_PLAYERS_TO_START = 1;

// Modes de partie : tournoi aléatoire de plusieurs manches (une manche = un mini-jeu
// complet), ou sélection personnalisée de mini-jeux.
export const GAME_MODES = Object.freeze(['tournament', 'custom']);
export const DEFAULT_GAME_MODE = 'tournament';
// Même liste que TOURNAMENT_LENGTHS dans client-app/ui/ui.js.
export const TOURNAMENT_LENGTHS = Object.freeze([3, 5, 7]);
export const DEFAULT_TOURNAMENT_LENGTH = 3;
// Manches d'un mini-jeu qui ne fixe pas sa propre suite.
export const ROUNDS_PER_GAME = 2;

export const RECONNECT_WINDOW_MS = 60_000;

export const NAME_MAX_LENGTH = 16;

// Même liste que PLAYER_COLORS dans client-app/ui/colors.js.
export const PLAYER_COLORS = Object.freeze([
  '#00f0ff',
  '#ff2bd6',
  '#39ff14',
  '#ffe600',
  '#ff7a00',
  '#ff2d55',
  '#9d4dff',
  '#2d7dff',
]);

export const POINTS_BY_RANK = Object.freeze([10, 8, 6, 4, 3, 2, 1, 0]);

export const TIMINGS = Object.freeze({
  rulesMs: 10_000,
  // Attente restante quand tous les joueurs connectés sont prêts (les bots le sont d'office).
  rulesReadyMs: 2_000,
  countdownFrom: 3,
  countdownStepMs: 1_000,
  scoresMs: 5_000,
});

export const TICK_RATE = 30;

// Actions de debug acceptées ("game:debug") ; chaque manche n'en gère qu'une partie.
export const DEBUG_ACTIONS = Object.freeze(['pause', 'resume', 'nextWave', 'dropNow', 'resetArena']);

export const ADMIN_KEY_MAX_LENGTH = 128;

// Bots : nombre de pas de simulation entre deux décisions (30 / 5 = 6 décisions par seconde).
export const BOT_THINK_TICKS = 5;
// Bots : pseudos attribués dans cet ordre, précédés du préfixe interdit aux joueurs (même
// préfixe dans client-app/ui/ui.js).
export const BOT_PREFIX = '[BOT]';
export const BOT_NAMES = Object.freeze([
  'NEXUS', 'VEX', 'ORION', 'KORA', 'NOVA', 'ATLAS', 'LYRA', 'ZEPHYR',
]);
