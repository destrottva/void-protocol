// Constantes de règles du serveur. Toute modification doit être reportée dans CLAUDE.md.

export const DEFAULT_PORT = 3000;

export const ROOM_CODE_LENGTH = 4;
// Mêmes limites que MIN_CAPACITY et MAX_CAPACITY dans client-app/ui/lobby.js.
export const MIN_ROOM_CAPACITY = 4;
export const MAX_ROOM_CAPACITY = 8;
export const DEFAULT_ROOM_CAPACITY = 8;
export const MIN_PLAYERS_TO_START = 1;

// Modes de partie : tournoi de mini-jeux tirés au hasard, ou sélection sur mesure.
export const GAME_MODES = Object.freeze(['tournament', 'custom']);
export const DEFAULT_GAME_MODE = 'tournament';
// Nombre de mini-jeux d'un tournoi aléatoire (même liste que TOURNAMENT_LENGTHS dans
// client-app/ui/lobby.js).
export const TOURNAMENT_LENGTHS = Object.freeze([2, 3, 4, 5, 6]);
export const DEFAULT_TOURNAMENT_LENGTH = 3;
// Nombre de manches jouées par mini-jeu, dans les deux modes (même liste que ROUND_OPTIONS
// dans client-app/ui/lobby.js).
export const ROUND_OPTIONS = Object.freeze([1, 2, 3]);
export const DEFAULT_ROUNDS_PER_GAME = 1;

export const RECONNECT_WINDOW_MS = 60_000;

export const NAME_MAX_LENGTH = 16;

// Chat du salon : messages courts et réactions prédéfinies (mêmes identifiants que EMOTES
// dans client-app/ui/lobby.js).
export const CHAT_MAX_LENGTH = 120;
export const CHAT_EMOTES = Object.freeze([
  'wave', 'ready', 'wait', 'gg', 'laugh', 'fire', 'skull', 'heart',
]);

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
  // Roulette qui désigne le prochain mini-jeu, avant ses règles.
  rouletteMs: 6_000,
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

// Longueur maximale de la clé du mode développeur (variable d'environnement ADMIN_KEY).
export const ADMIN_KEY_MAX_LENGTH = 128;

// Bots : pseudos attribués dans cet ordre, précédés du préfixe interdit aux joueurs (même
// préfixe dans client-app/ui/ui.js).
export const BOT_PREFIX = '[BOT]';
export const BOT_NAMES = Object.freeze([
  'VEX', 'ORION', 'NEXUS', 'KORA', 'NOVA', 'ATLAS', 'LYRA', 'ZEPHYR',
]);
