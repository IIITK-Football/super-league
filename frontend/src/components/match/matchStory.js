// What a match's events mean, derived only from the events already shown: the meaning of each goal, each side's
// scorers and cards, and the minute as it is written on a football page. Nothing here is stored.

const isGoal = (event) => !event.isCard && (event.kind === 'goal' || event.kind === 'own_goal');

// "45+2′" for added time, "?′" when the minute is unknown.
export const minuteText = (event) => `${event.minute ?? '?'}${event.added_minute ? `+${event.added_minute}` : ''}′`;

// The side a goal counts for: an own goal counts for the other side.
export const creditedTo = (event, home, away) => {
  const own = event.kind === 'own_goal' || event.is_own_goal;
  if (event.team_id === home) return own ? away : home;
  return own ? home : away;
};

// Tags for each goal, by event id, in the order the goals happened (events sorted by minute):
// Opener, Equaliser, or Winner once the match is over (the goal that put the winner ahead for good, which
// takes the place of the others); then Brace or Hat-trick on a player's second or third goal of the match.
export function goalTags(events, { home, away, over = false }) {
  const tags = new Map();
  const goals = events.filter(isGoal);
  let h = 0;
  let a = 0;
  let winnerGoal = null;
  const finalH = goals.filter((g) => creditedTo(g, home, away) === home).length;
  const finalA = goals.length - finalH;
  const winner = over && finalH !== finalA ? (finalH > finalA ? home : away) : null;
  const scored = new Map();
  goals.forEach((goal, i) => {
    const side = creditedTo(goal, home, away);
    const wasAhead = winner && (winner === home ? h > a : a > h);
    if (side === home) h += 1; else a += 1;
    const isAhead = winner && (winner === home ? h > a : a > h);
    if (winner && side === winner && !wasAhead && isAhead) winnerGoal = goal.id; // the last such goal wins
    const list = [];
    if (i === 0) list.push('Opener');
    else if (h === a) list.push('Equaliser');
    if (goal.kind !== 'own_goal' && !goal.is_own_goal && goal.player_id) {
      const n = (scored.get(goal.player_id) ?? 0) + 1;
      scored.set(goal.player_id, n);
      if (n === 2) list.push('Brace');
      if (n === 3) list.push('Hat-trick');
    }
    tags.set(goal.id, list);
  });
  if (winnerGoal) {
    const list = tags.get(winnerGoal).filter((t) => t !== 'Opener');
    tags.set(winnerGoal, ['Winner', ...list]);
  }
  return tags;
}

// A side's scorers, one line per player in the order they first scored: { name, minutes: ['12′', '58′'], ownGoal }.
// Own goals are listed under the side they counted for, marked as such.
export function scorersFor(events, side, { home, away }) {
  const rows = new Map();
  for (const event of events.filter(isGoal)) {
    if (creditedTo(event, home, away) !== side) continue;
    const ownGoal = event.kind === 'own_goal' || Boolean(event.is_own_goal);
    const key = `${event.player_id ?? event.playerName}:${ownGoal}`;
    const row = rows.get(key) ?? { name: event.playerName, minutes: [], ownGoal };
    row.minutes.push(minuteText(event));
    rows.set(key, row);
  }
  return [...rows.values()];
}

// Yellow and red cards shown to a side's players.
export function cardsFor(events, side) {
  const cards = events.filter((e) => e.isCard && e.team_id === side);
  return { yellow: cards.filter((e) => e.kind === 'yellow').length, red: cards.filter((e) => e.kind === 'red').length };
}
