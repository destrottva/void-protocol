// Salons privés : création, arrivée, départ, reconnexion, rôle d'hôte et réglages.

import { randomInt, randomUUID } from 'node:crypto';

import {
  BOT_NAMES,
  BOT_PREFIX,
  DEFAULT_GAME_MODE,
  DEFAULT_ROOM_CAPACITY,
  DEFAULT_TOURNAMENT_LENGTH,
  MIN_PLAYERS_TO_START,
  PLAYER_COLORS,
  RECONNECT_WINDOW_MS,
  ROOM_CODE_LENGTH,
} from './config.js';
import { buildPlaylist, MINI_GAMES, Tournament } from './minigames/GameManager.js';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

const success = (data = {}) => ({ ok: true, ...data });
const failure = (error) => ({ ok: false, error });

export class RoomManager {
  #io;
  #rooms = new Map();
  // Connexions ayant fourni la clé admin. Hors de socket.data, qui est réinitialisé à
  // chaque départ de salon.
  #admins = new WeakSet();

  constructor(io) {
    this.#io = io;
  }

  get roomCount() {
    return this.#rooms.size;
  }

  setAdmin(socket) {
    this.#admins.add(socket);
  }

  create(socket, profile) {
    if (socket.data.roomCode) return failure('Vous êtes déjà dans un salon.');
    const code = this.#generateCode();
    const room = {
      code,
      hostId: null,
      maxPlayers: DEFAULT_ROOM_CAPACITY,
      mode: DEFAULT_GAME_MODE,
      gameCount: DEFAULT_TOURNAMENT_LENGTH,
      // Tous les mini-jeux sont cochés au départ.
      selectedGames: MINI_GAMES.map((game) => game.id),
      players: new Map(),
      tournament: null,
    };
    this.#rooms.set(code, room);
    return this.#addPlayer(socket, room, profile);
  }

  join(socket, code, profile) {
    if (socket.data.roomCode) return failure('Vous êtes déjà dans un salon.');
    const room = this.#rooms.get(code);
    if (!room) return failure(`Aucun salon avec le code ${code}.`);
    if (room.tournament) return failure('Une partie est en cours dans ce salon.');
    if (room.players.size >= room.maxPlayers) {
      // Un joueur est prioritaire sur les bots : il prend la place du dernier ajouté.
      const bot = lastBot(room);
      if (!bot) return failure('Ce salon est complet.');
      room.players.delete(bot.id);
    }
    return this.#addPlayer(socket, room, profile);
  }

  rejoin(socket, { code, playerId, token }) {
    if (socket.data.roomCode) return failure('Vous êtes déjà dans un salon.');
    const room = this.#rooms.get(code);
    const player = room?.players.get(playerId);
    if (!player || player.token !== token) return failure('Votre place dans ce salon a expiré.');

    // L'ancienne connexion peut ne pas être encore détectée comme perdue.
    const previous = player.socket;
    if (previous) {
      previous.data = {};
      previous.leave(channel(code));
      previous.emit('session:replaced', {});
      previous.disconnect(true);
      room.tournament?.handleDisconnect(playerId);
    }

    clearTimeout(player.expiry);
    player.expiry = null;
    this.#attach(socket, room, player);
    this.#ensureHost(room);
    room.tournament?.refreshReady();
    const reply = success(this.#snapshot(room, player));
    this.#broadcastRoom(room);
    return reply;
  }

  leave(socket) {
    const context = this.#context(socket);
    if (!context) return failure('Vous n’êtes dans aucun salon.');
    const { room, player } = context;
    socket.leave(channel(room.code));
    socket.data = {};
    player.socket = null;
    room.tournament?.handleDisconnect(player.id);
    this.#removePlayer(room, player.id);
    return success();
  }

  disconnect(socket) {
    const context = this.#context(socket);
    if (!context) return;
    const { room, player } = context;
    player.socket = null;
    socket.data = {};

    if (!room.tournament) {
      this.#removePlayer(room, player.id);
      return;
    }

    // Pendant un tournoi, la place et les points sont réservés un moment.
    player.expiry = setTimeout(() => this.#removePlayer(room, player.id), RECONNECT_WINDOW_MS);
    this.#ensureHost(room);
    room.tournament.handleDisconnect(player.id);
    room.tournament.refreshReady();
    this.#broadcastRoom(room);
  }

  updateSettings(socket, settings) {
    const context = this.#hostContext(socket);
    if (context.error) return failure(context.error);
    const { room } = context;
    if (room.tournament) return failure('Les réglages se changent dans le lobby.');
    if (settings.maxPlayers !== undefined && settings.maxPlayers < room.players.size) {
      return failure(`${room.players.size} joueurs sont déjà présents.`);
    }
    Object.assign(room, settings);
    this.#broadcastRoom(room);
    return success();
  }

  startTournament(socket) {
    const context = this.#hostContext(socket);
    if (context.error) return failure(context.error);
    const { room } = context;
    if (room.tournament) return failure('La partie est déjà lancée.');
    if (room.players.size < MIN_PLAYERS_TO_START) return failure('Pas assez de joueurs.');
    const playlist = buildPlaylist(room);
    if (playlist.length === 0) return failure('Sélectionnez au moins un mini-jeu.');

    room.tournament = new Tournament({
      playlist,
      getPlayers: () =>
        [...room.players.values()].map((player) => ({
          id: player.id,
          name: player.name,
          color: player.color,
          connected: player.bot || player.socket !== null,
          bot: player.bot,
        })),
      broadcast: (event, payload) => this.#io.to(channel(room.code)).emit(event, payload),
      onScoresChanged: () => this.#broadcastRoom(room),
    });
    this.#broadcastRoom(room);
    room.tournament.start();
    return success();
  }

  replay(socket) {
    const context = this.#hostContext(socket);
    if (context.error) return failure(context.error);
    const { room } = context;
    if (room.tournament?.phase !== 'podium') return failure('Le tournoi n’est pas terminé.');

    room.tournament.dispose();
    room.tournament = null;
    // Dans le lobby, aucune place n'est réservée.
    for (const player of [...room.players.values()]) {
      if (player.socket || player.bot) continue;
      clearTimeout(player.expiry);
      room.players.delete(player.id);
    }
    this.#io.to(channel(room.code)).emit('tournament:phase', { phase: 'lobby' });
    this.#broadcastRoom(room);
    return success();
  }

  ready(socket) {
    const context = this.#context(socket);
    if (!context) return failure('Vous n’êtes dans aucun salon.');
    if (!context.room.tournament?.markReady(context.player.id)) {
      return failure('La manche n’attend plus de confirmation.');
    }
    return success();
  }

  // Les bots sont gérés par l'hôte, dans le lobby.
  addBot(socket) {
    const context = this.#hostContext(socket);
    if (context.error) return failure(context.error);
    const { room } = context;
    if (room.tournament) return failure('Les bots se gèrent dans le lobby.');
    if (room.players.size >= room.maxPlayers) return failure('Ce salon est complet.');

    // Il y a toujours un pseudo libre : un salon compte au plus 7 bots.
    const usedNames = new Set([...room.players.values()].map((player) => player.name));
    const name = BOT_NAMES.map((candidate) => `${BOT_PREFIX} ${candidate}`).find(
      (candidate) => !usedNames.has(candidate),
    );
    const taken = new Set([...room.players.values()].map((player) => player.color));
    const bot = {
      id: randomUUID(),
      token: randomUUID(),
      name,
      color: PLAYER_COLORS.find((candidate) => !taken.has(candidate)) ?? PLAYER_COLORS[0],
      socket: null,
      expiry: null,
      bot: true,
    };
    room.players.set(bot.id, bot);
    this.#broadcastRoom(room);
    return success();
  }

  // Retire le bot ajouté en dernier.
  removeBot(socket) {
    const context = this.#hostContext(socket);
    if (context.error) return failure(context.error);
    const { room } = context;
    if (room.tournament) return failure('Les bots se gèrent dans le lobby.');
    const bot = lastBot(room);
    if (!bot) return failure('Il n’y a aucun bot à retirer.');
    room.players.delete(bot.id);
    this.#broadcastRoom(room);
    return success();
  }

  // Action de debug de la manche en cours, réservée aux administrateurs.
  debug(socket, action) {
    if (!this.#admins.has(socket)) return failure('Réservé aux administrateurs.');
    const context = this.#context(socket);
    if (!context) return failure('Vous n’êtes dans aucun salon.');
    if (!context.room.tournament?.debug(action)) {
      return failure('Action indisponible pour cette manche.');
    }
    return success();
  }

  input(socket, input) {
    const context = this.#context(socket);
    context?.room.tournament?.handleInput(context.player.id, input);
  }

  simulateEnd(socket) {
    const context = this.#hostContext(socket);
    if (context.error) return failure(context.error);
    if (!context.room.tournament?.simulateEnd()) {
      return failure('Aucune manche ne peut être terminée maintenant.');
    }
    return success();
  }

  #generateCode() {
    let code;
    do {
      code = Array.from(
        { length: ROOM_CODE_LENGTH },
        () => LETTERS[randomInt(LETTERS.length)],
      ).join('');
    } while (this.#rooms.has(code));
    return code;
  }

  #addPlayer(socket, room, { name, color }) {
    const taken = new Set([...room.players.values()].map((player) => player.color));
    const player = {
      id: randomUUID(),
      token: randomUUID(),
      name,
      color: taken.has(color) ? PLAYER_COLORS.find((candidate) => !taken.has(candidate)) : color,
      socket: null,
      expiry: null,
      bot: false,
    };
    room.players.set(player.id, player);
    this.#attach(socket, room, player);
    this.#ensureHost(room);
    const reply = success(this.#snapshot(room, player));
    this.#broadcastRoom(room);
    return reply;
  }

  #attach(socket, room, player) {
    player.socket = socket;
    socket.data = { roomCode: room.code, playerId: player.id };
    socket.join(channel(room.code));
  }

  #removePlayer(room, playerId) {
    const player = room.players.get(playerId);
    if (!player) return;
    clearTimeout(player.expiry);
    room.players.delete(playerId);
    room.tournament?.removePlayer(playerId);

    // Un salon sans humain est détruit, même s'il reste des bots.
    if ([...room.players.values()].every((remaining) => remaining.bot)) {
      room.tournament?.dispose();
      this.#rooms.delete(room.code);
      return;
    }
    this.#ensureHost(room);
    this.#broadcastRoom(room);
  }

  // Le rôle d'hôte revient au joueur connecté présent depuis le plus longtemps.
  #ensureHost(room) {
    if (room.players.get(room.hostId)?.socket) return;
    const successor = [...room.players.values()].find((player) => player.socket);
    room.hostId = successor?.id ?? null;
  }

  #context(socket) {
    const { roomCode, playerId } = socket.data;
    const room = this.#rooms.get(roomCode);
    const player = room?.players.get(playerId);
    return player ? { room, player } : null;
  }

  #hostContext(socket) {
    const context = this.#context(socket);
    if (!context) return { error: 'Vous n’êtes dans aucun salon.' };
    if (context.room.hostId !== context.player.id) {
      return { error: 'Seul l’hôte peut faire cela.' };
    }
    return context;
  }

  #roomState(room) {
    return {
      code: room.code,
      hostId: room.hostId,
      inTournament: room.tournament !== null,
      maxPlayers: room.maxPlayers,
      mode: room.mode,
      gameCount: room.gameCount,
      selectedGames: room.selectedGames,
      games: MINI_GAMES.map(({ id, name }) => ({ id, name })),
      players: [...room.players.values()].map((player) => ({
        id: player.id,
        name: player.name,
        color: player.color,
        connected: player.bot || player.socket !== null,
        bot: player.bot,
        ...(room.tournament?.getTotals(player.id) ?? { score: 0, eliminations: 0 }),
      })),
    };
  }

  #snapshot(room, player) {
    return {
      session: { code: room.code, playerId: player.id, token: player.token },
      room: this.#roomState(room),
      phase: room.tournament?.getPhasePayload() ?? { phase: 'lobby' },
    };
  }

  #broadcastRoom(room) {
    this.#io.to(channel(room.code)).emit('room:state', this.#roomState(room));
  }
}

// Les joueurs sont rangés dans leur ordre d'arrivée.
function lastBot(room) {
  return [...room.players.values()].findLast((player) => player.bot);
}

function channel(code) {
  return `room:${code}`;
}
