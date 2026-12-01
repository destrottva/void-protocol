// Écran du lobby : l'équipage et le chat à gauche, la configuration de la partie à droite.
// Seul l'Admin peut agir sur l'équipage et les réglages ; les autres les voient en direct,
// en lecture seule. Le serveur vérifie de son côté chaque demande.

import { $, confirmable, element, icon, playerTag } from './dom.js';

// Mêmes valeurs que dans server/config.js : MIN_ROOM_CAPACITY, MAX_ROOM_CAPACITY,
// TOURNAMENT_LENGTHS et ROUND_OPTIONS.
const MIN_CAPACITY = 4;
const MAX_CAPACITY = 8;
const TOURNAMENT_LENGTHS = [2, 3, 4, 5, 6];
const ROUND_OPTIONS = [1, 2, 3];

// Mêmes identifiants que CHAT_EMOTES dans server/config.js.
const EMOTES = Object.freeze({
  wave: { symbol: '👋', label: 'Salut !' },
  ready: { symbol: '✅', label: 'Prêt !' },
  wait: { symbol: '⏳', label: 'Une seconde…' },
  gg: { symbol: '🏆', label: 'GG !' },
  laugh: { symbol: '😂', label: 'Haha' },
  fire: { symbol: '🔥', label: 'Ça va chauffer' },
  skull: { symbol: '💀', label: 'Aïe…' },
  heart: { symbol: '💜', label: 'Merci !' },
});
const CHAT_LIMIT = 50;

// Habillage des cartes des mini-jeux ; leur nom vient du serveur.
export const GAME_CARDS = Object.freeze({
  'holographic-protocols': {
    icon: 'grid',
    tagline: 'Rejoignez la bonne dalle avant que le sol ne cède.',
  },
  'hangar-escape': {
    icon: 'target',
    tagline: 'Traversez le hangar sous le tir des Chasseurs.',
  },
  'orbital-bombardment': {
    icon: 'orb',
    tagline: 'Lancez et parez des orbes de plasma au-dessus du vide.',
  },
  'unstable-core': {
    icon: 'bomb',
    tagline: 'Ne gardez pas le noyau : passez-le avant qu’il n’explose.',
  },
  'laser-sweep': {
    icon: 'laser',
    tagline: 'Sautez, glissez : survivez au balayage des lasers.',
  },
  'quarantine-zone': {
    icon: 'radiation',
    tagline: 'Restez sous le dôme, l’oxygène s’épuise dehors.',
  },
  'ghost-protocol': {
    icon: 'ghost',
    tagline: 'Avancez dans l’ombre, sonar puis ruée plasma.',
  },
  'sentinel-eye': {
    icon: 'eye',
    tagline: 'Figez-vous quand l’œil rougit, atteignez le terminal.',
  },
  'zero-gravity': {
    icon: 'gravity',
    tagline: 'Dérivez parmi les débris et éjectez vos rivaux.',
  },
  'meteor-rain': {
    icon: 'meteor',
    tagline: 'Fuyez les cercles rouges sur une plateforme qui s’effrite.',
  },
});

const plural = (count, word) => `${count} ${word}${count > 1 ? 's' : ''}`;

// handlers : onSettings(réglages), onKick(id), onTransfer(id), onChat(message), onAddBot,
// onRemoveBot, onStart, onCopyCode, onLeave.
export function createLobby(handlers) {
  let crewSignature = '';
  let chatCode = null;

  // Choix d'un nombre parmi quelques valeurs, sous forme de boutons accolés.
  function buildSegmented(containerId, key, values) {
    const container = $(containerId);
    for (const value of values) {
      const label = element('label');
      const radio = element('input');
      radio.type = 'radio';
      radio.name = containerId;
      radio.value = String(value);
      label.append(radio, element('span', '', String(value)));
      container.append(label);
    }
    container.addEventListener('change', (event) => {
      handlers.onSettings({ [key]: Number(event.target.value) });
      event.target.blur();
    });
  }

  function checkSegmented(containerId, value, isDisabled = () => false) {
    for (const radio of $(containerId).querySelectorAll('input')) {
      radio.checked = Number(radio.value) === value;
      radio.disabled = isDisabled(Number(radio.value));
    }
  }

  buildSegmented('game-count', 'gameCount', TOURNAMENT_LENGTHS);
  buildSegmented('rounds-per-game', 'roundsPerGame', ROUND_OPTIONS);
  buildSegmented(
    'max-players',
    'maxPlayers',
    Array.from({ length: MAX_CAPACITY - MIN_CAPACITY + 1 }, (_, i) => MIN_CAPACITY + i),
  );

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

  for (const [id, { symbol, label }] of Object.entries(EMOTES)) {
    const button = element('button', 'emote', symbol);
    button.type = 'button';
    button.title = label;
    button.setAttribute('aria-label', label);
    button.addEventListener('click', () => handlers.onChat({ emote: id }));
    $('chat-emotes').append(button);
  }

  $('chat-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const field = $('chat-input');
    const text = field.value.trim();
    if (!text) return;
    field.value = '';
    // Un message refusé (envoi trop rapide) est rendu à son auteur.
    if (!(await handlers.onChat({ text })) && !field.value) field.value = text;
  });

  $('btn-add-bot').addEventListener('click', handlers.onAddBot);
  $('btn-remove-bot').addEventListener('click', handlers.onRemoveBot);
  $('btn-start').addEventListener('click', handlers.onStart);
  $('btn-copy').addEventListener('click', handlers.onCopyCode);
  confirmable($('btn-lobby-leave'), 'Confirmer ?', handlers.onLeave);

  function slotButton(name, title, confirmLabel, action) {
    const button = element('button', `slot-action ${name}`);
    button.type = 'button';
    button.title = title;
    button.setAttribute('aria-label', title);
    button.append(icon(name));
    confirmable(button, confirmLabel, action);
    return button;
  }

  function crewSlot(player, room, selfId) {
    const item = element('li', 'slot');
    item.style.setProperty('--player', player.color);
    item.classList.toggle('self', player.id === selfId);
    item.classList.toggle('offline', !player.connected);

    const avatar = element('span', 'slot-avatar');
    if (player.bot) avatar.append(icon('bot'));
    else avatar.textContent = [...player.name][0]?.toUpperCase() ?? '?';

    let kind = player.bot ? 'Intelligence artificielle' : 'Pilote';
    if (!player.connected) kind = 'Déconnecté';
    const info = element('div', 'slot-info');
    info.append(playerTag(player, selfId), element('small', 'slot-kind', kind));
    item.append(avatar, info);

    if (room.adminId === selfId && player.id !== selfId) {
      const actions = element('div', 'slot-actions');
      if (!player.bot && player.connected) {
        actions.append(
          slotButton('crown', `Transférer les droits d’Admin à ${player.name}`, 'Nommer ?', () =>
            handlers.onTransfer(player.id),
          ),
        );
      }
      actions.append(
        slotButton(
          'close',
          player.bot ? `Retirer ${player.name}` : `Exclure ${player.name}`,
          player.bot ? 'Retirer ?' : 'Exclure ?',
          () => handlers.onKick(player.id),
        ),
      );
      item.append(actions);
    }
    return item;
  }

  // La liste n'est reconstruite que si elle change, pour ne pas désarmer un bouton.
  function renderCrew(room, selfId) {
    const signature = JSON.stringify([
      room.code,
      room.adminId,
      selfId,
      room.maxPlayers,
      room.players.map((p) => [p.id, p.name, p.color, p.connected, p.bot]),
    ]);
    if (signature === crewSignature) return;
    crewSignature = signature;

    const slots = room.players.map((player) => crewSlot(player, room, selfId));
    for (let i = room.players.length; i < room.maxPlayers; i += 1) {
      const empty = element('li', 'slot empty');
      empty.append(element('span', 'slot-avatar'), element('span', '', 'Emplacement libre'));
      slots.push(empty);
    }
    $('lobby-players').replaceChildren(...slots);
  }

  function renderGameCards(room) {
    // Les cartes ne sont reconstruites que si la liste des mini-jeux change.
    const ids = room.games.map((game) => game.id).join();
    if ($('game-selection').dataset.games !== ids) {
      $('game-selection').dataset.games = ids;
      $('game-selection').replaceChildren(
        ...room.games.map((game) => {
          const style = GAME_CARDS[game.id];
          const card = element('label', `game-card ${game.id}`);
          const box = element('input');
          box.type = 'checkbox';
          box.value = game.id;
          const text = element('span', 'game-card-text');
          text.append(
            element('strong', '', game.name),
            element('small', '', style?.tagline ?? ''),
          );
          card.append(box, icon(style?.icon ?? 'grid'), text, element('i', 'game-card-check', '✔'));
          return card;
        }),
      );
    }
    for (const box of $('game-selection').querySelectorAll('input')) {
      box.checked = room.selectedGames.includes(box.value);
    }
  }

  function renderSettings(room, isAdmin) {
    const custom = room.mode === 'custom';
    for (const radio of document.querySelectorAll('input[name="game-mode"]')) {
      radio.checked = radio.value === room.mode;
    }
    $('tournament-options').hidden = custom;
    $('custom-options').hidden = !custom;
    checkSegmented('game-count', room.gameCount);
    checkSegmented('rounds-per-game', room.roundsPerGame);
    checkSegmented('max-players', room.maxPlayers, (value) => value < room.players.length);
    renderGameCards(room);

    $('lobby-settings').disabled = !isAdmin;
    $('settings-readonly').hidden = isAdmin;

    const gameCount = custom ? room.selectedGames.length : room.gameCount;
    const nothingSelected = gameCount === 0;
    $('settings-summary').textContent = nothingSelected
      ? 'Aucun mini-jeu sélectionné'
      : `${gameCount} mini-jeu${gameCount > 1 ? 'x' : ''} · ${plural(room.roundsPerGame, 'manche')} par mini-jeu`;
    $('lobby-warning').hidden = !nothingSelected;
    $('btn-start').disabled = nothingSelected;
  }

  return {
    render(room, selfId) {
      if (room.code !== chatCode) {
        chatCode = room.code;
        $('chat-log').replaceChildren();
        $('chat-input').value = '';
      }
      const isAdmin = room.adminId === selfId;
      $('lobby-code').textContent = room.code;
      $('player-count').textContent = `${room.players.length} / ${room.maxPlayers}`;
      renderCrew(room, selfId);
      renderSettings(room, isAdmin);

      $('bot-buttons').hidden = !isAdmin;
      $('btn-add-bot').disabled = room.players.length >= room.maxPlayers;
      $('btn-remove-bot').disabled = !room.players.some((player) => player.bot);
      $('btn-start').hidden = !isAdmin;
      $('lobby-waiting').hidden = isAdmin;
    },

    // message : { playerId, name, color, text } ou { playerId, name, color, emote }.
    addMessage({ playerId, name, color, text, emote }, selfId) {
      const line = element('li', emote ? 'emoted' : '');
      line.style.setProperty('--player', color);
      line.append(element('b', '', playerId === selfId ? 'Vous' : name));
      if (emote) {
        const { symbol, label } = EMOTES[emote] ?? { symbol: '❔', label: emote };
        line.append(element('span', 'chat-symbol', symbol), element('span', '', label));
      } else {
        line.append(element('span', 'chat-text', text));
      }
      const log = $('chat-log');
      log.append(line);
      while (log.children.length > CHAT_LIMIT) log.firstElementChild.remove();
      log.scrollTop = log.scrollHeight;
    },
  };
}
