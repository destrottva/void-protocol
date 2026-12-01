// Menu de l'Admin pendant une partie, ouvert par la touche Échap : forcer la fin de la manche,
// renvoyer tout le monde au lobby, exclure un joueur. Seul l'Admin peut l'ouvrir et le
// serveur vérifie chaque demande. Dans le lobby, ces commandes sont directement à l'écran.

import { $, confirmable, element, playerTag } from './dom.js';

const PARTY_PHASES = new Set(['roulette', 'rules', 'countdown', 'playing', 'scores', 'podium']);
const ROUND_PHASES = new Set(['countdown', 'playing']);

// handlers : onForceEnd, onReturnToLobby, onKick(id), onToggleDebug.
export function createAdminMenu(handlers) {
  let room = null;
  let selfId = null;
  let phase = '';
  let signature = '';
  let developer = false;

  const isOpen = () => !$('admin-menu').hidden;
  const isAvailable = () => room !== null && room.adminId === selfId && PARTY_PHASES.has(phase);
  const setOpen = (open) => {
    $('admin-menu').hidden = !open;
  };

  const disarmEnd = confirmable($('btn-admin-end'), 'Confirmer la fin ?', handlers.onForceEnd);
  const disarmLobby = confirmable(
    $('btn-admin-lobby'),
    'Confirmer le retour ?',
    handlers.onReturnToLobby,
  );

  $('btn-admin-debug').addEventListener('click', () => {
    setOpen(false);
    handlers.onToggleDebug();
  });
  $('btn-admin-close').addEventListener('click', () => setOpen(false));
  // Un clic ailleurs referme le menu.
  window.addEventListener('mousedown', (event) => {
    if (isOpen() && !event.target.closest?.('#admin-menu')) setOpen(false);
  });

  function show(open) {
    if (open) {
      if (!isAvailable()) return false;
      disarmEnd();
      disarmLobby();
      renderDebugButton();
    }
    setOpen(open);
    return true;
  }

  function renderDebugButton() {
    $('btn-admin-debug').hidden = !(developer && ROUND_PHASES.has(phase));
  }

  function memberRow(player) {
    const row = element('li');
    const info = element('div', 'member');
    info.append(playerTag(player, selfId));
    if (!player.connected) info.append(element('small', 'member-state', 'déconnecté'));
    const button = element('button', 'small danger', 'Exclure');
    button.type = 'button';
    confirmable(button, 'Confirmer ?', () => handlers.onKick(player.id));
    row.append(info, button);
    return row;
  }

  function render() {
    const visible = isAvailable();
    if (!visible) {
      setOpen(false);
      signature = '';
      return;
    }
    const inRound = ROUND_PHASES.has(phase);
    renderDebugButton();
    if (!inRound) disarmEnd();
    $('btn-admin-end').disabled = !inRound;

    const others = room.players.filter((player) => player.id !== selfId);
    const next = JSON.stringify(others.map((p) => [p.id, p.name, p.color, p.connected]));
    if (next === signature) return;
    signature = next;
    $('admin-players').replaceChildren(...others.map(memberRow));
    $('admin-empty').hidden = others.length > 0;
  }

  return {
    // Échap : ouvre ou ferme le menu. Renvoie false quand le joueur n'est pas l'Admin.
    toggle() {
      return isOpen() ? show(false) : show(true);
    },
    // Ouvre le menu (souris libérée en jeu). Renvoie false quand il n'est pas disponible.
    open: () => show(true),
    close: () => show(false),
    setDeveloper(value) {
      developer = value;
      renderDebugButton();
    },
    setRoom(nextRoom, nextSelfId) {
      room = nextRoom;
      selfId = nextSelfId;
      render();
    },
    setPhase(nextPhase) {
      if (nextPhase === phase) return;
      phase = nextPhase;
      render();
    },
  };
}
