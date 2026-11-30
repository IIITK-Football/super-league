// The example scorer's local state. Nothing here is sent anywhere.
export const initialScorer = (match) => ({
  matchId: match?.id, minute: 1, half: '1st half', running: false, final: false, nextId: 1,
  base: { home: match?.home_score ?? 0, away: match?.away_score ?? 0 }, events: [],
});

// An event's side is the team it is credited to; goals and own goals both add to that side.
export function scoreOf({ base, events }) {
  const score = { ...base };
  for (const e of events) if (e.kind === 'goal' || e.kind === 'own_goal') score[e.side] += 1;
  return score;
}

export function applyScorerAction(state, action) {
  switch (action.type) {
    case 'add': return { ...state, nextId: state.nextId + 1, events: [...state.events, { ...action.event, id: state.nextId }] };
    case 'edit': return { ...state, events: state.events.map((e) => (e.id === action.event.id ? action.event : e)) };
    case 'remove': return { ...state, events: state.events.filter((e) => e.id !== action.id) };
    case 'clock': return { ...state, running: !state.running };
    case 'half': return { ...state, running: false, half: state.half === 'Half time' ? '2nd half' : 'Half time' };
    case 'minute': return { ...state, minute: Math.max(1, state.minute + action.delta) };
    case 'final': return { ...state, running: false, final: true };
    default: return state;
  }
}
