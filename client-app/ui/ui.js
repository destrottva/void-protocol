// Interface HTML : écrans, HUD, tableaux et podium. Le lobby, le menu de l'Admin et le fil
// des éliminations ont leur propre module. Les textes venant du réseau sont toujours insérés
// avec textContent.

import { SHAPES, svgPoints } from '../engine/shapes.js';
import { createAdminMenu } from './admin.js';
import { PLAYER_COLORS } from './colors.js';
import { $, confirmable, element, icon, playerTag, setAdminId } from './dom.js';
import { createKillfeed } from './killfeed.js';
import { GAME_CARDS, createLobby } from './lobby.js';

// Préfixe des pseudos de bots (BOT_PREFIX côté serveur), interdit aux joueurs.
const BOT_PREFIX_PATTERN = /^\[\s*bot\s*\]/i;
const CODE_PATTERN = /^[A-Z]{4}$/;
// Attente sans réponse au-delà de laquelle le bandeau de réveil s'affiche, puis au-delà
// de laquelle le serveur est annoncé injoignable.
const SLOW_CONNECTION_MS = 3000;
const UNREACHABLE_MS = 90_000;

const SCREENS = ['home', 'menu', 'lobby', 'roulette', 'rules', 'game', 'scores', 'podium'];
const TOURNAMENT_SCREENS = new Set(['roulette', 'rules', 'game', 'scores']);
// Écrans d'une partie autres que la manche, pendant lesquels l'Admin garde son menu.
const PARTY_SCREENS = new Set(['roulette', 'rules', 'scores', 'podium']);
// Roulette : cartes de 200 px (+ 16 de marge), temps de rotation et de pause finale.
const ROULETTE_CARD_PX = 216;
const ROULETTE_HOLD_MS = 1500;
const ROULETTE_MIN_CARDS = 36;
// Libellés des états d'un joueur pendant une manche.
const STATUS_LABELS = Object.freeze({
  alive: 'en vie',
  running: 'en jeu',
  hunter: 'chasseur',
  saved: 'sauvé',
  out: 'éliminé',
  absent: 'en attente',
});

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

// Relance une animation CSS déjà jouée.
function replay(node, className) {
  node.classList.remove(className);
  void node.offsetWidth;
  node.classList.add(className);
}

export function createUI(handlers) {
  const lobby = createLobby(handlers);
  const adminMenu = createAdminMenu(handlers);
  const killfeed = createKillfeed();

  let selectedColor = PLAYER_COLORS[0].value;
  let phaseTimer = null;
  let countdownTimeout = null;
  let hudSignature = '';
  // Avancement de la manche affichée, rappelé par le briefing.
  let hudRound = null;
  // Joueurs du salon, pour la liste des pilotes prêts.
  let roomPlayers = [];
  let readyStatus = null;
  let debugPaused = false;
  let objectiveKey = '';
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

  $('developer-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const key = $('developer-key').value;
    if (key) handlers.onDeveloperLogin(key);
    $('developer-key').value = '';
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
    'btn-quit': handlers.onQuitApp,
    'btn-back': handlers.onBack,
    'btn-create': handlers.onCreate,
    'btn-ready': handlers.onReady,
    'btn-podium-leave': handlers.onLeave,
    'btn-return': handlers.onReturnToLobby,
    'btn-mute': handlers.onToggleMute,
    'btn-fullscreen': handlers.onFullscreen,
  };
  for (const [id, handler] of Object.entries(clicks)) $(id).addEventListener('click', handler);

  // Quitter en cours de partie demande une confirmation par un second clic.
  const disarmLeave = confirmable($('btn-leave'), 'Confirmer ?', handlers.onLeave);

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

  // Armure et endurance. vitals vaut null pour qui n'en a pas : { hp, maxHp, stamina,
  // sprinting, boosted }, stamina allant de 0 à 1.
  function renderVitals(vitals) {
    $('hud-vitals').hidden = !vitals;
    if (!vitals) return;
    const broken = vitals.hp < vitals.maxHp;
    $('hud-armor').classList.toggle('broken', broken);
    $('hud-armor-label').textContent = broken ? 'ARMURE BRISÉE' : 'ARMURE INTACTE';
    let detail = broken ? 'Le prochain tir est fatal' : 'Encaisse un tir au corps';
    if (vitals.boosted) detail = 'ADRÉNALINE : courez !';
    $('hud-armor-detail').textContent = detail;
    $('hud-armor').classList.toggle('boosted', vitals.boosted);
    $('hud-endurance').classList.toggle('sprinting', vitals.sprinting);
    $('hud-endurance').classList.toggle('low', vitals.stamina < 0.25);
    $('hud-stamina').style.width = `${vitals.stamina * 100}%`;
  }

  // Duel à distance : points de vie et orbes. duel vaut null pour qui n'en a pas :
  // { hp, maxHp, charge, own: { held, color, status }, captured: { name, color } | null,
  // invulnerable }.
  function renderDuel(duel) {
    $('hud-duel').hidden = !duel;
    if (!duel) return;
    const segments = $('duel-hp');
    while (segments.children.length > duel.maxHp) segments.lastElementChild.remove();
    while (segments.children.length < duel.maxHp) segments.append(element('li'));
    [...segments.children].forEach((segment, index) => {
      segment.classList.toggle('empty', index >= duel.hp);
    });
    $('hud-duel').classList.toggle('critical', duel.hp === 1);
    $('hud-duel').classList.toggle('invulnerable', duel.invulnerable);

    // Les mini-jeux sans orbe n'envoient que les points de vie (own vaut alors null).
    $('duel-own').hidden = !duel.own;
    if (duel.own) {
      $('duel-own').style.setProperty('--orb', duel.own.color);
      $('duel-own').classList.toggle('missing', !duel.own.held);
      $('duel-own-status').textContent = duel.own.status;
    }

    $('duel-captured').hidden = !duel.captured;
    if (!duel.captured) return;
    $('duel-captured').style.setProperty('--orb', duel.captured.color);
    $('duel-captured-status').textContent = `De ${duel.captured.name} · part en premier`;
  }

  // Le réticule s'écarte avec la charge et palpite quand elle est complète.
  function renderCrosshair(crosshair, charge) {
    const node = $('hud-crosshair');
    node.hidden = !crosshair;
    if (!crosshair) return;
    node.className = `crosshair ${crosshair}${charge >= 1 ? ' full' : ''}`;
    node.style.setProperty('--spread', String(charge));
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

  // Pastilles des joueurs connectés, cochées dès qu'ils sont prêts.
  function renderReadyCrew() {
    if (!readyStatus) return;
    $('rules-crew').replaceChildren(
      ...roomPlayers
        .filter((player) => player.connected)
        .map((player) => {
          const ready = readyStatus.readyIds.includes(player.id);
          const item = element('li', ready ? 'ready' : '');
          item.append(playerTag(player, null), element('i', '', ready ? '✔' : '…'));
          return item;
        }),
    );
  }

  function renderReady(status, selfId) {
    readyStatus = status;
    const { readyIds, playerCount } = status;
    const plural = playerCount > 1 ? 's' : '';
    $('rules-ready').textContent =
      `${readyIds.length} / ${playerCount} joueur${plural} prêt${plural}`;
    setReadyButton(readyIds.includes(selfId));
    renderReadyCrew();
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

  // Indicateur discret : le joueur est-il sur une dalle qui restera ? zone vaut 'safe',
  // 'danger' ou null.
  function renderZone(zone) {
    const node = $('hud-zone');
    node.hidden = !zone;
    if (!zone) return;
    node.textContent = zone === 'safe' ? 'ZONE SÛRE' : 'DANGER';
    node.className = `zone ${zone}`;
  }

  // Halo coloré qui borde l'écran : tint vaut null ou { color, intensity } (0 à 1).
  function renderTint(tint) {
    const node = $('hud-tint');
    node.hidden = !tint;
    if (!tint) return;
    node.style.setProperty('--tint', tint.color);
    node.style.opacity = String(Math.max(0, Math.min(1, tint.intensity)));
  }

  // Jauge générique : gauge vaut null ou { label, value (0 à 1), color, low }.
  function renderGauge(gauge) {
    const node = $('hud-gauge');
    node.hidden = !gauge;
    if (!gauge) return;
    node.classList.toggle('low', Boolean(gauge.low));
    node.style.setProperty('--gauge', gauge.color);
    $('hud-gauge-label').textContent = gauge.label;
    $('hud-gauge-fill').style.width = `${Math.max(0, Math.min(1, gauge.value)) * 100}%`;
  }

  function clearHudEffects() {
    renderTint(null);
    renderGauge(null);
    $('hud-damage').classList.remove('flash');
    $('hud-parry').classList.remove('flash');
    $('hud-stun').classList.remove('flash');
    $('hud-hitmarker').className = 'hitmarker';
  }

  const api = {
    showScreen(name) {
      for (const screen of SCREENS) $(`screen-${screen}`).hidden = screen !== name;
      $('btn-leave').hidden = !TOURNAMENT_SCREENS.has(name);
      disarmLeave();
      if (name !== 'rules' && name !== 'scores' && name !== 'roulette') phaseTimer = null;
      // La dernière élimination d'une manche reste lisible sur le tableau des scores.
      if (name !== 'game' && name !== 'scores') killfeed.clear();
      if (name !== 'game') {
        clearHudEffects();
        adminMenu.setPhase(PARTY_SCREENS.has(name) ? name : '');
      }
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

    // État du salon : lobby, badges et menu de l'Admin. À appeler à chaque changement.
    setRoom(room, selfId) {
      const isAdmin = room.adminId === selfId;
      roomPlayers = room.players;
      setAdminId(room.adminId);
      lobby.render(room, selfId);
      adminMenu.setRoom(room, selfId);
      if (currentPhase === 'rules') renderReadyCrew();
      $('btn-return').hidden = !isAdmin;
      $('podium-waiting').hidden = isAdmin;
    },

    // Le joueur n'est plus dans un salon.
    clearRoom() {
      roomPlayers = [];
      readyStatus = null;
      currentPhase = '';
      setAdminId(null);
      adminMenu.setRoom(null, null);
    },

    addChatMessage(message, selfId) {
      lobby.addMessage(message, selfId);
    },

    // État du mode développeur affiché à l'accueil ; sa perte referme le panneau de debug.
    setDeveloper(value, message = '') {
      $('developer-status').textContent = message;
      adminMenu.setDeveloper(value);
      if (!value) api.showDebugPanel(false);
    },

    // Menu Admin (touche Échap). Renvoie false quand le joueur n'est pas l'Admin.
    toggleAdminMenu: () => adminMenu.toggle(),
    openAdminMenu: () => adminMenu.open(),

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

    // Roulette : défile sur les mini-jeux encore en lice puis s'arrête sur celui que le serveur
    // a tiré (payload.game). L'animation suit le temps restant de la phase, donc un joueur qui
    // revient en cours de route la retrouve à la bonne étape. Le client ne tire rien.
    // sounds : { tick(), land() }.
    showRoulette(payload, sounds) {
      currentPhase = 'roulette';
      const { candidates } = payload.roulette;
      const target = payload.game.id;
      $('roulette-round').textContent = roundLabel(payload.round);
      $('roulette-title').textContent = 'Tirage du mini-jeu';
      $('roulette-result').textContent = '';

      // Ordre de défilement : les candidats mélangés, répétés ; le tiré en avant-dernière carte.
      const order = candidates.map((entry) => entry.id);
      const cards = [];
      while (cards.length < ROULETTE_MIN_CARDS) {
        const lap = [...order].sort(() => Math.random() - 0.5);
        if (cards.length > 0 && lap.length > 1 && lap[0] === cards.at(-1)) lap.push(lap.shift());
        cards.push(...lap);
      }
      const landing = cards.length - 2;
      cards[landing] = target;
      const names = new Map(candidates.map((entry) => [entry.id, entry.name]));

      $('roulette-reel').replaceChildren(
        ...cards.map((id) => {
          const style = GAME_CARDS[id];
          const card = element('div', `roulette-card ${id}`);
          card.append(icon(style?.icon ?? 'grid'), element('strong', '', names.get(id) ?? id));
          return card;
        }),
      );
      $('roulette-played').replaceChildren(
        ...candidates.map((entry) => {
          const chip = element('li', entry.id === target ? 'drawn' : '', entry.name);
          chip.dataset.id = entry.id;
          return chip;
        }),
      );

      api.showScreen('roulette');
      const reel = $('roulette-reel');
      const spinMs = Math.max(1, payload.durationMs - ROULETTE_HOLD_MS);
      const windowNode = reel.parentElement;
      // Centre d'une carte : sa largeur est ROULETTE_CARD_PX moins la marge de 16.
      const cardCenter = (index) => index * ROULETTE_CARD_PX + (ROULETTE_CARD_PX - 16) / 2;
      let lastCard = -1;
      let landed = false;
      startPhaseTimer(payload, (remaining, duration) => {
        const half = windowNode.clientWidth / 2;
        // Écran pas encore mis en page : on attend l'image suivante.
        if (half === 0) return;
        const finalOffset = cardCenter(landing) - half;
        const elapsed = duration - remaining;
        const progress = Math.min(1, elapsed / spinMs);
        const offset = finalOffset * (1 - (1 - progress) ** 4);
        reel.style.transform = `translateX(${-offset}px)`;
        const under = Math.floor((offset + half) / ROULETTE_CARD_PX);
        if (under !== lastCard) {
          // Pas de tic pour la position de départ ni pour un retour en cours de route.
          if (lastCard !== -1 && progress < 1) sounds.tick();
          lastCard = under;
        }
        if (progress >= 1 && !landed) {
          landed = true;
          reel.children[landing]?.classList.add('winner');
          $('roulette-result').textContent = names.get(target) ?? '';
          sounds.land();
        }
      });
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
      hudSignature = '';
      hudRound = payload.round;
      $('hud-round').textContent = roundLabel(payload.round);
      $('hud-game').textContent = payload.game.name;
      $('hud-controls').textContent = controlsHint;
      api.showScreen('game');
      adminMenu.setPhase(payload.phase);
      if (payload.phase === 'countdown') {
        killfeed.clear();
        clearHudEffects();
      }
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
      vitals,
      duel,
      players,
      objective,
      zone,
      tint,
      gauge,
    }) {
      renderTint(spectating ? null : (tint ?? null));
      renderGauge(spectating ? null : (gauge ?? null));
      renderObjective(objective ?? null);
      renderZone(spectating ? null : (zone ?? null));
      renderVitals(spectating ? null : (vitals ?? null));
      renderDuel(spectating ? null : (duel ?? null));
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
      // Un spectateur n'a plus de commandes de jeu : sa bannière prend leur place.
      $('hud-controls').hidden = spectating;
      $('hud-spectator-title').textContent = spectatorTitle;
      $('hud-spectator').classList.toggle(
        'saved',
        players.some((player) => player.isSelf && player.status === 'saved'),
      );
      $('hud-view').textContent = followedName ? `Vue : ${followedName}` : 'Vue d’ensemble';
      renderCrosshair(crosshair, duel?.charge ?? 0);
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

    // Écran qui rougit quand le joueur local est touché.
    flashDamage() {
      replay($('hud-damage'), 'flash');
    },

    // Éclair cyan d'une parade parfaite, ou de l'onde de choc lancée par le joueur local.
    flashParry() {
      replay($('hud-parry'), 'flash');
    },

    // Éclair blanc : le joueur local est étourdi.
    flashStun() {
      replay($('hud-stun'), 'flash');
    },

    // Confirmation d'un tir réussi : blanche au corps, rouge à la tête ou en Super Tir.
    hitmarker(zone) {
      $('hud-hitmarker').className = `hitmarker ${zone}`;
      replay($('hud-hitmarker'), 'show');
    },

    addKill(entry) {
      killfeed.add(entry);
    },

    showCountdown(value) {
      const node = $('countdown');
      clearTimeout(countdownTimeout);
      node.textContent = value === 0 ? 'GO !' : String(value);
      node.hidden = false;
      // Relance l'animation pour chaque nouvelle valeur.
      replay(node, 'pop');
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
        const name = element('div', 'step-name');
        name.append(playerTag(entry, null));
        step.append(
          name,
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
