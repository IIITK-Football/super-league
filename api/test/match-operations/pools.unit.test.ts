// Group: match-operations. Pool (group) tables with an ordered tie-break list, head-to-head, manual order, the best Nth-placed
// teams across pools, and pools feeding a knockout bracket.
import { describe, expect, it } from 'vitest';
import { leagueTable } from '../../src/lib/standings';
import { bestPlaced, DEFAULT_POOL_RULES, poolTable, type PoolRules } from '../../src/lib/pools';
import { resolveCompetition, type CompetitionMatch, type SlotRow, type StageRow } from '../../src/lib/competition';

const team = (id: string) => ({ id, name: `Team ${id}`, logo_url: null });
const done = (id: string, home: string, away: string, hs: number, as: number, extra: Partial<CompetitionMatch> = {}): CompetitionMatch =>
  ({ id, home_team_id: home, away_team_id: away, home_score: hs, away_score: as, status: 'completed', date: `2026-01-01`, stage_id: 'pools', ...extra });
const ids = (rows: { teamId: string }[]) => rows.map((r) => r.teamId);

describe('a pool table', () => {
  const teams = ['A', 'B', 'C', 'D'].map(team);

  it.each([[5, 4, 'A'], [4, 5, 'B']] as const)('counts a %i–%i shootout as a win for %s', (home, away, winner) => {
    const match = done('1', 'A', 'B', 1, 1, { home_penalties: home, away_penalties: away });
    const clubs = teams.slice(0, 2);
    const rows = leagueTable(clubs, [match, { ...match, status: 'live' }]);
    expect(rows.map(({ teamId, form, stats }) => [teamId, form, stats.points, stats.goalsFor, stats.goalsAgainst]))
      .toEqual([[winner, ['W'], 3, 1, 1], [winner === 'A' ? 'B' : 'A', ['L'], 0, 1, 1]]);
    const rules = { ...DEFAULT_POOL_RULES, points: { win: 4, draw: 2, loss: 1 } };
    expect(poolTable(clubs, [match], rules).map((club) => club.stats.points)).toEqual([4, 1]);
    expect(leagueTable(clubs, [done('2', 'A', 'B', 1, 1)]).map((club) => club.stats.points)).toEqual([1, 1]);
  });

  it('orders by points, then goal difference, then goals scored', () => {
    const matches = [done('1', 'A', 'B', 2, 0), done('2', 'C', 'D', 3, 0), done('3', 'A', 'C', 0, 0), done('4', 'B', 'D', 1, 0)];
    // A 4 pts GD+2, C 4 pts GD+3, B 3 pts, D 0
    expect(ids(poolTable(teams, matches, DEFAULT_POOL_RULES))).toEqual(['C', 'A', 'B', 'D']);
  });

  it('breaks a level pair on head-to-head before lots', () => {
    // A and B are level on points, goal difference and goals scored; A beat B. C wins the pool, D is last.
    const matches = [done('1', 'A', 'B', 1, 0), done('2', 'A', 'C', 0, 1), done('3', 'A', 'D', 0, 0),
      done('4', 'B', 'C', 1, 0), done('5', 'B', 'D', 0, 0), done('6', 'C', 'D', 3, 0)];
    const table = poolTable(teams, matches, DEFAULT_POOL_RULES);
    const a = table.find((r) => r.teamId === 'A')!;
    const b = table.find((r) => r.teamId === 'B')!;
    expect([a.stats.points, a.stats.goalDifference, a.stats.goalsFor]).toEqual([b.stats.points, b.stats.goalDifference, b.stats.goalsFor]);
    expect(ids(table)).toEqual(['C', 'A', 'B', 'D']);
    expect(table.every((r) => !r.needsLots)).toBe(true);
  });

  it('resolves a three-way tie with a mini table of the tied teams only, then starts again for what is left', () => {
    // A, B, C each beat one and lose to one (a cycle), with D beaten by everyone equally.
    const matches = [done('1', 'A', 'B', 3, 0), done('2', 'B', 'C', 1, 0), done('3', 'C', 'A', 1, 0),
      done('4', 'A', 'D', 1, 0), done('5', 'B', 'D', 1, 0), done('6', 'C', 'D', 1, 0)];
    const table = poolTable(teams, matches, { ...DEFAULT_POOL_RULES, tiebreakers: ['points', 'h2h_points', 'h2h_goal_diff', 'h2h_goals_for', 'lots'] });
    // Everyone has 6 points. Within the cycle: A +2, B -1... A has GD +2 (3-0, 0-1), B GD -2 (0-3, 1-0), C GD +0... A first.
    expect(ids(table).slice(0, 3)).toEqual(['A', 'C', 'B']);
    expect(table[3].teamId).toBe('D');
  });

  it('flags lots when nothing separates teams, and the dictator order settles it', () => {
    const matches = [done('1', 'A', 'B', 1, 1), done('2', 'C', 'D', 0, 0), done('3', 'A', 'C', 0, 0), done('4', 'B', 'D', 0, 0), done('5', 'A', 'D', 0, 0), done('6', 'B', 'C', 0, 0)];
    const plain = poolTable(teams, matches, DEFAULT_POOL_RULES);
    expect(plain.filter((r) => r.needsLots)).toHaveLength(4); // A and B level on everything, and C and D
    const by = poolTable(teams, matches, DEFAULT_POOL_RULES, ['B', 'A', 'C', 'D']);
    expect(ids(by)).toEqual(['B', 'A', 'C', 'D']);
    expect(by.some((r) => r.needsLots)).toBe(false);
    expect(by.every((r) => r.manual)).toBe(true);
  });

  it('follows a different tie-break order and different points', () => {
    const matches = [done('1', 'A', 'B', 1, 0), done('2', 'B', 'C', 5, 0), done('3', 'C', 'A', 0, 0)];
    const rules: PoolRules = { ...DEFAULT_POOL_RULES, points: { win: 2, draw: 1, loss: 0 }, tiebreakers: ['points', 'wins', 'goal_diff', 'lots'] };
    const table = poolTable(['A', 'B', 'C'].map(team), matches, rules);
    expect(table.find((r) => r.teamId === 'A')!.stats.points).toBe(3);
    expect(table.find((r) => r.teamId === 'B')!.stats.points).toBe(2);
    expect(ids(table)[0]).toBe('A');
  });

  it('ignores unfinished matches', () => {
    const matches = [done('1', 'A', 'B', 1, 0), done('2', 'C', 'D', 9, 0, { status: 'scheduled' })];
    const table = poolTable(teams, matches, DEFAULT_POOL_RULES);
    expect(table.find((r) => r.teamId === 'C')!.stats.matchesPlayed).toBe(0);
  });
});

// Six pools of four: in pool k the winner wins all three, the runner-up beats the third by k goals.
const pool = (code: string, k: number) => {
  const t = (n: number) => `${code}${n}`;
  const m = (n: number, a: number, b: number, hs: number, as: number) => done(`${code}${n}`, t(a), t(b), hs, as);
  return [m(1, 1, 2, 1, 0), m(2, 1, 3, 1, 0), m(3, 1, 4, 1, 0), m(4, 2, 3, k, 0), m(5, 2, 4, 1, 0), m(6, 3, 4, 1, 0)];
};
const codes = ['A', 'B', 'C', 'D', 'E', 'F'];
const poolTeams = (code: string) => [1, 2, 3, 4].map((n) => team(`${code}${n}`));
const allMatches = codes.flatMap((code, i) => pool(code, i + 1));
const groups = codes.map((code) => ({ code, teams: poolTeams(code), matches: pool(code, codes.indexOf(code) + 1) }));

describe('the best placed teams across pools', () => {
  it('ranks the runners-up and marks the two best as qualifying', () => {
    const result = bestPlaced(groups, DEFAULT_POOL_RULES, { rank: 2, count: 2 });
    expect(result.rows.map((r) => r.teamId)).toEqual(['F2', 'E2', 'D2', 'C2', 'B2', 'A2']);
    expect(result.rows.map((r) => r.qualifies)).toEqual([true, true, false, false, false, false]);
    expect(result.needsLots).toBe(false);
  });

  it('uses the configured comparable criteria and leaves unseparated bracket seeds pending', () => {
    const result = bestPlaced(groups, { ...DEFAULT_POOL_RULES,
      points: { win: 5, draw: 2, loss: 1 }, tiebreakers: ['points', 'h2h_points', 'lots'],
    }, { rank: 2, count: 2 });
    expect(result.rows.every((row) => row.stats.points === 11 && row.seedPending && !row.qualifies)).toBe(true);
    const ordered = bestPlaced(groups, { ...DEFAULT_POOL_RULES, tiebreakers: ['points', 'h2h_points', 'lots'] },
      { rank: 2, count: 2 }, ['F2', 'D2']);
    expect(ordered.rows.slice(0, 2).map((row) => [row.teamId, row.seedPending])).toEqual([['F2', false], ['D2', false]]);
  });

  it('flags lots when runners-up are level on everything and a hand order settles it', () => {
    const level = codes.map((code) => ({ code, teams: poolTeams(code), matches: pool(code, 1) }));
    const plain = bestPlaced(level, DEFAULT_POOL_RULES, { rank: 2, count: 2 });
    expect(plain.needsLots).toBe(true);
    const by = bestPlaced(level, DEFAULT_POOL_RULES, { rank: 2, count: 2 }, ['C2', 'A2', 'B2', 'D2', 'E2', 'F2']);
    expect(by.rows.slice(0, 2).map((r) => r.teamId)).toEqual(['C2', 'A2']);
    expect(by.needsLots).toBe(false);
  });

  it('compares pools of different sizes by discarding results against the teams the smallest pool lacks', () => {
    const three = { code: 'X', teams: ['X1', 'X2', 'X3'].map(team), matches: [done('x1', 'X1', 'X2', 1, 0), done('x2', 'X1', 'X3', 1, 0), done('x3', 'X2', 'X3', 1, 0)] };
    const four = { code: 'Y', teams: poolTeams('Y'), matches: [
      done('y1', 'Y1', 'Y2', 1, 0), done('y2', 'Y1', 'Y3', 1, 0), done('y3', 'Y1', 'Y4', 1, 0),
      done('y4', 'Y2', 'Y3', 1, 0), done('y5', 'Y2', 'Y4', 5, 0), done('y6', 'Y3', 'Y4', 1, 0)] };
    const discard = bestPlaced([three, four], DEFAULT_POOL_RULES, { rank: 2, count: 1 });
    // Y2's 5-0 win over last-placed Y4 does not count, so Y2 and X2 are level on 3 points and goals.
    expect(discard.rows.find((r) => r.teamId === 'Y2')!.stats.matchesPlayed).toBe(2);
    expect(discard.rows.find((r) => r.teamId === 'Y2')!.stats.goalDifference).toBe(0);
    const perGame = bestPlaced([three, four], { ...DEFAULT_POOL_RULES, uneven: 'per_game' }, { rank: 2, count: 1 });
    expect(perGame.rows[0].teamId).toBe('Y2'); // 6 pts in 3 games with a big win beats 3 pts in 2 games
  });
});

describe('pools feeding a knockout bracket', () => {
  const stages: StageRow[] = [
    { id: 'pools', kind: 'groups', name: 'Pools', sort_order: 1, advance_top_n: null,
      rules: { ...DEFAULT_POOL_RULES, advance_per_group: 1 },
      groups: codes.map((code, i) => ({ id: `g${code}`, code, name: `Pool ${code}`, sort_order: i + 1, team_ids: poolTeams(code).map((t) => t.id) })) },
    { id: 'ko', kind: 'knockout', name: 'Knockout', sort_order: 2, advance_top_n: null },
  ];
  const group = (code: string, rank: number) => ({ kind: 'group' as const, stage: 'pools', group: code, rank });
  const best = (place: number) => ({ kind: 'best' as const, stage: 'pools', rank: 2, place });
  const slot = (code: string, position: number, home: SlotRow['home_source'], away: SlotRow['away_source']): SlotRow =>
    ({ id: `slot-${code}`, stage_id: 'ko', code, round_label: 'Quarter-finals', round_order: 1, position, match_id: null, home_source: home, away_source: away, manual: false, decision: null, decided_at: null });
  // The tournament's fixed table: six pool winners and the two best runners-up.
  const slots = [slot('QF1', 1, group('A', 1), best(2)), slot('QF2', 2, group('B', 1), group('C', 1)),
    slot('QF3', 3, group('D', 1), best(1)), slot('QF4', 4, group('E', 1), group('F', 1))];
  const teams = codes.flatMap(poolTeams);

  it('fills the quarter-finals from the pool winners and the two best runners-up once every pool is done', () => {
    const competition = resolveCompetition({ format: 'league_knockout', stages, slots, matches: allMatches, teams });
    const poolStage = competition.stages[0];
    expect(poolStage.kind).toBe('groups');
    expect(poolStage.groups?.map((g) => g.table[0].teamId)).toEqual(['A1', 'B1', 'C1', 'D1', 'E1', 'F1']);
    expect(poolStage.best?.rows.slice(0, 2).map((r) => r.teamId)).toEqual(['F2', 'E2']);
    expect(competition.stages[1].slots?.map((s) => [s.home.expected, s.away.expected])).toEqual([
      ['A1', 'E2'], ['B1', 'C1'], ['D1', 'F2'], ['E1', 'F1']]);
    expect(competition.proposals.map((p) => [p.code, p.home, p.away])).toContainEqual(['QF1', 'A1', 'E2']);
  });

  it('waits while a pool still has matches to play, and says who is still expected', () => {
    const open = [...allMatches.filter((m) => !m.id.startsWith('C')), done('C1', 'C1', 'C2', 1, 0, { status: 'scheduled' })];
    const competition = resolveCompetition({ format: 'league_knockout', stages, slots, matches: open, teams });
    const qf = competition.stages[1].slots!;
    expect(qf[0].home.expected).toBe('A1'); // pool A is complete
    expect(qf[1].away.expected).toBeNull(); // pool C is not
    expect(qf[0].away.expected).toBeNull(); // the best runners-up wait for every pool
    expect(qf[0].away.label).toMatch(/best/i);
    expect(qf[1].away.label).toMatch(/1st in Pool C/);
  });
});
