// Tableau des scores du tournoi, affiché tant que la touche TAB (modifiable) est maintenue.
// Il montre les points et les éliminations du salon, sans rien décider.

import { $, element, playerTag } from './dom.js';

export function createScoreboard() {
  return {
    // players : joueurs du salon ({ id, name, color, score, eliminations, connected }).
    show(players, selfId) {
      const ranked = [...players].sort(
        (a, b) => b.score - a.score || b.eliminations - a.eliminations,
      );
      const rows = ranked.map((player, index) => {
        const row = element('tr');
        if (!player.connected) row.classList.add('away');
        const rank = element('td', 'rank', String(index + 1));
        const name = element('td');
        name.append(playerTag(player, selfId));
        row.append(
          rank,
          name,
          element('td', 'num', String(player.score)),
          element('td', 'num', String(player.eliminations)),
        );
        return row;
      });
      $('scoreboard-rows').replaceChildren(...rows);
      $('scoreboard').hidden = false;
    },
    hide() {
      $('scoreboard').hidden = true;
    },
  };
}
