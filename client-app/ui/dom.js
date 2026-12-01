// Outils DOM communs aux écrans. Les textes venant du réseau sont toujours insérés avec
// textContent.

const SVG_NS = 'http://www.w3.org/2000/svg';
// Durée pendant laquelle un bouton armé attend sa confirmation.
const CONFIRM_MS = 3000;

// Icônes dessinées dans une grille de 24×24.
const ICONS = Object.freeze({
  crown: 'M3 8l4.5 3.5L12 5l4.5 6.5L21 8l-2 10H5L3 8zm2.5 11.5h13V21h-13z',
  shield: 'M12 2 4 5v6c0 5 3.400 9.400 8 11 4.600-1.600 8-6 8-11V5l-8-3z',
  close: 'M6.400 5 12 10.600 17.600 5 19 6.400 13.400 12 19 17.600 17.600 19 12 13.400 6.400 19 5 17.600 10.600 12 5 6.400z',
  bot: 'M11 2h2v3h5a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5V2zM8 10v3h3v-3H8zm5 0v3h3v-3h-3zm-5 6v1.500h8V16H8zM1 10h2v6H1v-6zm20 0h2v6h-2v-6z',
  grid: 'M3 3h5v5H3V3zm6.500 0h5v5h-5V3zM16 3h5v5h-5V3zM3 9.500h5v5H3v-5zm13 0h5v5h-5v-5zM3 16h5v5H3v-5zm6.500 0h5v5h-5v-5zM16 16h5v5h-5v-5z',
  orb: 'M15.5 9.5a6 6 0 1 1 0 12 6 6 0 0 1 0-12zM2 3.4 3.4 2l8 8L10 11.4 2 3.4zm7-.8L10.6 2l3.8 6-1.7 1L9 2.600zM2 10.6 2.600 9l6.4 3.7-1 1.7-6-3.8z',
  target: 'M11 2h2v2.060A8 8 0 0 1 19.940 11H22v2h-2.060A8 8 0 0 1 13 19.940V22h-2v-2.060A8 8 0 0 1 4.060 13H2v-2h2.060A8 8 0 0 1 11 4.060V2zm1 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12zm0 3.500a2.500 2.500 0 1 1 0 5 2.500 2.500 0 0 1 0-5z',
  bomb: 'M10 7a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM15 3h2v2h2v2h-3.500l-1.500 1.500-1.400-1.400L14 5V3z',
  laser: 'M11 2h2v20h-2V2zM4 6h2v12H4V6zm14 0h2v12h-2V6z',
  ghost: 'M12 2a7 7 0 0 0-7 7v13l2.330-2 2.340 2 2.330-2 2.340 2 2.330-2L19 22V9a7 7 0 0 0-7-7zM9 8.500a1.500 1.500 0 1 1 0 3 1.500 1.500 0 0 1 0-3zm6 0a1.500 1.500 0 1 1 0 3 1.500 1.500 0 0 1 0-3z',
  eye: 'M12 5C6.500 5 2.700 9 1 12c1.700 3 5.500 7 11 7s9.300-4 11-7c-1.700-3-5.500-7-11-7zm0 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8zm0 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  gravity: 'M11 2h2v7l3-3 1.400 1.400L12 12.800 6.600 7.400 8 6l3 3V2zM4 15h16v2H4v-2zm3 4h10v2H7v-2z',
  meteor: 'M20 2a2 2 0 0 1 0 4l-6.500 3.500 3 3L13 19a5 5 0 1 1-8-6l4-3.500 3-3L20 2zM3 18l-1 4 4-1-3-3z',
  radiation: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 3a7 7 0 1 1 0 14 7 7 0 0 1 0-14zm0 4a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
});

// Admin du salon courant : les pseudos affichés portent son badge.
let adminId = null;

export const $ = (id) => document.getElementById(id);

export function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function icon(name) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', `icon icon-${name}`);
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}

function updateAdminBadge(tag) {
  tag.querySelector('.badge.admin')?.remove();
  if (!tag.dataset.id || tag.dataset.id !== adminId) return;
  const badge = element('small', 'badge admin');
  badge.title = 'Admin du salon';
  badge.append(icon('crown'), element('span', '', 'Admin'));
  tag.querySelector('.player-name').after(badge);
}

// Pseudo d'un joueur : pastille à sa couleur, couronne s'il est Admin, mention « vous ».
export function playerTag(player, selfId) {
  const tag = element('span', 'player-tag');
  tag.style.setProperty('--player', player.color);
  if (player.id) tag.dataset.id = player.id;
  tag.append(element('i', 'swatch'), element('span', 'player-name', player.name));
  if (player.id && player.id === selfId) tag.append(element('small', 'badge', 'vous'));
  updateAdminBadge(tag);
  return tag;
}

// Le rôle peut changer pendant qu'un tableau est affiché : les badges suivent.
export function setAdminId(id) {
  if (id === adminId) return;
  adminId = id;
  for (const tag of document.querySelectorAll('.player-tag')) updateAdminBadge(tag);
}

// Bouton à deux clics pour une action sans retour : le premier l'arme et affiche la demande
// de confirmation, le second agit. Renvoie la fonction qui le désarme.
export function confirmable(button, confirmLabel, action) {
  let timeout = null;
  let content = null;

  function disarm() {
    if (timeout === null) return;
    clearTimeout(timeout);
    timeout = null;
    button.classList.remove('armed');
    button.replaceChildren(...content);
  }

  button.addEventListener('click', () => {
    if (timeout !== null) {
      disarm();
      action();
      return;
    }
    content = [...button.childNodes];
    button.classList.add('armed');
    button.replaceChildren(confirmLabel);
    timeout = setTimeout(disarm, CONFIRM_MS);
  });
  return disarm;
}
