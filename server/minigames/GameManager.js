// Gestionnaire central des mini-jeux et déroulement d'un tournoi :
// règles -> compte à rebours -> manche -> scores -> ... -> podium.
//
// Contrat d'un module de mini-jeu :
//   { id, name, rules, durationMs, create(playerIds) }
// create() renvoie une manche exposant :
//   getSetup(), setInput(playerId, input, live), removePlayer(playerId),
//   step(dt, { live, timeMs }) -> { events, eliminations: [{ playerId, by, cause }] },
//   getState()
// cause précise comment un joueur est éliminé (killfeed) : 'fall', 'shot', 'headshot',
// 'orb', 'explosion', 'laser', 'radiation', 'plasma', 'sentinel' ou 'meteor'. Le gestionnaire ajoute 'disconnect' pour un départ en pleine manche.
//
// Compléments facultatifs du module :
//   prepMs : préparation à la place du simple compte à rebours. La simulation tourne déjà
//     (live: false) et le « 3, 2, 1 » n'occupe que les dernières secondes.
//   roundUnit : nom d'une manche à l'écran (« Manche » par défaut).
//   createSeries(playerIds, { cycles }), à la place de create() : le mini-jeu fixe
//     lui-même sa suite de manches (cycles : réglage « manches par mini-jeu » du salon),
//     précédée d'un seul écran des règles, et les points ne sont distribués qu'une fois,
//     à la fin. La série expose :
//       roundCount,
//       nextRound(connectedIds) -> { playerIds, round } ou null quand elle est terminée,
//       recordRound(round.getReport()),
//       getStats() -> [{ id, performance, kills, saved, bonus, gain }]
// Compléments facultatifs de la manche :
//   removePlayer() renvoie false : ce départ ne vaut pas élimination.
//   isOver() : la manche décide elle-même de sa fin avant le temps limite.
//   getReport() : bilan transmis à la série.
//   getGameState() : état propre au mini-jeu, ajouté à game:state sous la clé `game`.
//   getSurvivorScore(playerId) : départage les survivants d'une manche classique avant les
//     éliminations causées (le plus haut devant).
//   debug(action) : actions réservées au mode développeur.
//
// Pilote des bots, facultatif : un module par mini-jeu exportant
//   createPilot({ playerId, setup, shared }) -> { think(state, dt) -> entrée de game:input }
// Il y a un pilote par bot et par manche ; shared est un objet commun aux pilotes d'une même
// manche. À chaque pas, le pilote reçoit l'état diffusé aux joueurs (comme game:state).

import { TICK_RATE, TIMINGS } from '../config.js';
import balayageLaser from './BalayageLaser.js';
import { createPilot as createLaserPilot } from './BalayageLaserBot.js';
import ghostProtocol from './GhostProtocol.js';
import { createPilot as createGhostPilot } from './GhostProtocolBot.js';
import hangarEscape from './HangarEscape.js';
import { createPilot as createHangarPilot } from './HangarEscapeBot.js';
import HolographicProtocols from './HolographicProtocols.js';
import { createPilot as createHolographicPilot } from './HolographicProtocolsBot.js';
import meteorRain from './MeteorRain.js';
import { createPilot as createMeteorPilot } from './MeteorRainBot.js';
import noyauInstable from './NoyauInstable.js';
import { createPilot as createCorePilot } from './NoyauInstableBot.js';
import orbitalBombardment from './OrbitalBombardment.js';
import { createPilot as createOrbitalPilot } from './OrbitalBombardmentBot.js';
import sentinelEye from './SentinelEye.js';
import { createPilot as createSentinelPilot } from './SentinelEyeBot.js';
import { rankPerformances, rankRound, rankStandings } from './scoring.js';
import zeroGravity from './ZeroGravity.js';
import { createPilot as createGravityPilot } from './ZeroGravityBot.js';
import zoneQuarantaine from './ZoneQuarantaine.js';
import { createPilot as createQuarantinePilot } from './ZoneQuarantaineBot.js';

// Registre des mini-jeux : l'ordre de cette liste est celui du lobby et d'une sélection
// personnalisée.
export const MINI_GAMES = Object.freeze([
  HolographicProtocols,
  hangarEscape,
  orbitalBombardment,
  noyauInstable,
  balayageLaser,
  zoneQuarantaine,
  ghostProtocol,
  sentinelEye,
  zeroGravity,
  meteorRain,
]);

// Pilotes des bots. Sans pilote, les bots d'un mini-jeu restent immobiles.
const BOT_PILOTS = new Map([
  [HolographicProtocols.id, createHolographicPilot],
  [hangarEscape.id, createHangarPilot],
  [orbitalBombardment.id, createOrbitalPilot],
  [noyauInstable.id, createCorePilot],
  [balayageLaser.id, createLaserPilot],
  [zoneQuarantaine.id, createQuarantinePilot],
  [ghostProtocol.id, createGhostPilot],
  [sentinelEye.id, createSentinelPilot],
  [zeroGravity.id, createGravityPilot],
  [meteorRain.id, createMeteorPilot],
]);

const MAX_STEPS_PER_FRAME = 5;

const toTicks = (ms) => Math.round((ms / 1000) * TICK_RATE);

function shuffle(items, random) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

// Liste des mini-jeux d'une partie, fixée à son lancement.
//  - 'custom' : chaque mini-jeu sélectionné une fois, dans un ordre tiré au hasard.
//  - 'tournament' : gameCount mini-jeux tirés au hasard. Chacun sort une fois avant
//    qu'aucun ne revienne, et aucun n'est joué deux fois de suite s'il y en a plusieurs.
export function buildPlaylist(
  { mode, gameCount, selectedGames },
  games = MINI_GAMES,
  random = Math.random,
) {
  if (mode === 'custom') {
    return shuffle(
      games.filter((game) => selectedGames.includes(game.id)),
      random,
    );
  }
  const playlist = [];
  let bag = [];
  while (playlist.length < gameCount) {
    if (bag.length === 0) {
      bag = shuffle(games, random);
      if (bag.length > 1 && bag[0] === playlist.at(-1)) bag.push(bag.shift());
    }
    playlist.push(bag.shift());
  }
  return playlist;
}

// Série classique : le nombre de manches choisi dans le salon, des points à la fin de
// chacune.
function createClassicSeries(game, roundCount) {
  return {
    roundCount,
    nextRound: (connectedIds) => ({
      playerIds: connectedIds,
      round: game.create(connectedIds),
    }),
  };
}

export class Tournament {
  #playlist;
  // Mini-jeux parmi lesquels la roulette tire (tout le registre, ou la sélection sur-mesure).
  #pool;
  // Réglage du salon, fixé au lancement.
  #roundsPerGame;
  #getPlayers;
  #broadcast;
  #onScoresChanged;
  #totals = new Map();
  #phase = 'rules';
  #gameIndex = 0;
  #series = null;
  // Nombre de manches commencées dans le mini-jeu en cours.
  #roundNumber = 0;
  // Vrai sur un tableau des scores provisoire, entre deux manches d'une série.
  #interim = false;
  #phaseDurationMs = 0;
  #phaseEndsAt = 0;
  #timer = null;
  #loop = null;
  #round = null;
  #participants = new Map();
  // Pilotes des bots de la manche en cours, par identifiant de joueur.
  #pilots = new Map();
  #ready = new Set();
  #tick = 0;
  #results = [];
  #standings = [];

  // playlist : les mini-jeux à enchaîner (voir buildPlaylist).
  // roundsPerGame : manches jouées par mini-jeu avant de passer au suivant.
  // getPlayers() renvoie [{ id, name, color, connected, bot }] dans l'ordre d'arrivée.
  // broadcast(event, payload) diffuse à tout le salon.
  // pool : les mini-jeux que la roulette affiche (par défaut, la liste elle-même).
  constructor({ playlist, pool = playlist, roundsPerGame, getPlayers, broadcast, onScoresChanged }) {
    this.#playlist = playlist;
    this.#pool = pool;
    this.#roundsPerGame = roundsPerGame;
    this.#getPlayers = getPlayers;
    this.#broadcast = broadcast;
    this.#onScoresChanged = onScoresChanged;
  }

  get phase() {
    return this.#phase;
  }

  get #game() {
    return this.#playlist[this.#gameIndex];
  }

  // Vrai si le mini-jeu en cours gère sa propre série de manches.
  get #hasOwnSeries() {
    return typeof this.#game.createSeries === 'function';
  }

  start() {
    this.#startRoulette();
  }

  // Mini-jeux encore en lice sur la roulette : ceux du cycle en cours qui n'ont pas été joués.
  // Le mini-jeu tiré en fait partie ; un mini-jeu ne revient qu'une fois le cycle terminé.
  #rouletteCandidates() {
    const size = this.#pool.length;
    const cycleStart = Math.floor(this.#gameIndex / size) * size;
    const played = new Set(this.#playlist.slice(cycleStart, this.#gameIndex).map((g) => g.id));
    return this.#pool.filter((game) => !played.has(game.id));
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
      round: this.#roundInfo(),
      game: { id: game.id, name: game.name, rules: game.rules },
    };

    if (this.#phase === 'roulette') {
      payload.roulette = {
        candidates: this.#rouletteCandidates().map((entry) => ({ id: entry.id, name: entry.name })),
      };
    }
    if (this.#phase === 'rules') {
      payload.ready = this.#readyStatus();
    }
    if (this.#phase === 'countdown' || this.#phase === 'playing') {
      payload.setup = this.#round.getSetup();
      payload.state = this.#buildState();
    }
    if (this.#phase === 'scores') {
      payload.results = this.#results;
      payload.standings = this.#standings;
      if (this.#hasOwnSeries) payload.interim = this.#interim;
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

  // Un joueur qui se déconnecte, part ou est exclu est éliminé de la manche en cours, sauf
  // si la manche juge que son départ ne compte pas comme tel.
  handleDisconnect(playerId) {
    if (this.#phase !== 'countdown' && this.#phase !== 'playing') return;
    if (!this.#participants.has(playerId)) return;
    this.#pilots.delete(playerId);
    if (this.#round.removePlayer(playerId) !== false) {
      // Entre deux pas de simulation : après le dernier pas, avant le suivant.
      this.#eliminate({ playerId, by: null, cause: 'disconnect' }, this.#tick + 0.5);
    }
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
    // Sans aucun humain connecté, les bots seuls ne raccourcissent pas l'attente.
    const anyHuman = this.#getPlayers().some((player) => player.connected && !player.bot);
    const everyoneReady = anyHuman && readyIds.length === playerCount;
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

  // Fin de manche forcée par l'Admin, pendant son compte à rebours ou son déroulement.
  // Renvoie false si aucune manche n'est en cours.
  forceEnd() {
    if (this.#phase !== 'countdown' && this.#phase !== 'playing') return false;
    this.#broadcast('game:state', this.#buildState());
    this.#endRound();
    return true;
  }

  // Action de debug (mode développeur) sur la manche en cours. Renvoie false si refusée.
  debug(action) {
    if (this.#phase !== 'playing' || typeof this.#round?.debug !== 'function') return false;
    if (!this.#round.debug(action)) return false;
    this.#broadcast('game:state', this.#buildState());
    return true;
  }

  // Avancement affiché par le client : mini-jeu, manche et dernière étape du tournoi.
  #roundInfo() {
    const ownSeries = this.#hasOwnSeries;
    const gameNumber = this.#gameIndex + 1;
    // Sur l'écran des règles, la manche annoncée est celle qui va commencer.
    const upcoming = this.#phase === 'rules' || this.#phase === 'roulette';
    const roundNumber = upcoming ? this.#roundNumber + 1 : this.#roundNumber;
    // Une série propre n'est connue qu'à la fin des règles.
    const roundsPerGame = ownSeries ? (this.#series?.roundCount ?? null) : this.#roundsPerGame;
    const closesGame = ownSeries
      ? this.#phase === 'scores' && !this.#interim
      : roundNumber === this.#roundsPerGame;
    return {
      gameNumber,
      gameCount: this.#playlist.length,
      roundNumber,
      roundsPerGame,
      unit: this.#game.roundUnit ?? 'Manche',
      isLast: closesGame && gameNumber === this.#playlist.length,
    };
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

  // Roulette avant le premier écran des règles d'un mini-jeu. Elle est inutile avec un seul
  // mini-jeu dans la partie.
  #startRoulette() {
    if (this.#playlist.length < 2) {
      this.#startRules();
      return;
    }
    this.#clearTimers();
    this.#round = null;
    this.#participants.clear();
    this.#ready.clear();
    this.#interim = false;
    this.#setPhase('roulette', TIMINGS.rouletteMs);
    this.#announcePhase();
    this.#timer = setTimeout(() => this.#startRules(), TIMINGS.rouletteMs);
  }

  #startRules() {
    this.#clearTimers();
    this.#round = null;
    this.#participants.clear();
    this.#ready.clear();
    this.#interim = false;
    this.#setPhase('rules', TIMINGS.rulesMs);
    this.#announcePhase();
    this.#scheduleCountdown(TIMINGS.rulesMs);
  }

  #scheduleCountdown(delayMs) {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.#startCountdown(), delayMs);
  }

  // Les joueurs connectés comptent tous, et les bots sont prêts d'office.
  #readyStatus() {
    const connected = this.#getPlayers().filter((player) => player.connected);
    return {
      readyIds: connected
        .filter((player) => player.bot || this.#ready.has(player.id))
        .map((player) => player.id),
      playerCount: connected.length,
    };
  }

  // Les participants de la manche sont les joueurs connectés à cet instant.
  #startCountdown() {
    const game = this.#game;
    const players = this.#getPlayers().filter((player) => player.connected);
    const connectedIds = players.map((player) => player.id);
    this.#series ??=
      game.createSeries?.(connectedIds, { cycles: this.#roundsPerGame }) ??
      createClassicSeries(game, this.#roundsPerGame);

    const next = this.#series.nextRound(connectedIds);
    if (!next) {
      this.#showPerformances(false);
      return;
    }
    this.#roundNumber += 1;
    this.#round = next.round;
    this.#participants = new Map(
      players
        .filter((player) => next.playerIds.includes(player.id))
        .map((player) => [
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
    this.#tick = 0;
    this.#createPilots();

    if (game.prepMs) {
      this.#setPhase('countdown', game.prepMs);
      this.#announcePhase();
      this.#announcePreparation(toTicks(game.prepMs));
      this.#startLoop();
      return;
    }
    this.#setPhase('countdown', TIMINGS.countdownFrom * TIMINGS.countdownStepMs);
    this.#announcePhase();
    this.#countDown(TIMINGS.countdownFrom);
  }

  #countDown(value) {
    if (value === 0) {
      this.#startPlaying();
      this.#startLoop();
      return;
    }
    this.#broadcast('tournament:countdown', { value });
    this.#timer = setTimeout(() => this.#countDown(value - 1), TIMINGS.countdownStepMs);
  }

  // Pendant une préparation, le compte à rebours suit les pas de simulation.
  #announcePreparation(remainingTicks) {
    const value = remainingTicks / toTicks(TIMINGS.countdownStepMs);
    if (Number.isInteger(value) && value >= 1 && value <= TIMINGS.countdownFrom) {
      this.#broadcast('tournament:countdown', { value });
    }
  }

  #startPlaying() {
    this.#setPhase('playing', this.#game.durationMs);
    this.#announcePhase();
    this.#broadcast('tournament:countdown', { value: 0 });
  }

  // Pas de simulation fixe : la durée de la manche ne dépend pas de la précision de
  // setInterval.
  #startLoop() {
    const stepMs = 1000 / TICK_RATE;
    let previous = performance.now();
    let pending = 0;
    this.#loop = setInterval(() => {
      const now = performance.now();
      pending = Math.min(pending + now - previous, stepMs * MAX_STEPS_PER_FRAME);
      previous = now;

      let advanced = false;
      while (pending >= stepMs && this.#round) {
        pending -= stepMs;
        advanced = true;
        this.#simulateStep(1 / TICK_RATE);
      }
      if (advanced && this.#round) {
        this.#broadcast('game:state', this.#buildState());
      }
    }, stepMs / 2);
  }

  #createPilots() {
    this.#pilots.clear();
    const createPilot = BOT_PILOTS.get(this.#game.id);
    if (!createPilot) return;
    const setup = this.#round.getSetup();
    const shared = {};
    for (const { id, bot } of this.#participants.values()) {
      if (bot) this.#pilots.set(id, createPilot({ playerId: id, setup, shared }));
    }
  }

  // À chaque pas, chaque bot envoie ses entrées comme un joueur, d'après l'état que les
  // joueurs viennent de recevoir.
  #driveBots(dt, live) {
    if (this.#pilots.size === 0) return;
    const state = this.#buildState();
    for (const [id, pilot] of this.#pilots) {
      if (this.#participants.get(id).eliminatedTick !== null) continue;
      this.#round.setInput(id, pilot.think(state, dt), live);
    }
  }

  #simulateStep(dt) {
    const live = this.#phase === 'playing';
    this.#driveBots(dt, live);
    this.#tick += 1;
    const { events, eliminations } = this.#round.step(dt, { live, timeMs: this.#timeMs() });
    for (const event of events) this.#broadcast('game:event', event);
    for (const elimination of eliminations) this.#eliminate(elimination, this.#tick);

    const { durationMs, prepMs = 0 } = this.#game;
    const timeIsUp = this.#tick >= toTicks(prepMs + durationMs);
    const over = this.#round.isOver ? this.#round.isOver() : this.#isRoundDecided();
    if (timeIsUp || over) {
      this.#broadcast('game:state', this.#buildState());
      this.#endRound();
      return;
    }
    if (live) return;

    const remaining = toTicks(prepMs) - this.#tick;
    if (remaining <= 0) this.#startPlaying();
    else this.#announcePreparation(remaining);
  }

  #eliminate({ playerId, by, cause }, tick) {
    const victim = this.#participants.get(playerId);
    if (!victim || victim.eliminatedTick !== null) return;
    victim.eliminatedTick = tick;
    const attacker = by && by !== playerId ? this.#participants.get(by) : undefined;
    if (attacker) attacker.kills += 1;
    this.#broadcast('game:event', {
      type: 'eliminated',
      playerId,
      by: attacker ? attacker.id : null,
      cause,
    });
  }

  // Règle par défaut. À plusieurs, la manche s'arrête quand il reste au plus un
  // survivant ; seul, quand le joueur est éliminé.
  #isRoundDecided() {
    let alive = 0;
    for (const participant of this.#participants.values()) {
      if (participant.eliminatedTick === null) alive += 1;
    }
    return this.#participants.size > 1 ? alive <= 1 : alive === 0;
  }

  // Date de la manche : négative pendant une préparation, 0 au signal de départ.
  #timeMs() {
    return Math.round((this.#tick / TICK_RATE) * 1000 - (this.#game.prepMs ?? 0));
  }

  #buildState() {
    const timeMs = this.#timeMs();
    const state = {
      tick: this.#tick,
      timeMs,
      timeLeftMs: Math.max(0, this.#game.durationMs - Math.max(0, timeMs)),
      players: this.#round.getState(),
    };
    if (typeof this.#round.getGameState === 'function') state.game = this.#round.getGameState();
    return state;
  }

  #endRound() {
    this.#clearTimers();
    if (this.#hasOwnSeries) {
      this.#series.recordRound(this.#round.getReport());
      this.#showPerformances(true);
      return;
    }

    // Une manche arrêtée avant son départ n'a pas été jouée : ni place ni point.
    const ranked = this.#phase === 'playing' ? rankRound(this.#roundEntries()) : [];
    this.#addToTotals(ranked);
    const rankedIds = new Set(ranked.map((entry) => entry.id));

    this.#showScores(
      [
        ...ranked.map((entry) => ({
          id: entry.id,
          name: entry.name,
          color: entry.color,
          rank: entry.rank,
          points: entry.points,
          eliminations: entry.kills,
          survived: entry.eliminatedTick === null,
        })),
        ...this.#getPlayers()
          .filter((player) => !rankedIds.has(player.id))
          .map((player) => ({
            id: player.id,
            name: player.name,
            color: player.color,
            rank: null,
            points: 0,
            eliminations: 0,
            survived: false,
          })),
      ],
      false,
    );
  }

  // Participants à classer, avec la note qui départage les survivants quand la manche en
  // fournit une.
  #roundEntries() {
    return [...this.#participants.values()].map((entry) => ({
      ...entry,
      survivorScore:
        entry.eliminatedTick === null ? (this.#round.getSurvivorScore?.(entry.id) ?? 0) : 0,
    }));
  }

  // Tableau d'une série propre : provisoire entre deux manches, puis classement du
  // mini-jeu avec les points officiels.
  #showPerformances(interim) {
    const players = this.#getPlayers();
    const stats = new Map(this.#series.getStats().map((entry) => [entry.id, entry]));
    const ranked = rankPerformances(
      players
        .filter((player) => stats.has(player.id))
        .map(({ id, name, color }) => ({ ...stats.get(id), name, color })),
    );
    if (!interim) this.#addToTotals(ranked);

    this.#showScores(
      [
        ...ranked.map((entry) => ({
          id: entry.id,
          name: entry.name,
          color: entry.color,
          rank: entry.rank,
          points: interim ? 0 : entry.points,
          eliminations: entry.kills,
          saved: entry.saved,
          bonus: entry.bonus,
          performance: entry.performance,
          gain: entry.gain,
        })),
        ...players
          .filter((player) => !stats.has(player.id))
          .map((player) => ({
            id: player.id,
            name: player.name,
            color: player.color,
            rank: null,
            points: 0,
            eliminations: 0,
            saved: 0,
            bonus: 0,
            performance: 0,
            gain: 0,
          })),
      ],
      interim,
    );
  }

  // Ajoute points et éliminations aux totaux des joueurs encore dans le salon.
  #addToTotals(ranked) {
    const present = new Set(this.#getPlayers().map((player) => player.id));
    for (const entry of ranked) {
      if (!present.has(entry.id)) continue;
      const totals = this.getTotals(entry.id);
      this.#totals.set(entry.id, {
        score: totals.score + entry.points,
        eliminations: totals.eliminations + entry.kills,
      });
    }
  }

  #showScores(results, interim) {
    this.#clearTimers();
    this.#results = results;
    this.#interim = interim;
    this.#standings = rankStandings(
      this.#getPlayers().map((player) => ({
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
    // Entre deux manches d'une série propre, pas de nouvel écran des règles.
    if (this.#interim) {
      this.#startCountdown();
      return;
    }
    if (!this.#hasOwnSeries && this.#roundNumber < this.#series.roundCount) {
      this.#startRules();
      return;
    }
    if (this.#gameIndex + 1 < this.#playlist.length) {
      this.#gameIndex += 1;
      this.#series = null;
      this.#roundNumber = 0;
      this.#startRoulette();
      return;
    }
    this.#clearTimers();
    const present = new Set(this.#getPlayers().map((player) => player.id));
    this.#standings = rankStandings(this.#standings.filter((entry) => present.has(entry.id)));
    this.#setPhase('podium', 0);
    this.#announcePhase();
  }
}
