// Validation de tous les messages reçus des clients. Chaque fonction renvoie la valeur
// nettoyée, ou null si le message est invalide.

import {
  ADMIN_KEY_MAX_LENGTH,
  DEBUG_ACTIONS,
  DEV_GAME_IDS,
  MAX_GAME_COUNT,
  MAX_ROOM_CAPACITY,
  MIN_GAME_COUNT,
  MIN_ROOM_CAPACITY,
  NAME_MAX_LENGTH,
  PLAYER_COLORS,
  ROOM_CODE_LENGTH,
} from './config.js';

const ROOM_CODE_PATTERN = new RegExp(`^[A-Z]{${ROOM_CODE_LENGTH}}$`);
const IDENTIFIER_PATTERN = /^[0-9a-f-]{36}$/;
// Tangage maximal du regard, en radians.
const MAX_PITCH = 1.5;

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isIntegerBetween(value, min, max) {
  return Number.isInteger(value) && value >= min && value <= max;
}

export function sanitizeName(value) {
  if (typeof value !== 'string') return null;
  const cleaned = value
    .normalize('NFC')
    .replace(/[\p{C}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  const truncated = Array.from(cleaned).slice(0, NAME_MAX_LENGTH).join('').trim();
  return truncated.length > 0 ? truncated : null;
}

export function parseProfile(payload) {
  if (!isPlainObject(payload)) return null;
  const name = sanitizeName(payload.name);
  if (name === null || !PLAYER_COLORS.includes(payload.color)) return null;
  return { name, color: payload.color };
}

export function parseRoomCode(value) {
  if (typeof value !== 'string') return null;
  const code = value.trim().toUpperCase();
  return ROOM_CODE_PATTERN.test(code) ? code : null;
}

export function parseJoin(payload) {
  const profile = parseProfile(payload);
  if (!profile) return null;
  const code = parseRoomCode(payload.code);
  return code ? { code, profile } : null;
}

export function parseRejoin(payload) {
  if (!isPlainObject(payload)) return null;
  const code = parseRoomCode(payload.code);
  const { playerId, token } = payload;
  if (!code || typeof playerId !== 'string' || typeof token !== 'string') return null;
  if (!IDENTIFIER_PATTERN.test(playerId) || !IDENTIFIER_PATTERN.test(token)) return null;
  return { code, playerId, token };
}

export function parseSettings(payload) {
  if (!isPlainObject(payload)) return null;
  const settings = {};
  if (payload.maxPlayers !== undefined) {
    if (!isIntegerBetween(payload.maxPlayers, MIN_ROOM_CAPACITY, MAX_ROOM_CAPACITY)) return null;
    settings.maxPlayers = payload.maxPlayers;
  }
  if (payload.gameCount !== undefined) {
    if (!isIntegerBetween(payload.gameCount, MIN_GAME_COUNT, MAX_GAME_COUNT)) return null;
    settings.gameCount = payload.gameCount;
  }
  if (payload.debugGame !== undefined) {
    if (payload.debugGame !== null && !DEV_GAME_IDS.includes(payload.debugGame)) return null;
    settings.debugGame = payload.debugGame;
  }
  return Object.keys(settings).length > 0 ? settings : null;
}

export function parseBotRemoval(payload) {
  if (!isPlainObject(payload)) return null;
  const { playerId } = payload;
  if (typeof playerId !== 'string' || !IDENTIFIER_PATTERN.test(playerId)) return null;
  return { playerId };
}

export function parseAdminLogin(payload) {
  if (!isPlainObject(payload)) return null;
  const { key } = payload;
  if (typeof key !== 'string' || key.length === 0 || key.length > ADMIN_KEY_MAX_LENGTH) return null;
  return { key };
}

export function parseDebug(payload) {
  if (!isPlainObject(payload)) return null;
  return DEBUG_ACTIONS.includes(payload.action) ? { action: payload.action } : null;
}

function isOptionalNumber(value) {
  return value === undefined || Number.isFinite(value);
}

// Ramène un angle dans [-π, π[.
function wrapAngle(angle) {
  const turn = Math.PI * 2;
  return ((((angle + Math.PI) % turn) + turn) % turn) - Math.PI;
}

// Les champs de visée (zoom, yaw, pitch, viewTime) sont facultatifs : seuls les mini-jeux
// en vue subjective les envoient. Absents, ils valent false ou null (« inchangé »).
export function parseInput(payload) {
  if (!isPlainObject(payload)) return null;
  const { x, z, jump, action, zoom = false, yaw, pitch, viewTime } = payload;
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  if (typeof jump !== 'boolean' || typeof action !== 'boolean') return null;
  if (typeof zoom !== 'boolean') return null;
  if (![yaw, pitch, viewTime].every(isOptionalNumber)) return null;
  const clamp = (value, limit = 1) => Math.max(-limit, Math.min(limit, value));
  return {
    x: clamp(x),
    z: clamp(z),
    jump,
    action,
    zoom,
    yaw: yaw === undefined ? null : wrapAngle(yaw),
    pitch: pitch === undefined ? null : clamp(pitch, MAX_PITCH),
    viewTime: viewTime ?? null,
  };
}
