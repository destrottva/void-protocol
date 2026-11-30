// Gestionnaire central des mini-jeux et déroulement d'un tournoi :
// règles -> compte à rebours -> manche -> scores -> ... -> podium.
//
// Contrat d'un module de mini-jeu :
//   { id, name, rules, durationMs, allowSimulateEnd, create(playerIds) }
// create() renvoie une manche exposant :
//   getSetup(), setInput(playerId, input, live), removePlayer(playerId),
//   step(dt) -> { events, eliminations: [{ playerId, by }] }, getState()
// et, en option : getGameState() (état propre au mini-jeu, ajouté à game:state sous la clé
// `game`), botInput(playerId, dt) (décision d'un bot) et debug(action) (actions admin).

import { BOT_THINK_TICKS, DEV_GAME_IDS, ROUNDS_PER_GAME, TICK_RATE, TIMINGS } from '../config.js';
import HolographicProtocols from './HolographicProtocols.js';
import { rankRound, rankStandings } from './scoring.js';
import testArena from './TestArena.js';

// Rotation officielle : l'ordre de cette liste est l'ordre de rotation ; elle est parcourue
// en boucle.
export const MINI_GAMES = Object.freeze([HolographicProtocols]);

// Mini-jeux réservés aux administrateurs : jamais dans la rotation, choisis dans le lobby.
const DEV_MINI_GAMES = Object.freeze([testArena]);

// Liste de mini-jeux d'un salon : la rotation officielle, ou le mini-jeu de debug choisi.
export function gamesForRoom(debugGame) {
  const forced = DEV_MINI_GAMES.find((game) => game.id === debugGame);
  return forced ? Object.freeze([forced]) : MINI_GAMES;
}

for (const id of DEV_GAME_IDS) {
  if (!DEV_MINI_GAMES.some((game) => game.id === id)) {
    throw new Error(`Mini-jeu de debug non enregistré : ${id}`);
  }
}

const MAX_STEPS_PER_FRAME = 5;

export class Tournament {
  #gameCount;
  #games;
  #getPlayers;
  #broadcast;
  #onScoresChanged;
  #totals = new Map();
  #phase = 'rules';
  #roundIndex = 0;
  #phaseDurationMs = 0;
  #phaseEndsAt = 0;
  #timer = null;
  #loop = null;
  #round = null;
  #participants = new Map();
  #ready = new Set();
  #tick = 0;
  #results = [];
  #standings = [];

  // getPlayers() renvoie [{ id, name, color, connected, bot }] dans l'ordre d'arrivée.
  // broadcast(event, payload) diffuse à tout le salon.
  constructor({ gameCount, getPlayers, broadcast, onScoresChanged, games = MINI_GAMES }) {
    this.#gameCount = gameCount;
    this.#games = games;
    this.#getPlayers = getPlayers;
    this.#broadcast = broadcast;
    this.#onScoresChanged = onScoresChanged;
  }

  get phase() {
    return this.#phase;
  }

  get #game() {
    const gameIndex = Math.floor(this.#roundIndex / ROUNDS_PER_GAME);
    return this.#games[gameIndex % this.#games.length];
  }

  start() {
    this.#startRules();
  }

  dispose() {
    this.#clearTimers();
    this.#round = null;
  }

  getTotals(playerId) {
    return this.#totals.get(playerId) ?? { score: 0, eliminations: 0 };
  }

  // Message tournament:phase complet, aussi utilisé pour resynchroniser un joueur.
  getPhasePayload() {
    const game = this.#game;
    const payload = {
      phase: this.#phase,
      durationMs: this.#phaseDurationMs,
      remainingMs: Math.max(0, this.#phaseEndsAt - Date.now()),
      round: {
        gameNumber: Math.floor(this.#roundIndex / ROUNDS_PER_GAME) + 1,
        gameCount: this.#gameCount,
        roundNumber: (this.#roundIndex % ROUNDS_PER_GAME) + 1,
        roundsPerGame: ROUNDS_PER_GAME,
      },
      game: { id: game.id, name: game.name, rules: game.rules },
    };

    if (this.#phase === 'rules') {
      payload.ready = this.#readyStatus();
    }
    if (this.#phase === 'countdown' || this.#phase === 'playing') {
      payload.setup = this.#round.getSetup();
      payload.state = this.#buildState();
      payload.canSimulateEnd = game.allowSimulateEnd;
    }
    if (this.#phase === 'scores') {
      payload.results = this.#results;
      payload.standings = this.#standings;
    }
    if (this.#phase === 'podium') {
      payload.standings = this.#standings;
    }
    return payload;
  }

  handleInput(playerId, input) {
    if (this.#phase !== 'countdown' && this.#phase !== 'playing') return;
    if (!this.#participants.has(playerId)) return;
    this.#round.setInput(playerId, input, this.#phase === 'playing');
  }

  // Un joueur qui se déconnecte est éliminé de la manche en cours.
  handleDisconnect(playerId) {
    if (this.#phase !== 'countdown' && this.#phase !== 'playing') return;
    this.#round.removePlayer(playerId);
    // Entre deux pas de simulation : après le dernier pas, avant le suivant.
    this.#eliminate(playerId, null, this.#tick + 0.5);
    this.#broadcast('game:state', this.#buildState());
  }

  // Retrait définitif (départ volontaire ou délai de reconnexion expiré).
  removePlayer(playerId) {
    this.#totals.delete(playerId);
    this.#ready.delete(playerId);
    this.refreshReady();
  }

  // Un joueur se déclare prêt sur l'écran des règles. Renvoie false hors de cet écran.
  markReady(playerId) {
    if (this.#phase !== 'rules') return false;
    this.#ready.add(playerId);
    this.refreshReady();
    return true;
  }

  // À appeler à chaque changement des joueurs connectés. Quand ils sont tous prêts,
  // l'attente restante est raccourcie ; elle n'est jamais rallongée ensuite.
  refreshReady() {
    if (this.#phase !== 'rules') return;
    const { readyIds, playerCount } = this.#readyStatus();
    const everyoneReady = playerCount > 0 && readyIds.length === playerCount;
    if (everyoneReady && this.#phaseEndsAt - Date.now() > TIMINGS.rulesReadyMs) {
      this.#phaseEndsAt = Date.now() + TIMINGS.rulesReadyMs;
      this.#scheduleCountdown(TIMINGS.rulesReadyMs);
    }
    this.#broadcast('tournament:readyState', {
      readyIds,
      playerCount,
      remainingMs: Math.max(0, this.#phaseEndsAt - Date.now()),
    });
  }

  simulateEnd() {
    if (this.#phase !== 'playing' || !this.#game.allowSimulateEnd) return false;
    this.#endRound();
    return true;
  }

  // Action de debug d'un administrateur sur la manche en cours. Renvoie false si refusée.
  debug(action) {
    if (this.#phase !== 'playing' || typeof this.#round?.debug !== 'function') return false;
    if (!this.#round.debug(action)) return false;
    this.#broadcast('game:state', this.#buildState());
    return true;
  }

  #setPhase(phase, durationMs) {
    this.#phase = phase;
    this.#phaseDurationMs = durationMs;
    this.#phaseEndsAt = Date.now() + durationMs;
  }

  #announcePhase() {
    this.#broadcast('tournament:phase', this.getPhasePayload());
  }

  #clearTimers() {
    clearTimeout(this.#timer);
    clearInterval(this.#loop);
    this.#timer = null;
    this.#loop = null;
  }

  #startRules() {
    this.#clearTimers();
    this.#round = null;
    this.#participants.clear();
    this.#ready.clear();
    this.#setPhase('rules', TIMINGS.rulesMs);
    this.#announcePhase();
    this.#scheduleCountdown(TIMINGS.rulesMs);
  }

  #scheduleCountdown(delayMs) {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.#startCountdown(), delayMs);
  }

  // Seuls les joueurs humains connectés comptent : les bots sont toujours prêts.
  #readyStatus() {
    const connected = this.#getPlayers().filter((player) => player.connected && !player.bot);
    return {
      readyIds: connected.filter((player) => this.#ready.has(player.id)).map((player) => player.id),
      playerCount: connected.length,
    };
  }

  // Les participants de la manche sont les joueurs connectés à cet instant.
  #startCountdown() {
    const players = this.#getPlayers().filter((player) => player.connected);
    this.#participants = new Map(
      players.map((player) => [
        player.id,
        {
          id: player.id,
          name: player.name,
          color: player.color,
          bot: Boolean(player.bot),
          eliminatedTick: null,
          kills: 0,
        },
      ]),
    );
    this.#round = this.#game.create(players.map((player) => player.id));
    this.#tick = 0;
    this.#setPhase('countdown', TIMINGS.countdownFrom * TIMINGS.countdownStepMs);
    this.#announcePhase();
    this.#countDown(TIMINGS.countdownFrom);
  }

  #countDown(value) {
    if (value === 0) {
      this.#startPlaying();
      return;
    }
    this.#broadcast('tournament:countdown', { value });
    this.#timer = setTimeout(() => this.#countDown(value - 1), TIMINGS.countdownStepMs);
  }

  #startPlaying() {
    this.#setPhase('playing', this.#game.durationMs);
    this.#announcePhase();
    this.#broadcast('tournament:countdown', { value: 0 });

    const stepMs = 1000 / TICK_RATE;
    let previous = performance.now();
    let pending = 0;
    // Pas de simulation fixe : la durée de la manche ne dépend pas de la précision
    // de setInterval.
    this.#loop = setInterval(() => {
      const now = performance.now();
      pending = Math.min(pending + now - previous, stepMs * MAX_STEPS_PER_FRAME);
      previous = now;

      let advanced = false;
      while (pending >= stepMs && this.#phase === 'playing') {
        pending -= stepMs;
        advanced = true;
        this.#simulateStep(1 / TICK_RATE);
      }
      if (advanced && this.#phase === 'playing') {
        this.#broadcast('game:state', this.#buildState());
      }
    }, stepMs / 2);
  }

  // Les bots décident quelques fois par seconde, avec les mêmes intentions qu'un joueur.
  #thinkBots() {
    if (typeof this.#round.botInput !== 'function') return;
    const dt = BOT_THINK_TICKS / TICK_RATE;
    for (const participant of this.#participants.values()) {
      if (!participant.bot || participant.eliminatedTick !== null) continue;
      const input = this.#round.botInput(participant.id, dt);
      if (input) this.#round.setInput(participant.id, input, true);
    }
  }

  #simulateStep(dt) {
    this.#tick += 1;
    if (this.#tick % BOT_THINK_TICKS === 0) this.#thinkBots();
    const { events, eliminations } = this.#round.step(dt);
    for (const event of events) this.#broadcast('game:event', event);
    for (const { playerId, by } of eliminations) this.#eliminate(playerId, by, this.#tick);

    const timeIsUp = this.#tick >= (this.#game.durationMs / 1000) * TICK_RATE;
    if (timeIsUp || this.#isRoundDecided()) {
      this.#broadcast('game:state', this.#buildState());
      this.#endRound();
    }
  }

  #eliminate(playerId, by, tick) {
    const victim = this.#participants.get(playerId);
    if (!victim || victim.eliminatedTick !== null) return;
    victim.eliminatedTick = tick;
    const attacker = by && by !== playerId ? this.#participants.get(by) : undefined;
    if (attacker) attacker.kills += 1;
    this.#broadcast('game:event', {
      type: 'eliminated',
      playerId,
      by: attacker ? attacker.id : null,
    });
  }

  // À plusieurs, la manche s'arrête quand il reste au plus un survivant ; seul, quand
  // le joueur est éliminé.
  #isRoundDecided() {
    let alive = 0;
    for (const participant of this.#participants.values()) {
      if (participant.eliminatedTick === null) alive += 1;
    }
    return this.#participants.size > 1 ? alive <= 1 : alive === 0;
  }

  #buildState() {
    const durationMs = this.#game.durationMs;
    const elapsedMs = (this.#tick / TICK_RATE) * 1000;
    const state = {
      tick: this.#tick,
      timeMs: Math.round(elapsedMs),
      timeLeftMs: Math.max(0, Math.round(durationMs - elapsedMs)),
      players: this.#round.getState(),
    };
    if (typeof this.#round.getGameState === 'function') state.game = this.#round.getGameState();
    return state;
  }

  #endRound() {
    this.#clearTimers();
    const ranked = rankRound([...this.#participants.values()]);
    const players = this.#getPlayers();
    const present = new Set(players.map((player) => player.id));

    for (const entry of ranked) {
      if (!present.has(entry.id)) continue;
      const totals = this.getTotals(entry.id);
      this.#totals.set(entry.id, {
        score: totals.score + entry.points,
        eliminations: totals.eliminations + entry.kills,
      });
    }

    const absent = players
      .filter((player) => !this.#participants.has(player.id))
      .map((player) => ({
        id: player.id,
        name: player.name,
        color: player.color,
        rank: null,
        points: 0,
        eliminations: 0,
        survived: false,
      }));

    this.#results = [
      ...ranked.map((entry) => ({
        id: entry.id,
        name: entry.name,
        color: entry.color,
        rank: entry.rank,
        points: entry.points,
        eliminations: entry.kills,
        survived: entry.eliminatedTick === null,
      })),
      ...absent,
    ];
    this.#standings = rankStandings(
      players.map((player) => ({
        id: player.id,
        name: player.name,
        color: player.color,
        ...this.getTotals(player.id),
      })),
    );

    this.#round = null;
    this.#setPhase('scores', TIMINGS.scoresMs);
    this.#onScoresChanged();
    this.#announcePhase();
    this.#timer = setTimeout(() => this.#advance(), TIMINGS.scoresMs);
  }

  #advance() {
    if (this.#roundIndex + 1 < this.#gameCount * ROUNDS_PER_GAME) {
      this.#roundIndex += 1;
      this.#startRules();
      return;
    }
    this.#clearTimers();
    const present = new Set(this.#getPlayers().map((player) => player.id));
    this.#standings = rankStandings(this.#standings.filter((entry) => present.has(entry.id)));
    this.#setPhase('podium', 0);
    this.#announcePhase();
  }
}
