// Pool (group) tables and the best Nth-placed teams across pools. Pure and computed on read, like the rest of the competition.
//
// * A pool is ordered by an ordered list of tie-breakers. Head-to-head criteria look only at matches between the teams still
//   tied, and when they split a tie the smaller group starts over from the first head-to-head criterion (FIFA's method).
//   What nothing separates is settled by lots: the dictator's order, or else it is flagged (needsLots) and ordered by name.
// * The best Nth-placed teams (say the two best runners-up) are compared across pools. Pools of different sizes are compared
//   either without the results against the teams the smallest pool does not have (the default) or by per-game averages.
import { leagueTable, resultMargin, type TableMatch, type TableRow, type TableTeam } from './standings';

export type Tiebreaker = 'points' | 'goal_diff' | 'goals_for' | 'wins' | 'h2h_points' | 'h2h_goal_diff' | 'h2h_goals_for' | 'lots';
export const TIEBREAKERS: Tiebreaker[] = ['points', 'goal_diff', 'goals_for', 'wins', 'h2h_points', 'h2h_goal_diff', 'h2h_goals_for', 'lots'];

export type PoolRules = {
  tiebreakers: Tiebreaker[];
  points: { win: number; draw: number; loss: number };
  advance_per_group: number;
  uneven: 'discard_vs_last' | 'per_game';
};
export const DEFAULT_POOL_RULES: PoolRules = {
  tiebreakers: ['points', 'goal_diff', 'goals_for', 'h2h_points', 'h2h_goal_diff', 'h2h_goals_for', 'lots'],
  points: { win: 3, draw: 1, loss: 0 },
  advance_per_group: 1,
  uneven: 'discard_vs_last',
};

export type PoolRow = TableRow & { needsLots: boolean; manual: boolean; lotGroup?: string };
export type PoolInput = { code: string; teams: TableTeam[]; matches: TableMatch[]; override?: string[] };
export type BestConfig = { rank: number; count: number };
export type BestRow = PoolRow & { group: string; place: number; qualifies: boolean; seedPending: boolean };

const finished = (m: TableMatch) => m.status === 'completed' || m.status === 'forfeited';
const isH2h = (c: Tiebreaker) => c.startsWith('h2h_');

// Cleans what the database stores into rules the code can trust.
export function normalizeRules(raw: unknown): PoolRules {
  const source = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<PoolRules>;
  const list = Array.isArray(source.tiebreakers) ? source.tiebreakers.filter((c): c is Tiebreaker => TIEBREAKERS.includes(c as Tiebreaker)) : [];
  const points = source.points ?? DEFAULT_POOL_RULES.points;
  return {
    tiebreakers: list.length ? [...new Set(list)] : DEFAULT_POOL_RULES.tiebreakers,
    points: { win: Number(points.win ?? 3), draw: Number(points.draw ?? 1), loss: Number(points.loss ?? 0) },
    advance_per_group: Math.max(1, Number(source.advance_per_group ?? 1)),
    uneven: source.uneven === 'per_game' ? 'per_game' : 'discard_vs_last',
  };
}

function withPoints(rows: TableRow[], rules: PoolRules): TableRow[] {
  return rows.map((row) => ({
    ...row,
    stats: { ...row.stats, points: row.stats.won * rules.points.win + row.stats.drawn * rules.points.draw + row.stats.lost * rules.points.loss },
  }));
}

// Points, goal difference and goals scored in the matches played between the given teams only.
function miniStats(ids: string[], matches: TableMatch[], rules: PoolRules) {
  const set = new Set(ids);
  const out = new Map(ids.map((id) => [id, { points: 0, gd: 0, gf: 0 }]));
  for (const m of matches) {
    if (!finished(m) || !m.home_team_id || !m.away_team_id || !set.has(m.home_team_id) || !set.has(m.away_team_id)) continue;
    const home = m.home_score ?? 0;
    const away = m.away_score ?? 0;
    const h = out.get(m.home_team_id)!;
    const a = out.get(m.away_team_id)!;
    h.gf += home; a.gf += away; h.gd += home - away; a.gd += away - home;
    const margin = resultMargin(m);
    if (margin > 0) { h.points += rules.points.win; a.points += rules.points.loss; }
    else if (margin < 0) { a.points += rules.points.win; h.points += rules.points.loss; }
    else { h.points += rules.points.draw; a.points += rules.points.draw; }
  }
  return out;
}

export function poolTable(teams: TableTeam[], matches: TableMatch[], rules: PoolRules, override?: string[]): PoolRow[] {
  const base = withPoints(leagueTable(teams, matches), rules);
  const rowById = new Map(base.map((row) => [row.teamId, row]));
  const unresolved = new Map<string, string>();

  const value = (criterion: Tiebreaker, id: string, mini: Map<string, { points: number; gd: number; gf: number }>) => {
    const s = rowById.get(id)!.stats;
    switch (criterion) {
      case 'points': return s.points;
      case 'goal_diff': return s.goalDifference;
      case 'goals_for': return s.goalsFor;
      case 'wins': return s.won;
      case 'h2h_points': return mini.get(id)!.points;
      case 'h2h_goal_diff': return mini.get(id)!.gd;
      case 'h2h_goals_for': return mini.get(id)!.gf;
      default: return 0;
    }
  };

  const criteria = rules.tiebreakers.filter((c) => c !== 'lots');
  const firstH2h = Math.max(0, criteria.findIndex(isH2h));
  const resolve = (group: string[], start: number): string[] => {
    if (group.length <= 1) return group;
    const mini = miniStats(group, matches, rules);
    for (let i = start; i < criteria.length; i++) {
      const criterion = criteria[i];
      const scores = new Map(group.map((id) => [id, value(criterion, id, mini)]));
      const levels = [...new Set(scores.values())].sort((a, b) => b - a);
      if (levels.length === 1) continue;
      return levels.flatMap((level) => resolve(group.filter((id) => scores.get(id) === level), isH2h(criterion) ? firstH2h : i + 1));
    }
    group.forEach((id) => unresolved.set(id, group[0]));
    return [...group].sort((a, b) => rowById.get(a)!.teamName.localeCompare(rowById.get(b)!.teamName));
  };

  let order = resolve(base.map((row) => row.teamId), 0);
  const overridden = new Set((override ?? []).filter((id) => rowById.has(id)));
  if (overridden.size) {
    const listed = (override ?? []).filter((id, i, all) => rowById.has(id) && all.indexOf(id) === i);
    order = [...listed, ...order.filter((id) => !overridden.has(id))];
  }
  return order.map((id, i) => ({
    ...rowById.get(id)!, rank: i + 1,
    needsLots: unresolved.has(id) && !overridden.has(id),
    manual: overridden.size > 0,
    lotGroup: overridden.has(id) ? undefined : unresolved.get(id),
  }));
}

const perGame = (value: number, played: number) => (played ? value / played : 0);

// The team placed `config.rank` in every pool, ranked against each other. The first `config.count` qualify.
export function bestPlaced(pools: PoolInput[], rules: PoolRules, config: BestConfig, override?: string[]): { rows: BestRow[]; needsLots: boolean } {
  const tables = pools.map((pool) => ({ pool, rows: poolTable(pool.teams, pool.matches, rules, pool.override) }));
  const eligible = tables.filter((t) => t.rows.length >= config.rank);
  const smallest = Math.min(...eligible.map(({ rows }) => rows.length));
  const candidates = eligible.map(({ pool, rows }) => {
    const row = rows[config.rank - 1];
    let adjusted = row;
    let poolPending = row.needsLots;
    if (rules.uneven === 'discard_vs_last' && pool.teams.length > smallest) {
      const cutoffTie = rows[smallest - 1].lotGroup;
      poolPending ||= cutoffTie !== undefined && cutoffTie === rows[smallest].lotGroup;
      const dropped = new Set(rows.slice(smallest).map((r) => r.teamId));
      const kept = pool.matches.filter((m) => !dropped.has(m.home_team_id ?? '') && !dropped.has(m.away_team_id ?? ''));
      const own = withPoints(leagueTable(pool.teams, kept), rules).find((r) => r.teamId === row.teamId);
      if (own) adjusted = { ...row, stats: own.stats, form: own.form };
    }
    return { code: pool.code, row: adjusted, poolPending };
  });

  const criteria = rules.tiebreakers.filter((criterion) => !isH2h(criterion) && criterion !== 'lots');
  const key = (c: { row: PoolRow }) => {
    const s = c.row.stats;
    const stats = { points: s.points, goal_diff: s.goalDifference, goals_for: s.goalsFor, wins: s.won };
    return criteria.map((criterion) => {
      const value = stats[criterion as keyof typeof stats];
      return rules.uneven === 'per_game' ? perGame(value, s.matchesPlayed) : value;
    });
  };
  const compare = (a: { row: PoolRow }, b: { row: PoolRow }) => {
    const played = Number(b.row.stats.matchesPlayed > 0) - Number(a.row.stats.matchesPlayed > 0);
    if (played) return played;
    const ka = key(a); const kb = key(b);
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return kb[i] - ka[i];
    return 0;
  };
  const sorted = [...candidates].sort((a, b) => compare(a, b) || a.row.teamName.localeCompare(b.row.teamName));

  const listed = (override ?? []).filter((id, i, all) => sorted.some((c) => c.row.teamId === id) && all.indexOf(id) === i);
  const unlisted = sorted.filter((c) => !listed.includes(c.row.teamId));
  const unresolved = new Set<string>();
  const seeds = new Set<string>();
  for (let start = 0; start < unlisted.length;) {
    let end = start + 1;
    while (end < unlisted.length && compare(unlisted[start], unlisted[end]) === 0) end++;
    if (end - start > 1) {
      for (const { row } of unlisted.slice(start, end)) {
        seeds.add(row.teamId);
        if (listed.length + start < config.count && listed.length + end > config.count) unresolved.add(row.teamId);
      }
    }
    start = end;
  }
  const ordered = listed.length
    ? [...listed.map((id) => sorted.find((c) => c.row.teamId === id)!), ...unlisted]
    : sorted;
  const poolPending = candidates.some((c) => c.poolPending);
  const rows = ordered.map((c, i): BestRow => ({
    ...c.row, group: c.code, rank: i + 1, place: i + 1,
    qualifies: i < config.count && !poolPending && !unresolved.has(c.row.teamId),
    needsLots: poolPending || unresolved.has(c.row.teamId),
    seedPending: poolPending || seeds.has(c.row.teamId) || c.row.stats.matchesPlayed === 0,
    manual: listed.length > 0,
  }));
  return { rows, needsLots: poolPending || unresolved.size > 0 };
}
