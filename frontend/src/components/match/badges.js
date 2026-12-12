// What each player did in a match, as the badges pinned on their chip (SL-124): goals, an own goal, cards, a missed
// penalty, and coming off or on with the minute. A substitution names the player going off (player_id) and the one
// coming on (assist_player_id). Shoot-out kicks and half time are not a player's match events.
import { minuteText } from './matchStory';

export function badgesByPlayer(events) {
  const out = new Map();
  const add = (id, badge) => { if (id) out.set(id, [...(out.get(id) ?? []), badge]); };
  for (const e of events ?? []) {
    const minute = minuteText(e);
    if (e.kind === 'goal' || e.kind === 'own_goal' || e.kind === 'yellow' || e.kind === 'red') add(e.player_id, { kind: e.kind, minute });
    else if (e.kind === 'penalty_miss') add(e.player_id, { kind: 'miss', minute });
    else if (e.kind === 'sub') { add(e.player_id, { kind: 'off', minute }); add(e.assist_player_id, { kind: 'on', minute }); }
  }
  return out;
}

// A side's rating: the average overall of its XI, among those that have one; null when none does.
export function xiRating(players) {
  const rated = (players ?? []).map((p) => p?.overall_rating).filter((r) => Number.isFinite(r));
  return rated.length ? Math.round(rated.reduce((a, b) => a + b, 0) / rated.length) : null;
}
