import { dayLabel } from './matchDays';

// Live matches first; else the next day with matches to play; else the most recent day with results.
export function nowMatches(matches) {
  const sorted = [...(matches ?? [])].sort((a, b) => new Date(a.date) - new Date(b.date));
  const live = sorted.filter((m) => m.status === 'live');
  if (live.length) return { kind: 'live', matches: live };
  const sameDay = (list, first) => list.filter((m) => dayLabel(m.date) === dayLabel(first.date));
  const upcoming = sorted.filter((m) => m.status === 'scheduled' || m.status === 'upcoming');
  if (upcoming.length) return { kind: 'next', matches: sameDay(upcoming, upcoming[0]) };
  const done = sorted.filter((m) => m.status === 'completed' || m.status === 'forfeited');
  if (done.length) return { kind: 'latest', matches: sameDay(done, done.at(-1)) };
  return { kind: null, matches: [] };
}
