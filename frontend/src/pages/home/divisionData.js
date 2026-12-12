// Turns the public endpoints' answers into the design system's shapes.
import { pickClock } from '../../lib/matchClock';

export function teamIndex(teams, standings) {
  teams = Array.isArray(teams) ? teams : [];
  standings = Array.isArray(standings) ? standings : [];
  const short = new Map(standings.map((r) => [r.teamId, r.shortName]));
  const list = teams.map((t) => ({ id: t.id, name: t.name, logoUrl: t.logo_url, color: t.team_color, shortName: short.get(t.id) || t.short_name || null }));
  return { byId: new Map(list.map((t) => [t.id, t])), byName: new Map(list.map((t) => [t.name, t])) };
}

// matches: the standings endpoint's rows. The live minute comes from the dashboard, which reports the one live match.
export function shapeMatches(matches = [], clubs, liveMatch) {
  const team = (id, joined) => {
    const row = (Array.isArray(joined) ? joined[0] : joined) || {};
    return clubs.byId.get(id) ?? { id, name: row.name || 'TBD', shortName: row.short_name || null, logoUrl: row.logo_url };
  };
  return (matches ?? []).map((m) => {
    const home = team(m.home_team_id, m.home);
    const away = team(m.away_team_id, m.away);
    const live = m.status === 'live' && liveMatch?.status === 'live' && liveMatch.homeTeam === home.name && liveMatch.awayTeam === away.name;
    return {
      id: m.id, date: m.date, status: m.status === 'forfeited' ? 'completed' : m.status,
      homeScore: m.home_score ?? 0, awayScore: m.away_score ?? 0, minute: live ? liveMatch.minute : (m.status === 'live' ? m.minute ?? null : null), home, away,
      homePenalties: m.home_penalties, awayPenalties: m.away_penalties,
      clock: m.status === 'live' ? (pickClock(m) ?? (live ? liveMatch.clock ?? null : null)) : null,
    };
  });
}

// A yellow counts one point and a red three; the fewest points come first.
export function fairPlay(teamIds, cards) {
  const rows = new Map(teamIds.map((id) => [id, { teamId: id, yellow: 0, red: 0 }]));
  for (const card of cards) {
    const row = rows.get(card.team_id);
    if (row && (card.kind === 'yellow' || card.kind === 'red')) row[card.kind] += 1;
  }
  return [...rows.values()].map((r) => ({ ...r, points: r.yellow + r.red * 3 })).sort((a, b) => a.points - b.points);
}
