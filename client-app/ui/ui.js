// Interface HTML. Les textes venant du réseau sont toujours insérés avec textContent.

import { SHAPES, svgPoints } from '../engine/shapes.js';
import { PLAYER_COLORS } from './colors.js';

const MIN_CAPACITY = 3;
const MAX_CAPACITY = 8;
// Même liste que TOURNAMENT_LENGTHS dans server/config.js.
const TOURNAMENT_LENGTHS = [3, 5, 7];
// Préfixe des pseudos de bots (BOT_PREFIX côté serveur), interdit aux joueurs.
const BOT_PREFIX_PATTERN = /^\[\s*bot\s*\]/i;
const CODE_PATTERN = /^[A-Z]{4}$/;
// Attente sans réponse au-delà de laquelle le bandeau de réveil s'affiche, puis au-delà
// de laquelle le serveur est annoncé injoignable.
const SLOW_CONNECTION_MS = 3000;
const UNREACHABLE_MS = 90_000;

const SCREENS = ['home', 'menu', 'lobby', 'rules', 'game', 'scores', 'podium'];
const TOURNAMENT_SCREENS = new Set(['rules', 'game', 'scores']);
// Libellés des états d'un joueur pendant une manche.
const STATUS_LABELS = Object.freeze({
  alive: 'en vie',
  running: 'en jeu',
  hunter: 'chasseur',
  saved: 'sauvé',
  out: 'éliminé',
  absent: 'en attente',
});

const $ = (id) => document.getElementById(id);

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function playerTag(player, selfId) {
  const tag = element('span', 'player-tag');
  tag.style.setProperty('--player', player.color);
  tag.append(element('i', 'swatch'), element('span', 'player-name', player.name));
  if (player.id === selfId) tag.append(element('small', 'badge', 'vous'));
  return tag;
}

function tableRow(cells, isSelf) {
  const row = element('tr', isSelf ? 'self' : '');
  for (const cell of cells) {
    const column = element('td');
    column.append(cell);
    row.append(column);
  }
  return row;
}

const ordinal = (rank) => (rank === 1 ? '1er' : `${rank}e`);

function formatTime(milliseconds) {
  const seconds = Math.ceil(milliseconds / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

// roundsPerGame vaut null tant que le nombre de rotations d'un mini-jeu n'est pas connu.
function roundLabel({ gameNumber, gameCount, roundNumber, roundsPerGame, unit }) {
  const game = `Mini-jeu ${gameNumber}/${gameCount}`;
  return roundsPerGame === null ? game : `${game} · ${unit} ${roundNumber}/${roundsPerGame}`;
}

// Tableau d'une manche classique : les lignes suivent le classement général.
function classicTable(payload, selfId) {
  const results = new Map(payload.results.map((result) => [result.id, result]));
  return {
    title: 'Tableau des scores',
    columns: ['Général', 'Pilote', 'Manche', 'Éliminations', 'Points', 'Total'],
    rows: payload.standings.map((entry) => {
      const result = results.get(entry.id);
      return tableRow(
        [
          ordinal(entry.rank),
          playerTag(entry, selfId),
          result?.rank ? ordinal(result.rank) : 'absent',
          String(result?.eliminations ?? 0),
          element('span', 'gain', `+${result?.points ?? 0}`),
          element('strong', '', String(entry.score)),
        ],
        entry.id === selfId,
      );
    }),
  };
}

// Entre deux rotations : cumul provisoire des performances, sans points officiels.
function interimTable(payload, selfId) {
  return {
    title: 'Classement provisoire',
    columns: [
      'Place',
      'Pilote',
      'Évasions',
      'Éliminations',
      'Bonus',
      payload.round.unit,
      'Performance',
    ],
    rows: payload.results.map((result) =>
      tableRow(
        [
          result.rank ? ordinal(result.rank) : 'absent',
          playerTag(result, selfId),
          String(result.saved),
          String(result.eliminations),
          String(result.bonus),
          element('span', 'gain', `+${result.gain}`),
          element('strong', '', String(result.performance)),
        ],
        result.id === selfId,
      ),
    ),
  };
}

// Après la dernière rotation : classement de l'épreuve et points officiels.
function performanceTable(payload, selfId) {
  const results = new Map(payload.results.map((result) => [result.id, result]));
  return {
    title: 'Classement de l’épreuve',
    columns: [
      'Général',
      'Pilote',
      'Épreuve',
      'Évasions',
      'Éliminations',
      'Bonus',
      'Performance',
      'Points',
      'Total',
    ],
    rows: payload.standings.map((entry) => {
      const result = results.get(entry.id);
      return tableRow(
        [
          ordinal(entry.rank),
          playerTag(entry, selfId),
          result?.rank ? ordinal(result.rank) : 'absent',
          String(result?.saved ?? 0),
          String(result?.eliminations ?? 0),
          String(result?.bonus ?? 0),
          String(result?.performance ?? 0),
          element('span', 'gain', `+${result?.points ?? 0}`),
          element('strong', '', String(entry.score)),
        ],
        entry.id === selfId,
      );
    }),
  };
}

function nextStepLabel({ interim, round }) {
  if (interim) return `${round.unit} suivante dans`;
  if (round.isLast) return 'Podium dans';
  // interim n'est transmis que par les mini-jeux à rotations.
  return interim === false ? 'Mini-jeu suivant dans' : 'Manche suivante dans';
}

export function createUI(handlers) {
  let selectedColor = PLAYER_COLORS[0].value;
  let phaseTimer = null;
  let countdownTimeout = null;
  let leaveTimeout = null;
  let hudSignature = '';
  // Avancement de la manche affichée, rappelé par le briefing.
  let hudRound = null;
  let isHost = false;
  let debugPaused = false;
  let objectiveKey = '';
  let canSimulateEnd = false;
  let currentPhase = '';
  // Attente de connexion en cours (null une fois connecté).
  let waitingSince = null;
  let waitingTimer = null;
  let hasConnected = false;

  function connectionMessage(waitedMs) {
    if (waitedMs < SLOW_CONNECTION_MS) {
      return { title: 'Connexion au serveur…', detail: '' };
    }
    if (waitedMs >= UNREACHABLE_MS) {
      return {
        title: 'Serveur toujours injoignable',
        detail: 'Vérifiez votre connexion Internet. Nouvelles tentatives automatiques.',
      };
    }
    if (hasConnected) {
      return {
        title: 'Connexion perdue, reconnexion en cours…',
        detail: 'Un serveur qui redémarre peut demander environ 1 minute.',
      };
    }
    return {
      title: 'Réveil du serveur en cours, patientez environ 1 minute…',
      detail: 'Le serveur gratuit se met en veille quand personne ne joue.',
    };
  }

  function renderConnection() {
    const waitedMs = performance.now() - waitingSince;
    const { title, detail } = connectionMessage(waitedMs);
    // Le titre n'est réécrit que s'il change, pour n'être annoncé qu'une fois.
    if ($('connection-title').textContent !== title) $('connection-title').textContent = title;
    $('connection').classList.toggle('slow', detail !== '');
    $('connection-detail').hidden = detail === '';
    $('connection-detail').textContent =
      detail && `${detail} Attente : ${Math.floor(waitedMs / 1000)} s`;
  }

  function selectColor(value) {
    selectedColor = value;
    for (const button of $('color-grid').children) {
      button.setAttribute('aria-checked', String(button.dataset.color === value));
    }
    $('screen-home').style.setProperty('--player', value);
  }

  for (const { value, label } of PLAYER_COLORS) {
    const button = element('button', 'color-choice');
    button.type = 'button';
    button.title = label;
    button.dataset.color = value;
    button.style.setProperty('--player', value);
    button.setAttribute('role', 'radio');
    button.setAttribute('aria-label', label);
    button.addEventListener('click', () => selectColor(value));
    $('color-grid').append(button);
  }
  selectColor(selectedColor);

  for (let value = MIN_CAPACITY; value <= MAX_CAPACITY; value += 1) {
    $('max-players').append(new Option(`${value} joueurs`, value));
  }
  for (const value of TOURNAMENT_LENGTHS) {
    $('game-count').append(new Option(`${value} manches`, value));
  }

  // Tout bouton émet un clic sonore et rend le focus pour qu'Espace reste le saut.
  document.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    handlers.onUiClick();
    button.blur();
  });

  $('home-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const name = $('name-input').value.trim();
    if (!name) {
      api.toast('Choisissez un pseudo.');
      $('name-input').focus();
      return;
    }
    if (BOT_PREFIX_PATTERN.test(name.normalize('NFKC'))) {
      api.toast('Le préfixe [BOT] est réservé aux bots.');
      $('name-input').focus();
      return;
    }
    handlers.onContinue({ name, color: selectedColor });
  });

  $('join-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const code = $('code-input').value;
    if (!CODE_PATTERN.test(code)) {
      api.toast('Le code contient 4 lettres.');
      return;
    }
    handlers.onJoin(code);
  });

  $('code-input').addEventListener('input', (event) => {
    event.target.value = event.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
  });

  $('max-players').addEventListener('change', (event) => {
    handlers.onSettings({ maxPlayers: Number(event.target.value) });
    event.target.blur();
  });
  $('game-count').addEventListener('change', (event) => {
    handlers.onSettings({ gameCount: Number(event.target.value) });
    event.target.blur();
  });
  for (const radio of document.querySelectorAll('input[name="game-mode"]')) {
    radio.addEventListener('change', () => {
      handlers.onSettings({ mode: radio.value });
      radio.blur();
    });
  }
  $('game-selection').addEventListener('change', (event) => {
    const checked = $('game-selection').querySelectorAll('input:checked');
    handlers.onSettings({ selectedGames: [...checked].map((box) => box.value) });
    event.target.blur();
  });

  $('admin-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const key = $('admin-key').value;
    if (key) handlers.onAdminLogin(key);
    $('admin-key').value = '';
  });

  $('debug-overlay').addEventListener('change', (event) => {
    handlers.onDebugOverlay(event.target.checked);
    event.target.blur();
  });
  $('debug-pause').addEventListener('click', () => {
    handlers.onDebugAction(debugPaused ? 'resume' : 'pause');
  });
  for (const button of $('debug-actions').querySelectorAll('[data-debug]')) {
    button.addEventListener('click', () => handlers.onDebugAction(button.dataset.debug));
  }

  const clicks = {
    'btn-add-bot': handlers.onAddBot,
    'btn-remove-bot': handlers.onRemoveBot,
    'btn-quit': handlers.onQuitApp,
    'btn-back': handlers.onBack,
    'btn-create': handlers.onCreate,
    'btn-copy': handlers.onCopyCode,
    'btn-start': handlers.onStart,
    'btn-ready': handlers.onReady,
    'btn-lobby-leave': handlers.onLeave,
    'btn-podium-leave': handlers.onLeave,
    'btn-replay': handlers.onReplay,
    'btn-simulate': handlers.onSimulateEnd,
    'btn-mute': handlers.onToggleMute,
    'btn-fullscreen': handlers.onFullscreen,
  };
  for (const [id, handler] of Object.entries(clicks)) $(id).addEventListener('click', handler);

  function resetLeaveButton() {
    clearTimeout(leaveTimeout);
    leaveTimeout = null;
    $('btn-leave').textContent = 'Quitter la partie';
  }

  // Quitter en cours de partie demande une confirmation par un second clic.
  $('btn-leave').addEventListener('click', () => {
    if (leaveTimeout) {
      resetLeaveButton();
      handlers.onLeave();
      return;
    }
    $('btn-leave').textContent = 'Confirmer ?';
    leaveTimeout = setTimeout(resetLeaveButton, 3000);
  });

  function updateHostControls() {
    $('lobby-settings').disabled = !isHost;
    $('btn-start').hidden = !isHost;
    $('lobby-waiting').hidden = isHost;
    $('btn-replay').hidden = !isHost;
    $('podium-waiting').hidden = isHost;
    $('btn-simulate').hidden = !(isHost && canSimulateEnd && currentPhase === 'playing');
    $('bot-buttons').hidden = !isHost;
  }

  // Panneau « Configuration de la partie » : le même pour tous, modifiable par l'hôte.
  function renderSettings(room) {
    const custom = room.mode === 'custom';
    for (const radio of document.querySelectorAll('input[name="game-mode"]')) {
      radio.checked = radio.value === room.mode;
    }
    $('tournament-options').hidden = custom;
    $('custom-options').hidden = !custom;
    $('game-count').value = String(room.gameCount);

    // Les cases ne sont reconstruites que si la liste des mini-jeux change.
    const ids = room.games.map((game) => game.id).join();
    if ($('game-selection').dataset.games !== ids) {
      $('game-selection').dataset.games = ids;
      $('game-selection').replaceChildren(
        ...room.games.map((game) => {
          const label = element('label');
          const box = element('input');
          box.type = 'checkbox';
          box.value = game.id;
          label.append(box, element('span', '', game.name));
          return label;
        }),
      );
    }
    for (const box of $('game-selection').querySelectorAll('input')) {
      box.checked = room.selectedGames.includes(box.value);
    }

    const nothingSelected = custom && room.selectedGames.length === 0;
    $('lobby-warning').hidden = !nothingSelected;
    $('btn-start').disabled = nothingSelected;
  }

  // Objectif de vague : forme cible et décompte. info vaut null hors des mini-jeux qui en ont.
  function renderObjective(info) {
    $('hud-objective').hidden = !info;
    if (!info) {
      objectiveKey = '';
      return;
    }
    $('objective-text').textContent = info.text;
    $('objective-label').textContent = info.label ?? '';
    $('objective-count').textContent = info.seconds === null || info.seconds === undefined ? '' : String(info.seconds);
    const key = info.shape ?? '';
    if (key === objectiveKey) return;
    objectiveKey = key;
    $('objective-shape').setAttribute('points', info.shape ? svgPoints(info.shape) : '');
    $('hud-objective').style.setProperty('--shape', info.shape ? SHAPES[info.shape].color : '');
  }

  function startPhaseTimer(payload, render) {
    phaseTimer = {
      endsAt: performance.now() + payload.remainingMs,
      durationMs: payload.durationMs,
      render,
    };
    api.tick();
  }

  // confirmed : le joueur est prêt, ou sa demande est en cours d'envoi.
  function setReadyButton(confirmed) {
    const button = $('btn-ready');
    button.disabled = confirmed;
    button.classList.toggle('confirmed', confirmed);
    button.textContent = confirmed ? '✔ Vous êtes prêt' : 'Prêt';
  }

  function renderReady({ readyIds, playerCount }, selfId) {
    const plural = playerCount > 1 ? 's' : '';
    $('rules-ready').textContent =
      `${readyIds.length} / ${playerCount} joueur${plural} prêt${plural}`;
    setReadyButton(readyIds.includes(selfId));
  }

  // Rôle annoncé pendant une préparation ; blind masque aussi la scène.
  function renderBriefing(briefing) {
    $('hud-blind').hidden = !briefing?.blind;
    $('hud-briefing').hidden = !briefing;
    if (!briefing) return;
    $('hud-briefing').className = `briefing ${briefing.role}`;
    $('briefing-title').textContent = briefing.title;
    $('briefing-round').textContent =
      `${hudRound.unit} ${hudRound.roundNumber}/${hudRound.roundsPerGame}`;
    $('briefing-mission').textContent = briefing.mission;
  }

  const api = {
    showScreen(name) {
      for (const screen of SCREENS) $(`screen-${screen}`).hidden = screen !== name;
      $('btn-leave').hidden = !TOURNAMENT_SCREENS.has(name);
      resetLeaveButton();
      if (name !== 'rules' && name !== 'scores') phaseTimer = null;
    },

    setProfile(profile) {
      if (typeof profile?.name === 'string') $('name-input').value = profile.name;
      if (PLAYER_COLORS.some((color) => color.value === profile?.color)) selectColor(profile.color);
    },

    showMenu(profile) {
      const greeting = $('menu-player');
      greeting.replaceChildren(playerTag({ ...profile, id: null }, undefined));
      api.showScreen('menu');
    },

    setBusy(busy) {
      $('btn-create').disabled = busy;
      $('btn-join').disabled = busy;
    },

    setHost(value) {
      isHost = value;
      updateHostControls();
    },

    // État du mode admin affiché à l'accueil ; sa perte referme le panneau de debug.
    setAdmin(value, message = '') {
      $('admin-status').textContent = message;
      if (!value) api.showDebugPanel(false);
    },

    showDebugPanel(open) {
      $('debug-panel').hidden = !open;
    },

    isDebugPanelOpen: () => !$('debug-panel').hidden,

    // hasGame : la manche expose des actions de debug côté serveur ; paused : vagues en pause.
    updateDebugPanel({ hasGame, paused }) {
      debugPaused = paused;
      $('debug-actions').hidden = !hasGame;
      $('debug-pause').textContent = paused ? 'Reprendre les vagues' : 'Pause des vagues';
    },

    renderLobby(room, selfId) {
      $('lobby-code').textContent = room.code;
      $('player-count').textContent = `${room.players.length} / ${room.maxPlayers}`;

      const items = room.players.map((player) => {
        const item = element('li');
        item.style.setProperty('--player', player.color);
        item.append(playerTag(player, selfId));
        if (player.id === room.hostId) item.append(element('small', 'badge host', 'hôte'));
        return item;
      });
      for (let i = room.players.length; i < room.maxPlayers; i += 1) {
        items.push(element('li', 'empty', 'Place libre'));
      }
      $('lobby-players').replaceChildren(...items);

      $('max-players').value = String(room.maxPlayers);
      for (const option of $('max-players').options) {
        option.disabled = Number(option.value) < room.players.length;
      }
      renderSettings(room);
      $('btn-add-bot').disabled = room.players.length >= room.maxPlayers;
      $('btn-remove-bot').disabled = !room.players.some((player) => player.bot);
      isHost = room.hostId === selfId;
      updateHostControls();
    },

    showRules(payload, selfId) {
      currentPhase = 'rules';
      $('rules-round').textContent = roundLabel(payload.round);
      $('rules-title').textContent = payload.game.name;
      $('rules-list').replaceChildren(
        ...payload.game.rules.map((rule) => element('li', '', rule)),
      );
      renderReady(payload.ready, selfId);
      api.showScreen('rules');
      startPhaseTimer(payload, (remaining, duration) => {
        $('rules-seconds').textContent = `Départ dans ${Math.ceil(remaining / 1000)} s`;
        $('rules-bar').style.width = `${(remaining / duration) * 100}%`;
      });
    },

    // Met à jour le compteur et le délai restant sans reconstruire l'écran des règles.
    updateReady(status, selfId) {
      if (currentPhase !== 'rules') return;
      renderReady(status, selfId);
      if (phaseTimer) phaseTimer.endsAt = performance.now() + status.remainingMs;
      api.tick();
    },

    setReadyPending(pending) {
      setReadyButton(pending);
    },

    showHud(payload, controlsHint) {
      currentPhase = payload.phase;
      canSimulateEnd = payload.canSimulateEnd;
      hudSignature = '';
      hudRound = payload.round;
      $('hud-round').textContent = roundLabel(payload.round);
      $('hud-game').textContent = payload.game.name;
      $('hud-controls').textContent = controlsHint;
      api.showScreen('game');
      updateHostControls();
    },

    // Les champs propres au mini-jeu viennent de describeHud et de hudInfo
    // (minigames/GameManager.js).
    updateHud({
      timeLeftMs,
      counter,
      action,
      role,
      spectating,
      spectatorTitle,
      followedName,
      immersed,
      locked,
      crosshair,
      zoomed,
      briefing,
      players,
      objective,
    }) {
      renderObjective(objective ?? null);
      $('hud-timer').textContent = formatTime(timeLeftMs);
      $('hud-alive').textContent = counter;
      $('hud-role').hidden = !role;
      if (role) {
        $('hud-role').textContent = role.title;
        $('hud-role').className = `role ${role.id}`;
      }
      $('hud-action').hidden = spectating || !action;
      if (action) {
        $('hud-action-label').textContent = action.label;
        $('hud-cooldown').style.width = `${(1 - action.cooldown) * 100}%`;
      }
      $('hud-spectator').hidden = !spectating;
      $('hud-spectator-title').textContent = spectatorTitle;
      $('hud-spectator').classList.toggle(
        'saved',
        players.some((player) => player.isSelf && player.status === 'saved'),
      );
      $('hud-view').textContent = followedName ? `Vue : ${followedName}` : 'Vue d’ensemble';
      $('hud-crosshair').hidden = !crosshair;
      if (crosshair) $('hud-crosshair').className = `crosshair ${crosshair}`;
      $('hud-zoom').hidden = !zoomed;
      $('hud-lock').hidden = !(immersed && !locked);
      renderBriefing(briefing);

      // La liste n'est reconstruite que si son contenu change.
      const signature = JSON.stringify(
        players.map((p) => [p.id, p.name, p.status, p.score, p.connected]),
      );
      if (signature === hudSignature) return;
      hudSignature = signature;
      $('hud-players').replaceChildren(
        ...players.map((player) => {
          const item = element('li', `${player.status}${player.isSelf ? ' self' : ''}`);
          item.append(
            playerTag(player, null),
            element('em', '', player.connected ? STATUS_LABELS[player.status] : 'déconnecté'),
            element('strong', '', `${player.score}`),
          );
          return item;
        }),
      );
    },

    showCountdown(value) {
      const node = $('countdown');
      clearTimeout(countdownTimeout);
      node.textContent = value === 0 ? 'GO !' : String(value);
      node.hidden = false;
      // Relance l'animation pour chaque nouvelle valeur.
      node.classList.remove('pop');
      void node.offsetWidth;
      node.classList.add('pop');
      if (value === 0) countdownTimeout = setTimeout(api.clearCountdown, 800);
    },

    clearCountdown() {
      clearTimeout(countdownTimeout);
      $('countdown').hidden = true;
    },

    showScores(payload, selfId) {
      currentPhase = 'scores';
      $('scores-round').textContent = `${roundLabel(payload.round)} — ${payload.game.name}`;

      let build = classicTable;
      if (payload.interim === true) build = interimTable;
      else if (payload.interim === false) build = performanceTable;
      const { title, columns, rows } = build(payload, selfId);

      $('scores-title').textContent = title;
      $('scores-panel').classList.toggle('extended', payload.interim !== undefined);
      $('scores-head').replaceChildren(...columns.map((column) => element('th', '', column)));
      $('scores-body').replaceChildren(...rows);
      api.showScreen('scores');
      const next = nextStepLabel(payload);
      startPhaseTimer(payload, (remaining) => {
        $('scores-next').textContent = `${next} ${Math.ceil(remaining / 1000)} s`;
      });
    },

    showPodium(payload, selfId) {
      currentPhase = 'podium';
      const steps = payload.standings.slice(0, 3).map((entry, index) => {
        const step = element('div', `step place-${index + 1}`);
        step.style.setProperty('--player', entry.color);
        step.append(
          element('div', 'step-name', entry.name),
          element('div', 'step-score', `${entry.score} pts`),
          element('div', 'step-block', ordinal(entry.rank)),
        );
        return step;
      });
      $('podium-steps').replaceChildren(...steps);
      $('podium-body').replaceChildren(
        ...payload.standings.map((entry) =>
          tableRow(
            [
              ordinal(entry.rank),
              playerTag(entry, selfId),
              String(entry.eliminations),
              element('strong', '', String(entry.score)),
            ],
            entry.id === selfId,
          ),
        ),
      );
      api.showScreen('podium');
      updateHostControls();
    },

    setMuted(muted) {
      $('btn-mute').textContent = muted ? '🔇 Son coupé' : '🔊 Son activé';
      $('btn-mute').setAttribute('aria-pressed', String(muted));
    },

    // Peut être appelé à répétition : l'attente est comptée depuis la première coupure.
    setConnected(connected) {
      $('connection').hidden = connected;
      if (connected) {
        hasConnected = true;
        clearInterval(waitingTimer);
        waitingSince = null;
        return;
      }
      if (waitingSince !== null) return;
      waitingSince = performance.now();
      waitingTimer = setInterval(renderConnection, 250);
      renderConnection();
    },

    toast(message, type = 'error') {
      const node = element('div', `toast ${type}`, message);
      $('toasts').append(node);
      setTimeout(() => node.remove(), 3500);
    },

    // Appelé à chaque image pour les décomptes affichés.
    tick() {
      if (!phaseTimer) return;
      const remaining = Math.max(0, phaseTimer.endsAt - performance.now());
      phaseTimer.render(remaining, phaseTimer.durationMs);
    },
  };

  return api;
}
