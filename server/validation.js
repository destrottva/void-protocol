// Validation de tous les messages reçus des clients. Chaque fonction renvoie la valeur
// nettoyée, ou null si le message est invalide.

import {
  ADMIN_KEY_MAX_LENGTH,
  DEBUG_ACTIONS,
  GAME_MODES,
  MAX_ROOM_CAPACITY,
  MIN_ROOM_CAPACITY,
  NAME_MAX_LENGTH,
  PLAYER_COLORS,
  ROOM_CODE_LENGTH,
  TOURNAMENT_LENGTHS,
} from './config.js';
import { MINI_GAMES } from './minigames/GameManager.js';

const ROOM_CODE_PATTERN = new RegExp(`^[A-Z]{${ROOM_CODE_LENGTH}}$`);
const IDENTIFIER_PATTERN = /^[0-9a-f-]{36}$/;
// Tangage maximal du regard, en radians.
const MAX_PITCH = 1.5;
const GAME_IDS = new Set(MINI_GAMES.map((game) => game.id));
// Préfixe réservé aux bots, quelles que soient la casse, les espaces et la répétition.
const BOT_PREFIX_PATTERN = /^(?:\s*\[\s*bot\s*\])+/i;

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isIntegerBetween(value, min, max) {
  return Number.isInteger(value) && value >= min && value <= max;
}

export function sanitizeName(value) {
  if (typeof value !== 'string') return null;
  const cleaned = value
    // NFKC ramène aussi les crochets et lettres pleine largeur à leur forme simple.
    .normalize('NFKC')
    .replace(/[\p{C}]/gu, '')
    .replace(/\s+/g, ' ')
    .replace(BOT_PREFIX_PATTERN, '')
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

// Liste de mini-jeux connus, sans doublon. Elle peut être vide : le lancement est alors
// refusé.
function isGameSelection(value) {
  return (
    Array.isArray(value) &&
    value.length <= GAME_IDS.size &&
    new Set(value).size === value.length &&
    value.every((id) => GAME_IDS.has(id))
  );
}

export function parseSettings(payload) {
  if (!isPlainObject(payload)) return null;
  const settings = {};
  if (payload.maxPlayers !== undefined) {
    if (!isIntegerBetween(payload.maxPlayers, MIN_ROOM_CAPACITY, MAX_ROOM_CAPACITY)) return null;
    settings.maxPlayers = payload.maxPlayers;
  }
  if (payload.mode !== undefined) {
    if (!GAME_MODES.includes(payload.mode)) return null;
    settings.mode = payload.mode;
  }
  if (payload.gameCount !== undefined) {
    if (!TOURNAMENT_LENGTHS.includes(payload.gameCount)) return null;
    settings.gameCount = payload.gameCount;
  }
  if (payload.selectedGames !== undefined) {
    if (!isGameSelection(payload.selectedGames)) return null;
    settings.selectedGames = [...payload.selectedGames];
  }
  return Object.keys(settings).length > 0 ? settings : null;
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
