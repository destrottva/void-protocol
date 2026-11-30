// Validation de tous les messages reçus des clients. Chaque fonction renvoie la valeur
// nettoyée, ou null si le message est invalide.

import {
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
  return Object.keys(settings).length > 0 ? settings : null;
}

export function parseInput(payload) {
  if (!isPlainObject(payload)) return null;
  const { x, z, jump, action } = payload;
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  if (typeof jump !== 'boolean' || typeof action !== 'boolean') return null;
  const clamp = (value) => Math.max(-1, Math.min(1, value));
  return { x: clamp(x), z: clamp(z), jump, action };
}
