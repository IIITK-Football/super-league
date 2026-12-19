// The league table of a season, computed in one place so that every page that shows it agrees.
export type TableTeam = { id: string; name: string; short_name?: string | null; logo_url: string | null };
export type TableMatch = { home_team_id: string | null; away_team_id: string | null; home_score: number | null; away_score: number | null; home_penalties?: number | null; away_penalties?: number | null; status: string };

export function resultMargin(match: TableMatch): number {
  const goals = (match.home_score ?? 0) - (match.away_score ?? 0);
  if (goals !== 0 || match.home_penalties == null || match.away_penalties == null) return goals;
  return match.home_penalties - match.away_penalties;
}

export type TableRow = {
  rank: number;
  teamId: string;
  teamName: string;
  logoUrl: string | null;
  shortName: string | null | undefined;
  stats: { matchesPlayed: number; won: number; drawn: number; lost: number; goalsFor: number; goalsAgainst: number; goalDifference: number; points: number };
  form: ('W' | 'D' | 'L')[];
};

// Completed and awarded (forfeited) matches count. `matches` must be in date order: the form follows it.
// Order: points, then goal difference, then goals scored.
export function leagueTable(teams: TableTeam[], matches: TableMatch[]): TableRow[] {
  const rows = new Map<string, TableRow>(teams.map((team) => [team.id, {
    rank: 0, teamId: team.id, teamName: team.name, logoUrl: team.logo_url, shortName: team.short_name,
    stats: { matchesPlayed: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0, goalDifference: 0, points: 0 },
    form: [],
  }]));
  for (const match of matches) {
    if (match.status !== 'completed' && match.status !== 'forfeited') continue;
    const home = rows.get(match.home_team_id ?? '');
    const away = rows.get(match.away_team_id ?? '');
    if (!home || !away) continue;
    const margin = resultMargin(match);
    const sides = [
      [home, match.home_score ?? 0, match.away_score ?? 0, margin],
      [away, match.away_score ?? 0, match.home_score ?? 0, -margin],
    ] as const;
    for (const [row, scored, conceded, outcome] of sides) {
      const s = row.stats;
      s.matchesPlayed += 1;
      s.goalsFor += scored;
      s.goalsAgainst += conceded;
      s.goalDifference = s.goalsFor - s.goalsAgainst;
      const result = outcome > 0 ? 'W' : outcome < 0 ? 'L' : 'D';
      if (result === 'W') { s.won += 1; s.points += 3; } else if (result === 'D') { s.drawn += 1; s.points += 1; } else s.lost += 1;
      row.form.push(result);
    }
  }
  const table = [...rows.values()].sort((a, b) => b.stats.points - a.stats.points
    || b.stats.goalDifference - a.stats.goalDifference || b.stats.goalsFor - a.stats.goalsFor);
  table.forEach((row, i) => { row.rank = i + 1; });
  return table;
}
