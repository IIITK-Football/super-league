import { shortPosition } from '../../lib/playerCard';

const ORDER = ['GK', 'CB', 'LB', 'RB', 'LWB', 'RWB', 'DEF', 'CDM', 'CM', 'CAM', 'LM', 'RM', 'MID', 'LW', 'RW', 'CF', 'ST', 'FWD'];
const rank = (player) => {
  const at = ORDER.indexOf(shortPosition(player.position));
  return at >= 0 ? at : ORDER.length + (shortPosition(player.position) ? 0 : 1);
};

// The squad in playing order, goalkeepers first; players without a position come last, by name.
export const squadOrder = (players) => [...players].sort((a, b) => rank(a) - rank(b) || (a.name || '').localeCompare(b.name || ''));
