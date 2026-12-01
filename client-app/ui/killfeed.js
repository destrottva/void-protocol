// Fil des événements d'une manche, en haut à droite : éliminations, chutes et évasions.

import { $, element } from './dom.js';

const LIFETIME_MS = 6000;
const MAX_ENTRIES = 5;

function name(player) {
  const node = element('b', '', player?.name ?? 'Un pilote');
  if (player?.color) node.style.setProperty('--player', player.color);
  return node;
}

// Fragments affichés pour un événement ; les tournures évitent tout accord de genre.
function describe({ victim, killer, cause, self }) {
  if (cause === 'escaped') return [name(victim), ' a atteint la sortie'];
  if (cause === 'disconnect') return [name(victim), ' a quitté la partie'];
  if (killer) {
    const parts = [name(killer), ' a éliminé ', name(victim)];
    if (cause === 'headshot') parts.push(element('em', 'tag headshot', '(Headshot)'));
    if (cause === 'fall') parts.push(element('em', 'tag', '(Chute)'));
    if (cause === 'explosion') parts.push(element('em', 'tag', '(Explosion)'));
    if (cause === 'laser') parts.push(element('em', 'tag', '(Laser)'));
    if (cause === 'radiation') parts.push(element('em', 'tag', '(Radiations)'));
    if (cause === 'plasma') parts.push(element('em', 'tag', '(Ruée plasma)'));
    if (cause === 'sentinel') parts.push(element('em', 'tag', '(Sentinelle)'));
    if (cause === 'meteor') parts.push(element('em', 'tag', '(Météore)'));
    return parts;
  }
  if (cause === 'fall') return [name(victim), ' a chuté dans le vide'];
  if (cause === 'explosion') return [name(victim), ' a été pulvérisé par le noyau'];
  if (cause === 'laser') return [name(victim), ' a été découpé par les lasers'];
  if (cause === 'radiation') return [name(victim), ' a succombé aux radiations'];
  if (cause === 'plasma') return [name(victim), ' a été foudroyé par le plasma'];
  if (cause === 'sentinel') return [name(victim), ' a été abattu par la Sentinelle'];
  if (cause === 'meteor') return [name(victim), ' a été écrasé par un météore'];
  return [name(victim), self ? ' : vous êtes hors jeu' : ' est hors jeu'];
}

export function createKillfeed() {
  return {
    // entry : { victim, killer, cause, self, involved } ; victim et killer sont des joueurs
    // du salon ({ name, color }), involved signale que le joueur local est concerné.
    add(entry) {
      const line = element('li', entry.involved ? 'involved' : '');
      line.classList.toggle('headshot', entry.cause === 'headshot');
      line.classList.toggle('saved', entry.cause === 'escaped');
      line.append(...describe(entry));
      const feed = $('killfeed');
      feed.append(line);
      while (feed.children.length > MAX_ENTRIES) feed.firstElementChild.remove();
      setTimeout(() => line.remove(), LIFETIME_MS);
    },
    clear() {
      $('killfeed').replaceChildren();
    },
  };
}
