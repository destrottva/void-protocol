// Menu rapide de l'Admin pendant une partie : forcer la fin de la manche, renvoyer tout le
// monde au lobby, exclure un joueur. Le bouton n'apparaît qu'à l'Admin et le serveur vérifie
// chaque demande. Dans le lobby, ces commandes sont directement à l'écran.

import { $, confirmable, element, playerTag } from './dom.js';

const PARTY_PHASES = new Set(['rules', 'countdown', 'playing', 'scores', 'podium']);
const ROUND_PHASES = new Set(['countdown', 'playing']);

// handlers : onForceEnd, onReturnToLobby, onKick(id).
export function createAdminMenu(handlers) {
  let room = null;
  let selfId = null;
  let phase = '';
  let signature = '';

  const isOpen = () => !$('admin-menu').hidden;
  const setOpen = (open) => {
    $('admin-menu').hidden = !open;
    $('btn-admin').setAttribute('aria-expanded', String(open));
  };

  const disarmEnd = confirmable($('btn-admin-end'), 'Confirmer la fin ?', handlers.onForceEnd);
  const disarmLobby = confirmable(
    $('btn-admin-lobby'),
    'Confirmer le retour ?',
    handlers.onReturnToLobby,
  );

  $('btn-admin').addEventListener('click', () => {
    disarmEnd();
    disarmLobby();
    setOpen(!isOpen());
  });
  $('btn-admin-close').addEventListener('click', () => setOpen(false));
  window.addEventListener('keydown', (event) => {
    if (event.code === 'Escape') setOpen(false);
  });
  // Un clic ailleurs referme le menu.
  window.addEventListener('mousedown', (event) => {
    if (!event.target.closest?.('#admin-menu, #btn-admin')) setOpen(false);
  });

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
    const visible = room !== null && room.adminId === selfId && PARTY_PHASES.has(phase);
    $('btn-admin').hidden = !visible;
    if (!visible) {
      setOpen(false);
      signature = '';
      return;
    }
    const inRound = ROUND_PHASES.has(phase);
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
