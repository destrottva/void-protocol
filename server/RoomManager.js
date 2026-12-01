// Salons privés : création, arrivée, départ, reconnexion, rôle d'Admin, modération et
// réglages.

import { randomInt, randomUUID } from 'node:crypto';

import {
  BOT_NAMES,
  BOT_PREFIX,
  DEFAULT_GAME_MODE,
  DEFAULT_ROOM_CAPACITY,
  DEFAULT_ROUNDS_PER_GAME,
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

const NOT_IN_ROOM = 'Vous n’êtes dans aucun salon.';
const PLAYER_GONE = 'Ce joueur n’est plus dans le salon.';

export class RoomManager {
  #io;
  #rooms = new Map();
  // Connexions ayant fourni la clé du mode développeur. Hors de socket.data, qui est
  // réinitialisé à chaque départ de salon.
  #developers = new WeakSet();

  constructor(io) {
    this.#io = io;
  }

  get roomCount() {
    return this.#rooms.size;
  }

  setDeveloper(socket) {
    this.#developers.add(socket);
  }

  // Le créateur d'un salon en devient l'Admin.
  create(socket, profile) {
    if (socket.data.roomCode) return failure('Vous êtes déjà dans un salon.');
    const code = this.#generateCode();
    const room = {
      code,
      adminId: null,
      maxPlayers: DEFAULT_ROOM_CAPACITY,
      mode: DEFAULT_GAME_MODE,
      gameCount: DEFAULT_TOURNAMENT_LENGTH,
      roundsPerGame: DEFAULT_ROUNDS_PER_GAME,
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
    if (!player || player.bot || player.token !== token) {
      return failure('Votre place dans ce salon a expiré.');
    }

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
    this.#ensureAdmin(room);
    room.tournament?.refreshReady();
    const reply = success(this.#snapshot(room, player));
    this.#broadcastRoom(room);
    return reply;
  }

  leave(socket) {
    const context = this.#context(socket);
    if (!context) return failure(NOT_IN_ROOM);
    const { room, player } = context;
    this.#detach(player);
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
    this.#ensureAdmin(room);
    room.tournament.handleDisconnect(player.id);
    room.tournament.refreshReady();
    this.#broadcastRoom(room);
  }

  // Message du chat rapide, diffusé à tout le salon. Rien n'est conservé.
  chat(socket, message) {
    const context = this.#context(socket);
    if (!context) return failure(NOT_IN_ROOM);
    const { room, player } = context;
    if (room.tournament) return failure('Le chat n’est ouvert que dans le lobby.');
    this.#io.to(channel(room.code)).emit('room:chat', {
      playerId: player.id,
      name: player.name,
      color: player.color,
      ...message,
    });
    return success();
  }

  updateSettings(socket, settings) {
    const context = this.#adminContext(socket);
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

  // Exclut un joueur ou un bot, dans le lobby comme en pleine partie.
  kick(socket, playerId) {
    const context = this.#adminContext(socket);
    if (context.error) return failure(context.error);
    const { room, player } = context;
    const target = room.players.get(playerId);
    if (!target) return failure(PLAYER_GONE);
    if (target.id === player.id) return failure('Vous ne pouvez pas vous exclure.');

    const targetSocket = target.socket;
    if (targetSocket) {
      this.#detach(target);
      targetSocket.emit('room:kicked', {});
    }
    room.tournament?.handleDisconnect(target.id);
    this.#removePlayer(room, target.id);
    return success();
  }

  transferAdmin(socket, playerId) {
    const context = this.#adminContext(socket);
    if (context.error) return failure(context.error);
    const { room, player } = context;
    const target = room.players.get(playerId);
    if (!target) return failure(PLAYER_GONE);
    if (target.id === player.id) return failure('Vous êtes déjà l’Admin.');
    if (target.bot) return failure('Un bot ne peut pas être Admin.');
    if (!target.socket) return failure('Ce joueur est déconnecté.');
    room.adminId = target.id;
    this.#broadcastRoom(room);
    return success();
  }

  startTournament(socket) {
    const context = this.#adminContext(socket);
    if (context.error) return failure(context.error);
    const { room } = context;
    if (room.tournament) return failure('La partie est déjà lancée.');
    if (room.players.size < MIN_PLAYERS_TO_START) return failure('Pas assez de joueurs.');
    const playlist = buildPlaylist(room);
    if (playlist.length === 0) return failure('Sélectionnez au moins un mini-jeu.');

    room.tournament = new Tournament({
      playlist,
      pool: room.mode === 'custom' ? playlist : MINI_GAMES,
      roundsPerGame: room.roundsPerGame,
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

  // Met fin à la partie, à n'importe quel moment (podium compris) : tout le salon revient
  // au lobby, points remis à zéro. Les réglages sont conservés.
  returnToLobby(socket) {
    const context = this.#adminContext(socket);
    if (context.error) return failure(context.error);
    const { room } = context;
    if (!room.tournament) return failure('Vous êtes déjà dans le lobby.');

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

  forceEnd(socket) {
    const context = this.#adminContext(socket);
    if (context.error) return failure(context.error);
    if (!context.room.tournament?.forceEnd()) {
      return failure('Aucune manche n’est en cours.');
    }
    return success();
  }

  ready(socket) {
    const context = this.#context(socket);
    if (!context) return failure(NOT_IN_ROOM);
    if (!context.room.tournament?.markReady(context.player.id)) {
      return failure('La manche n’attend plus de confirmation.');
    }
    return success();
  }

  // Les bots sont gérés par l'Admin, dans le lobby.
  addBot(socket) {
    const context = this.#adminContext(socket);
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

  // Retire le bot ajouté en dernier. Un bot précis se retire avec kick().
  removeBot(socket) {
    const context = this.#adminContext(socket);
    if (context.error) return failure(context.error);
    const { room } = context;
    if (room.tournament) return failure('Les bots se gèrent dans le lobby.');
    const bot = lastBot(room);
    if (!bot) return failure('Il n’y a aucun bot à retirer.');
    room.players.delete(bot.id);
    this.#broadcastRoom(room);
    return success();
  }

  // Action de debug de la manche en cours, réservée au mode développeur.
  debug(socket, action) {
    if (!this.#developers.has(socket)) return failure('Réservé au mode développeur.');
    const context = this.#context(socket);
    if (!context) return failure(NOT_IN_ROOM);
    if (!context.room.tournament?.debug(action)) {
      return failure('Action indisponible pour cette manche.');
    }
    return success();
  }

  input(socket, input) {
    const context = this.#context(socket);
    context?.room.tournament?.handleInput(context.player.id, input);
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
    this.#ensureAdmin(room);
    const reply = success(this.#snapshot(room, player));
    this.#broadcastRoom(room);
    return reply;
  }

  #attach(socket, room, player) {
    player.socket = socket;
    socket.data = { roomCode: room.code, playerId: player.id };
    socket.join(channel(room.code));
  }

  // Sépare une connexion encore ouverte de son salon.
  #detach(player) {
    const { socket } = player;
    socket.leave(channel(socket.data.roomCode));
    socket.data = {};
    player.socket = null;
  }

  #removePlayer(room, playerId) {
    const player = room.players.get(playerId);
    if (!player) return;
    clearTimeout(player.expiry);
    room.players.delete(playerId);

    // Un salon sans humain est détruit, même s'il reste des bots.
    if ([...room.players.values()].every((remaining) => remaining.bot)) {
      room.tournament?.dispose();
      this.#rooms.delete(room.code);
      return;
    }
    this.#ensureAdmin(room);
    room.tournament?.removePlayer(playerId);
    this.#broadcastRoom(room);
  }

  // Quand l'Admin n'est plus connecté, le rôle revient au joueur humain connecté présent
  // depuis le plus longtemps.
  #ensureAdmin(room) {
    if (room.players.get(room.adminId)?.socket) return;
    const successor = [...room.players.values()].find((player) => player.socket);
    room.adminId = successor?.id ?? null;
  }

  #context(socket) {
    const { roomCode, playerId } = socket.data;
    const room = this.#rooms.get(roomCode);
    const player = room?.players.get(playerId);
    return player && player.socket === socket ? { room, player } : null;
  }

  // Contexte d'une action réservée à l'Admin. L'identité vient de socket.data, que seul le
  // serveur écrit : aucun identifiant envoyé par le client n'est cru.
  #adminContext(socket) {
    const context = this.#context(socket);
    if (!context) return { error: NOT_IN_ROOM };
    if (context.room.adminId !== context.player.id) {
      return { error: 'Seul l’Admin du salon peut faire cela.' };
    }
    return context;
  }

  #roomState(room) {
    return {
      code: room.code,
      adminId: room.adminId,
      inTournament: room.tournament !== null,
      maxPlayers: room.maxPlayers,
      mode: room.mode,
      gameCount: room.gameCount,
      roundsPerGame: room.roundsPerGame,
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
