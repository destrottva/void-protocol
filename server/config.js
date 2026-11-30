// Constantes de règles du serveur. Toute modification doit être reportée dans CLAUDE.md.

export const DEFAULT_PORT = 3000;

export const ROOM_CODE_LENGTH = 4;
export const MIN_ROOM_CAPACITY = 3;
export const MAX_ROOM_CAPACITY = 8;
export const DEFAULT_ROOM_CAPACITY = 8;
export const MIN_PLAYERS_TO_START = 1;

export const MIN_GAME_COUNT = 1;
export const MAX_GAME_COUNT = 10;
export const DEFAULT_GAME_COUNT = 10;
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
  // Attente restante quand tous les joueurs connectés sont prêts.
  rulesReadyMs: 2_000,
  countdownFrom: 3,
  countdownStepMs: 1_000,
  scoresMs: 5_000,
});

export const TICK_RATE = 30;
