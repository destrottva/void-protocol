// Serveur en ligne (Render). Pour tester avec un serveur local, commenter la ligne active
// et décommenter la ligne localhost.
// const SERVER_URL = 'http://localhost:3000';
const SERVER_URL = 'https://void-protocol-server.onrender.com';

// Point d'entrée du client : relie le réseau, l'interface, la 3D, les entrées et le son.
// Le client affiche l'état reçu du serveur et ne décide d'aucun résultat.

import { createAudio } from './core/audio.js';
import { createInput } from './core/input.js';
import { createNetwork } from './core/network.js';
import { loadValue, removeValue, saveValue } from './core/storage.js';
import { createStage } from './engine/stage.js';
import { createGameManager } from './minigames/GameManager.js';
import { createUI } from './ui/ui.js';

const PROFILE_KEY = 'voidprotocol.profile';
const SESSION_KEY = 'voidprotocol.session';
const ADMIN_KEY = 'voidprotocol.adminKey';

let profile = loadValue(PROFILE_KEY);
let session = loadValue(SESSION_KEY);
let room = null;
let phase = null;
let gameState = null;
let followedId = null;
// Vue à la première personne en cours pour le joueur local (souris verrouillée ou à reprendre).
let lookActive = false;
let lastUnlockAt = 0;
let adminKey = typeof loadValue(ADMIN_KEY) === 'string' ? loadValue(ADMIN_KEY) : null;
let isAdmin = false;

const audio = createAudio();
const stage = createStage(document.getElementById('viewport'));
const gameManager = createGameManager(stage);
const network = createNetwork(SERVER_URL);

const ui = createUI({
  onUiClick: () => audio.play('click'),
  onContinue: (nextProfile) => {
    profile = nextProfile;
    saveValue(PROFILE_KEY, profile);
    ui.showMenu(profile);
  },
  onBack: () => ui.showScreen('home'),
  onCreate: () => enterWith('room:create', profile),
  onJoin: (code) => enterWith('room:join', { ...profile, code }),
  onLeave: leaveRoom,
  onCopyCode: copyCode,
  onSettings: async (settings) => {
    if (!(await ask('room:settings', settings)) && room) ui.renderLobby(room, session?.playerId);
  },
  onStart: () => ask('tournament:start'),
  onReplay: () => ask('tournament:replay'),
  onReady: async () => {
    ui.setReadyPending(true);
    if (!(await ask('tournament:ready'))) ui.setReadyPending(false);
  },
  onSimulateEnd: () => ask('game:simulateEnd'),
  onAddBot: () => ask('room:addBot'),
  onRemoveBot: (playerId) => ask('room:removeBot', { playerId }),
  onAdminLogin: (key) => loginAdmin(key, { manual: true }),
  onDebugAction: (action) => ask('game:debug', { action }),
  onDebugOverlay: (enabled) => gameManager.setDebug(enabled && isAdmin),
  onToggleMute: () => ui.setMuted(audio.toggleMuted()),
  onFullscreen: () => window.desktop?.toggleFullscreen(),
  onQuitApp: () => window.desktop?.quit(),
});

const input = createInput({
  onChange: (state) => {
    if (isRoundPhase()) network.send('game:input', state);
  },
  onActionPress: cycleSpectatorView,
  onLockChange: handleLockChange,
});

// Mode admin : la clé est vérifiée par le serveur, qui seul accorde les droits. Elle est
// conservée sur cet ordinateur pour être renvoyée après une reconnexion.
async function loginAdmin(key, { manual = false } = {}) {
  const reply = await network.request('admin:login', { key });
  if (reply.ok) {
    adminKey = key;
    isAdmin = true;
    saveValue(ADMIN_KEY, key);
    ui.setAdmin(true, 'Mode admin activé.');
  } else if (!reply.timedOut) {
    isAdmin = false;
    adminKey = null;
    removeValue(ADMIN_KEY);
    ui.setAdmin(false, '');
    ui.toast(reply.error);
  } else if (manual) {
    ui.toast(reply.error);
  }
}

// Échap : panneau de debug de la manche, réservé aux administrateurs.
window.addEventListener('keydown', (event) => {
  if (event.code !== 'Escape' || event.repeat || !isAdmin || !isRoundPhase()) return;
  // Échap qui vient de libérer la souris a déjà ouvert le panneau (pointerlockchange).
  if (performance.now() - lastUnlockAt < 200) return;
  event.preventDefault();
  const open = !ui.isDebugPanelOpen();
  ui.showDebugPanel(open);
  if (!open && lookActive && !input.locked) ui.showLockPrompt(true);
});

// Vue à la première personne : la souris est libérée par Échap (ou en quittant la fenêtre) ;
// un clic sur la scène la reprend. Un admin voit alors le panneau de debug, utilisable à la souris.
function handleLockChange(locked) {
  if (!lookActive || !isRoundPhase()) return;
  if (locked) {
    ui.showLockPrompt(false);
    ui.showDebugPanel(false);
    return;
  }
  lastUnlockAt = performance.now();
  if (isAdmin) ui.showDebugPanel(true);
  else ui.showLockPrompt(true);
}

// Active la vue à la première personne pour la manche : regard dans le sens du départ, souris
// verrouillée si le navigateur l'accepte, sinon invite à cliquer.
async function startFirstPerson() {
  lookActive = true;
  input.setLook(true, stage.canvas);
  const self = selfFighter();
  if (self) input.faceDirection(self.ry);
  ui.showCrosshair(true);
  if (!(await input.requestLock()) && lookActive && isRoundPhase()) ui.showLockPrompt(true);
}

function stopFirstPerson() {
  lookActive = false;
  input.setLook(false);
  ui.showLockPrompt(false);
  ui.showCrosshair(false);
}

function isRoundPhase() {
  return phase?.phase === 'countdown' || phase?.phase === 'playing';
}

// Envoie une demande au serveur et affiche son éventuel refus.
async function ask(event, payload) {
  const reply = await network.request(event, payload);
  if (!reply.ok) ui.toast(reply.error);
  return reply.ok;
}

async function enterWith(event, payload) {
  ui.setBusy(true);
  const reply = await network.request(event, payload);
  ui.setBusy(false);
  if (reply.ok) enterRoom(reply);
  else ui.toast(reply.error);
}

function enterRoom(reply) {
  session = reply.session;
  saveValue(SESSION_KEY, session);
  room = reply.room;
  // Après une reconnexion, la scène de la manche est toujours reconstruite.
  phase = null;
  applyPhase(reply.phase);
}

// Revient au menu. forget = false conserve la session enregistrée sur le disque.
function exitRoom({ forget = true } = {}) {
  const wasInRoom = room !== null;
  session = null;
  if (forget) removeValue(SESSION_KEY);
  room = null;
  phase = null;
  gameState = null;
  input.setEnabled(false);
  stopFirstPerson();
  ui.showDebugPanel(false);
  gameManager.unload();
  stage.setCameraMode('menu');
  if (wasInRoom) ui.showMenu(profile);
}

async function leaveRoom() {
  // Hors ligne, le serveur libérera la place à l'expiration du délai de reconnexion.
  if (network.connected) await network.request('room:leave');
  exitRoom();
}

async function resumeSession() {
  const reply = await network.request('room:rejoin', session);
  if (reply.ok) {
    enterRoom(reply);
  } else if (!reply.timedOut) {
    const wasInRoom = room !== null;
    exitRoom();
    if (wasInRoom) ui.toast(reply.error);
  }
}

async function copyCode() {
  if (!room) return;
  try {
    if (window.desktop) await window.desktop.copyText(room.code);
    else await navigator.clipboard.writeText(room.code);
    ui.toast(`Code ${room.code} copié.`, 'success');
  } catch {
    ui.toast('Impossible de copier le code.');
  }
}

function applyRoom(nextRoom) {
  room = nextRoom;
  if (!phase) return;
  if (phase.phase === 'lobby') ui.renderLobby(room, session.playerId);
  ui.setHost(room.hostId === session.playerId);
  if (isRoundPhase()) refreshHud();
}

function applyPhase(nextPhase) {
  const previous = phase;
  phase = nextPhase;
  const selfId = session.playerId;
  const isHost = room.hostId === selfId;
  ui.setHost(isHost);

  switch (phase.phase) {
    case 'lobby':
      leaveRound();
      gameManager.unload();
      ui.renderLobby(room, selfId);
      ui.showScreen('lobby');
      break;
    case 'rules':
      leaveRound();
      gameManager.unload();
      ui.showRules(phase, selfId);
      break;
    case 'countdown':
    case 'playing':
      enterRound(previous);
      break;
    case 'scores': {
      leaveRound();
      ui.showScores(phase, selfId);
      const mine = phase.results.find((result) => result.id === selfId);
      if (mine?.rank === 1) audio.play('roundWin');
      break;
    }
    case 'podium':
      leaveRound();
      ui.showPodium(phase, selfId);
      audio.play('victory');
      break;
    default:
      console.warn('Phase inconnue :', phase.phase);
  }
}

function enterRound(previous) {
  const alreadyLoaded = previous?.phase === 'countdown' && phase.phase === 'playing';
  gameState = phase.state;
  if (!alreadyLoaded) {
    followedId = null;
    gameManager.load({
      gameId: phase.game.id,
      setup: phase.setup,
      players: room.players,
      selfId: session.playerId,
    });
    ui.clearCountdown();
  }
  gameManager.pushState(gameState);
  ui.showHud(phase, gameManager.controlsHint);
  input.setEnabled(true);
  if (!alreadyLoaded && gameManager.firstPerson) startFirstPerson();
  input.resend();
  refreshHud();
}

function leaveRound() {
  stopFirstPerson();
  ui.showDebugPanel(false);
  input.setEnabled(false);
  gameState = null;
  followedId = null;
  ui.clearCountdown();
  stage.setCameraMode('menu');
}

function selfFighter() {
  return gameState?.players.find((player) => player.id === session?.playerId);
}

function refreshHud() {
  if (!gameState || !room || !session) return;
  const fighters = new Map(gameState.players.map((player) => [player.id, player]));
  const self = selfFighter();
  const spectating = !self?.alive;

  if (spectating) {
    if (followedId && !fighters.get(followedId)?.alive) followedId = null;
    // Éliminé : caméra spectateur, souris rendue (un clic change de vue).
    if (lookActive) stopFirstPerson();
    stage.setCameraMode('spectator', followedId);
  } else if (gameManager.firstPerson) {
    stage.setCameraMode('fps', session.playerId);
  } else {
    stage.setCameraMode('game');
  }

  ui.updateDebugPanel({
    hasGame: Boolean(gameState.game),
    paused: gameState.game?.paused === true,
  });
  ui.updateHud({
    objective: gameManager.hudInfo(gameState, session.playerId),
    timeLeftMs: gameState.timeLeftMs,
    aliveCount: gameState.players.filter((player) => player.alive).length,
    cooldown: self?.cooldown ?? 0,
    spectating,
    followedName: room.players.find((player) => player.id === followedId)?.name ?? null,
    players: room.players.map((player) => ({
      ...player,
      isSelf: player.id === session.playerId,
      status: !fighters.has(player.id)
        ? 'absent'
        : fighters.get(player.id).alive
          ? 'alive'
          : 'out',
    })),
  });
}

// En spectateur : vue d'ensemble, puis chaque survivant à tour de rôle.
function cycleSpectatorView() {
  if (!isRoundPhase() || selfFighter()?.alive) return;
  const views = [null, ...gameState.players.filter((p) => p.alive).map((p) => p.id)];
  followedId = views[(views.indexOf(followedId) + 1) % views.length];
  refreshHud();
}

network.onConnect(() => {
  ui.setConnected(true);
  if (adminKey) loginAdmin(adminKey);
  if (session) resumeSession();
});

network.onDisconnect((reason) => {
  ui.setConnected(false);
  input.release();
  // Socket.io ne se reconnecte pas seul quand la coupure vient du serveur.
  if (reason === 'io server disconnect') network.reconnect();
});

network.onConnectError(() => ui.setConnected(false));

network.on('room:state', (nextRoom) => {
  if (session && room && nextRoom.code === session.code) applyRoom(nextRoom);
});

network.on('tournament:phase', (nextPhase) => {
  if (session && room) applyPhase(nextPhase);
});

network.on('tournament:readyState', (status) => {
  if (session && phase?.phase === 'rules') ui.updateReady(status, session.playerId);
});

network.on('tournament:countdown', ({ value }) => {
  if (!session || !isRoundPhase()) return;
  ui.showCountdown(value);
  audio.play(value === 0 ? 'go' : 'countdown');
});

network.on('game:state', (state) => {
  if (!session || !isRoundPhase()) return;
  gameState = state;
  gameManager.pushState(state);
  refreshHud();
});

network.on('game:event', (event) => {
  if (!session || !isRoundPhase()) return;
  gameManager.handleEvent(event);
  const isSelf = event.playerId === session.playerId;
  if (event.type === 'jump') audio.play('jump', isSelf ? 1 : 0.35);
  else if (event.type === 'push') audio.play('push', isSelf ? 1 : 0.5);
  else if (event.type === 'eliminated') audio.play('eliminated', isSelf ? 1 : 0.6);
  else if (event.type === 'stun') audio.play('stun', isSelf ? 1 : 0.6);
  else if (event.type === 'waveTick') audio.play(event.value === 3 ? 'waveStart' : 'waveTick');
  else if (event.type === 'tilesFall') audio.play('tilesFall');
  else if (event.type === 'tilesRise') audio.play('tilesRise');
  else if (event.type === 'tilesVanish') audio.play('tilesVanish');

  // Retour visuel plein écran pour le joueur local.
  if (isSelf && event.type === 'push') ui.flashShock('shock');
  else if (isSelf && event.type === 'stun') ui.flashShock('stun');
});

// Une autre fenêtre a repris la place : la session enregistrée lui appartient.
network.on('session:replaced', () => {
  exitRoom({ forget: false });
  ui.toast('Votre place a été reprise par une autre connexion.');
});

ui.setProfile(profile);
ui.setMuted(audio.isMuted());
// L'attente est chronométrée dès le lancement : un serveur endormi peut ne rien répondre.
ui.setConnected(false);
ui.showScreen('home');
stage.setCameraMode('menu');
stage.start((delta, frameTime) => {
  // Le regard est celui de la souris, sans délai ; la position vient du serveur.
  if (lookActive) stage.setLook(input.view.yaw, input.view.pitch, selfFighter()?.stun > 0);
  gameManager.update(delta, frameTime);
  ui.tick();
});
