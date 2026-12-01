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
import { createKeybindingsMenu } from './ui/keybindings.js';
import { createScoreboard } from './ui/scoreboard.js';
import { createUI } from './ui/ui.js';
import { createUpdateScreen } from './ui/update.js';

const PROFILE_KEY = 'voidprotocol.profile';
const SESSION_KEY = 'voidprotocol.session';
const DEVELOPER_KEY = 'voidprotocol.adminKey';

let profile = loadValue(PROFILE_KEY);
let session = loadValue(SESSION_KEY);
let room = null;
let phase = null;
let gameState = null;
let followedId = null;
let developerKey =
  typeof loadValue(DEVELOPER_KEY) === 'string' ? loadValue(DEVELOPER_KEY) : null;
let isDeveloper = false;
// Tous les joueurs vus dans le salon : le fil des éliminations nomme aussi ceux qui viennent
// de le quitter.
const roster = new Map();

const audio = createAudio();
const stage = createStage(document.getElementById('viewport'));
const gameManager = createGameManager(stage, { readLook: () => input.readLook() });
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
  // Un réglage refusé laisse l'écran conforme à l'état du salon.
  onSettings: async (settings) => {
    if (!(await ask('room:settings', settings)) && room) ui.setRoom(room, session.playerId);
  },
  onChat: (message) => ask('room:chat', message),
  onAddBot: () => ask('room:addBot'),
  onRemoveBot: () => ask('room:removeBot'),
  onKick: (playerId) => ask('room:kick', { playerId }),
  onTransfer: (playerId) => ask('room:transferAdmin', { playerId }),
  onStart: () => ask('tournament:start'),
  onReady: async () => {
    ui.setReadyPending(true);
    if (!(await ask('tournament:ready'))) ui.setReadyPending(false);
  },
  onForceEnd: () => ask('game:forceEnd'),
  onReturnToLobby: () => ask('tournament:returnToLobby'),
  onDeveloperLogin: (key) => loginDeveloper(key, { manual: true }),
  onToggleDebug: () => ui.showDebugPanel(!ui.isDebugPanelOpen()),
  onDebugAction: (action) => ask('game:debug', { action }),
  onDebugOverlay: (enabled) => gameManager.setDebug(enabled && isDeveloper),
  onToggleMute: () => ui.setMuted(audio.toggleMuted()),
  onFullscreen: () => window.desktop?.toggleFullscreen(),
  onQuitApp: () => window.desktop?.quit(),
});

const input = createInput({
  lockTarget: stage.canvas,
  readViewTime: () => gameManager.viewTime,
  onChange: (state) => {
    if (isRoundPhase()) network.send('game:input', state);
  },
  onActionPress: cycleSpectatorView,
  onLockChange: refreshHud,
  onPointerLost: openEscapeMenu,
  onZoom: (zoomed) => {
    if (zoomed) audio.play('zoom');
    refreshHud();
  },
  // TAB (touche modifiable) maintenue : scores du tournoi, partout sauf dans le lobby.
  onScoreboard: (open) => {
    if (open && room && session && phase && phase.phase !== 'lobby') {
      scoreboard.show(room.players, session.playerId);
    } else {
      scoreboard.hide();
    }
  },
});
const scoreboard = createScoreboard();
createKeybindingsMenu(input);

// Mode développeur (debug de la map) : la clé est vérifiée par le serveur, qui seul accorde
// l'accès. Elle est conservée sur cet ordinateur pour être renvoyée après une reconnexion.
// Ce mode est sans rapport avec le rôle d'Admin d'un salon.
async function loginDeveloper(key, { manual = false } = {}) {
  const reply = await network.request('debug:login', { key });
  if (reply.ok) {
    developerKey = key;
    isDeveloper = true;
    saveValue(DEVELOPER_KEY, key);
    ui.setDeveloper(true, 'Mode développeur activé.');
  } else if (!reply.timedOut) {
    isDeveloper = false;
    developerKey = null;
    removeValue(DEVELOPER_KEY);
    ui.setDeveloper(false);
    ui.toast(reply.error);
  } else if (manual) {
    ui.toast(reply.error);
  }
}

// Échap : menu de l'Admin (en jeu) ; à défaut, panneau de debug de la manche, réservé au
// mode développeur. Quand la souris est capturée, le premier Échap ne fait que la libérer :
// `onPointerLost` ouvre alors le menu.
window.addEventListener('keydown', (event) => {
  if (event.code !== 'Escape' || event.repeat || input.locked) return;
  if (ui.isDebugPanelOpen()) {
    ui.showDebugPanel(false);
    event.preventDefault();
    return;
  }
  if (ui.toggleAdminMenu()) {
    event.preventDefault();
    return;
  }
  if (!isDeveloper || !isRoundPhase()) return;
  event.preventDefault();
  ui.showDebugPanel(true);
});

function openEscapeMenu() {
  if (ui.openAdminMenu()) return;
  if (isDeveloper && isRoundPhase()) ui.showDebugPanel(true);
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

function remember(players) {
  for (const player of players) roster.set(player.id, player);
}

function enterRoom(reply) {
  session = reply.session;
  saveValue(SESSION_KEY, session);
  room = reply.room;
  remember(room.players);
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
  roster.clear();
  input.setEnabled(false);
  input.setFirstPerson(null);
  audio.setCharge(0);
  ui.showDebugPanel(false);
  ui.clearCountdown();
  ui.clearRoom();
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
  const selfId = session.playerId;
  const promoted = room.adminId !== selfId && nextRoom.adminId === selfId;
  room = nextRoom;
  remember(room.players);
  ui.setRoom(room, selfId);
  if (promoted) ui.toast('Vous êtes maintenant l’Admin du salon.', 'success');
  if (isRoundPhase()) refreshHud();
}

function applyPhase(nextPhase) {
  const previous = phase;
  phase = nextPhase;
  const selfId = session.playerId;
  ui.setRoom(room, selfId);

  switch (phase.phase) {
    case 'lobby':
      leaveRound();
      gameManager.unload();
      ui.showScreen('lobby');
      break;
    case 'roulette':
      leaveRound();
      gameManager.unload();
      ui.showRoulette(phase, {
        tick: () => audio.play('rouletteTick'),
        land: () => audio.play('rouletteLand'),
      });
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
      // Entre deux rotations d'un mini-jeu en vue subjective, la souris reste capturée.
      leaveRound({ keepPointer: phase.interim === true });
      ui.showScores(phase, selfId);
      const mine = phase.results.find((result) => result.id === selfId);
      if (!phase.interim && mine?.rank === 1) audio.play('roundWin');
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
    orientView();
  }
  gameManager.setPrep(phase.phase === 'countdown');
  gameManager.pushState(gameState);
  ui.showHud(phase, gameManager.controlsHint);
  input.setEnabled(true);
  refreshHud();
  // Renvoie les entrées maintenues : au signal de départ, le serveur les prend en compte.
  input.resend();
}

// Début d'une manche en vue subjective : le regard part de l'orientation donnée par le
// serveur, et le rôle est annoncé pendant la préparation.
function orientView() {
  const { view } = gameManager;
  const self = selfFighter();
  if (!view || !self?.alive) return;
  input.setLook({ yaw: self.ry - Math.PI, pitch: self.pitch ?? 0 });
  if (phase.phase === 'countdown' && view.role) {
    audio.play(view.role === 'sniper' ? 'hunter' : 'fugitive');
  }
}

// keepPointer : la souris reste capturée jusqu'à la rotation suivante.
function leaveRound({ keepPointer = false } = {}) {
  audio.setCharge(0);
  ui.showDebugPanel(false);
  input.setEnabled(false);
  if (!keepPointer) input.setFirstPerson(null);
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
  const spectating = !selfFighter()?.alive;
  const prep = phase.phase === 'countdown';
  const { view } = gameManager;
  const immersed = Boolean(view) && !spectating;

  input.setFirstPerson(
    immersed ? { ...view.controls, frozen: prep && view.blindDuringPrep } : null,
  );

  if (spectating) {
    const followed = fighters.get(followedId);
    if (!followed || !gameManager.isFollowable(followed)) followedId = null;
    stage.setCameraMode('spectator', followedId);
  } else {
    stage.setCameraMode(immersed ? 'firstPerson' : 'game');
  }

  ui.updateDebugPanel({
    hasGame: Boolean(gameState.game),
    paused: gameState.game?.paused === true,
  });
  const hud = gameManager.describeHud(gameState, prep);
  ui.updateHud({
    ...hud,
    objective: gameManager.hudInfo(gameState),
    timeLeftMs: gameState.timeLeftMs,
    spectating,
    followedName: room.players.find((player) => player.id === followedId)?.name ?? null,
    locked: input.locked,
    players: room.players.map((player) => ({
      ...player,
      isSelf: player.id === session.playerId,
      status: hud.statusOf(fighters.get(player.id)),
    })),
  });
}

// En spectateur : vue d'ensemble, puis chaque joueur pouvant être suivi à tour de rôle.
function cycleSpectatorView() {
  if (!isRoundPhase() || !gameState || selfFighter()?.alive) return;
  const followable = gameState.players.filter((player) => gameManager.isFollowable(player));
  const views = [null, ...followable.map((player) => player.id)];
  followedId = views[(views.indexOf(followedId) + 1) % views.length];
  refreshHud();
}

// Ajoute au fil une élimination ou une évasion.
function reportFate({ playerId, by = null, cause }) {
  const selfId = session.playerId;
  ui.addKill({
    victim: roster.get(playerId),
    killer: by ? roster.get(by) : null,
    cause,
    self: playerId === selfId,
    involved: playerId === selfId || by === selfId,
  });
}

// Un tir : détonation, confirmation chez le tireur, choc chez la cible.
function reportShot({ playerId, hit, zone, lethal }) {
  const selfId = session.playerId;
  const fired = playerId === selfId;
  audio.play('plasma', fired ? 1 : 0.7);
  if (!hit) return;

  if (fired) {
    ui.hitmarker(zone);
    audio.play(zone === 'head' ? 'headshot' : 'hitmarker');
  } else if (zone === 'head') {
    audio.play('headshot', hit === selfId ? 1 : 0.55);
  }
  if (hit === selfId) {
    ui.flashDamage();
    if (!lethal) audio.play('armor');
  }
}

// Une parade : choc métallique, et éclair cyan pour la parade parfaite du joueur local.
function reportParry({ playerId, perfect }) {
  const isSelf = playerId === session.playerId;
  audio.play(perfect ? 'perfectParry' : 'parry', isSelf ? 1 : 0.5);
  if (perfect && isSelf) ui.flashParry();
}

// Une orbe qui touche : confirmation chez le lanceur (rouge pour un Super Tir), éclair
// rouge chez la cible.
function reportOrbHit({ playerId, by, super: superShot }) {
  const selfId = session.playerId;
  if (by === selfId) {
    ui.hitmarker(superShot ? 'head' : 'body');
    audio.play('hitmarker');
  }
  audio.play('orbHit', playerId === selfId ? 1 : 0.5);
  if (playerId === selfId) ui.flashDamage();
}

network.onConnect(() => {
  ui.setConnected(true);
  if (developerKey) loginDeveloper(developerKey);
  if (session) resumeSession();
});

network.onDisconnect((reason) => {
  ui.setConnected(false);
  input.release();
  audio.setCharge(0);
  // Socket.io ne se reconnecte pas seul quand la coupure vient du serveur.
  if (reason === 'io server disconnect') network.reconnect();
});

network.onConnectError(() => ui.setConnected(false));

network.on('room:state', (nextRoom) => {
  if (session && room && nextRoom.code === session.code) applyRoom(nextRoom);
});

network.on('room:chat', (message) => {
  if (!session || !room) return;
  ui.addChatMessage(message, session.playerId);
  if (message.playerId !== session.playerId) audio.play('chat');
});

// L'Admin a exclu le joueur local.
network.on('room:kicked', () => {
  if (!session) return;
  exitRoom();
  ui.toast('Vous avez été exclu du salon par l’Admin.');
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
  const cooldownBefore = selfFighter()?.cooldown ?? 0;
  gameState = state;
  gameManager.pushState(state);
  audio.setCharge(gameManager.view?.charge ?? 0);
  refreshHud();
  const reloaded = cooldownBefore > 0 && selfFighter()?.cooldown === 0;
  if (reloaded && gameManager.view?.role === 'sniper') audio.play('reload');
});

network.on('game:event', (event) => {
  if (!session || !isRoundPhase()) return;
  gameManager.handleEvent(event);
  const isSelf = event.playerId === session.playerId;
  switch (event.type) {
    case 'jump':
      audio.play('jump', isSelf ? 1 : 0.35);
      break;
    case 'push':
      audio.play('push', isSelf ? 1 : 0.5);
      // En vue subjective, l'onde de choc lancée éclaire l'écran de son auteur.
      if (isSelf && gameManager.view) ui.flashParry();
      break;
    case 'stun':
      audio.play('stun', isSelf ? 1 : 0.6);
      if (isSelf) ui.flashStun();
      break;
    case 'eliminated':
      audio.play('eliminated', isSelf ? 1 : 0.6);
      reportFate(event);
      break;
    case 'escaped':
      audio.play('saved', isSelf ? 1 : 0.5);
      reportFate({ playerId: event.playerId, cause: 'escaped' });
      break;
    case 'shot':
      reportShot(event);
      break;
    case 'waveTick':
      audio.play(event.value === 3 ? 'waveStart' : 'waveTick');
      break;
    case 'tilesFall':
    case 'tilesRise':
    case 'tilesVanish':
      audio.play(event.type);
      break;
    case 'orbThrow':
      audio.play(event.super ? 'superThrow' : 'orbThrow', isSelf ? 1 : 0.45);
      break;
    case 'shield':
      audio.play('shield', isSelf ? 1 : 0.4);
      break;
    case 'parry':
      reportParry(event);
      break;
    case 'orbHit':
      reportOrbHit(event);
      break;
    case 'orbImpact':
      // Une orbe perdue dans le vide ne heurte rien.
      if (event.surface !== 'void') audio.play('orbImpact', 0.35);
      break;
    case 'coverHit':
      audio.play(event.hp > 0 ? 'coverHit' : 'coverBreak', 0.6);
      break;
    case 'orbReturn':
      if (isSelf) audio.play('orbReturn');
      break;
    // Noyau Instable, Balayage Laser, Zone de Quarantaine : sons et effets sont joués par
    // la vue du mini-jeu (voir drainSounds) ; seuls les flashs d'écran passent par ici.
    case 'laserHit':
      if (isSelf) ui.flashDamage();
      break;
    case 'explosion':
      if (isSelf) ui.flashDamage();
      break;
    case 'dash':
    case 'leap':
    case 'pad':
    case 'bombStart':
    case 'bombPass':
    case 'slide':
    case 'laserPhase':
    case 'laserAlarm':
    case 'tilesWarn':
    case 'tilesZap':
    case 'wave':
    case 'domeShrink':
    // Nouveaux mini-jeux : sons et effets sont joués par leur vue (drainSounds).
    case 'sonar':
    case 'ghostDash':
    case 'redFlash':
    case 'sentinelAlert':
    case 'sentinelRed':
    case 'sentinelGreen':
    case 'sentinelShield':
    case 'jam':
    case 'gravityWarn':
    case 'gravityShift':
    case 'impulse':
    case 'meteorWarn':
    case 'meteorImpact':
    case 'bubble':
      break;
    case 'sentinelHit':
      if (isSelf && !event.blocked) ui.flashDamage();
      break;
    default:
      console.warn('Événement inconnu :', event.type);
  }
});

// Une autre fenêtre a repris la place : la session enregistrée lui appartient.
network.on('session:replaced', () => {
  exitRoom({ forget: false });
  ui.toast('Votre place a été reprise par une autre connexion.');
});

window.desktop?.watchUpdates(
  createUpdateScreen({
    onQuit: () => window.desktop.quit(),
    onFailed: (message) => ui.toast(message),
  }),
);

ui.setProfile(profile);
ui.setMuted(audio.isMuted());
// L'attente est chronométrée dès le lancement : un serveur endormi peut ne rien répondre.
ui.setConnected(false);
ui.showScreen('home');
stage.setCameraMode('menu');
stage.start((delta, frameTime) => {
  gameManager.update(delta, frameTime);
  // Sons déclenchés par la vue subjective du mini-jeu en cours (bips, alarmes, effets).
  for (const { name, volume } of gameManager.view?.drainSounds?.() ?? []) {
    audio.play(name, volume);
  }
  ui.tick();
});
