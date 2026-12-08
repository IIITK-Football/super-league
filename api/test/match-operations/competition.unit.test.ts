// Group: match-operations. The competition is computed on read from stages, slots and matches: league tables per
// stage, seeds, winners and losers through a bracket, ties and penalties, pending results, conflicts with played
// ties, and stability when fixtures are reordered.
import { describe, expect, it } from 'vitest';
import { matchWinner, resolveCompetition, seasonTable, type CompetitionMatch, type SlotRow, type StageRow } from '../../src/lib/competition';

const teams = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map((id) => ({ id, name: `Team ${id}`, logo_url: null }));
const done = (id: string, home: string, away: string, hs: number, as: number, extra: Partial<CompetitionMatch> = {}): CompetitionMatch =>
  ({ id, home_team_id: home, away_team_id: away, home_score: hs, away_score: as, status: 'completed', date: `2026-01-${id.padStart(2, '0')}`, ...extra });
const fixture = (id: string, home: string | null, away: string | null, extra: Partial<CompetitionMatch> = {}): CompetitionMatch =>
  ({ id, home_team_id: home, away_team_id: away, home_score: 0, away_score: 0, status: 'scheduled', date: null, ...extra });
const slot = (code: string, round: number, position: number, home: SlotRow['home_source'], away: SlotRow['away_source'], match: string | null = null, extra: Partial<SlotRow> = {}): SlotRow =>
  ({ id: `slot-${code}`, stage_id: 'ko', code, round_label: `Round ${round}`, round_order: round, position, match_id: match,
     home_source: home, away_source: away, manual: false, decision: null, decided_at: null, ...extra });
const ko: StageRow = { id: 'ko', kind: 'knockout', name: 'Knockout', sort_order: 1, advance_top_n: null };
const w = (code: string) => ({ kind: 'winner' as const, slot: code });

// Four quarter-finals, two semi-finals and a final.
const bracket = (matches: Record<string, string | null> = {}) => [
  slot('QF1', 1, 1, null, null, matches.QF1 ?? null), slot('QF2', 1, 2, null, null, matches.QF2 ?? null),
  slot('QF3', 1, 3, null, null, matches.QF3 ?? null), slot('QF4', 1, 4, null, null, matches.QF4 ?? null),
  slot('SF1', 2, 1, w('QF1'), w('QF2'), matches.SF1 ?? null), slot('SF2', 2, 2, w('QF3'), w('QF4'), matches.SF2 ?? null),
  slot('F', 3, 1, w('SF1'), w('SF2'), matches.F ?? null),
];

describe('a match result', () => {
  it('is decided by the score, then by penalties; level without penalties or unfinished is not decided', () => {
    expect(matchWinner(done('1', 'A', 'B', 2, 1))).toEqual({ winner: 'A', loser: 'B' });
    expect(matchWinner(done('1', 'A', 'B', 1, 1, { home_penalties: 3, away_penalties: 4 }))).toEqual({ winner: 'B', loser: 'A' });
    expect(matchWinner(done('1', 'A', 'B', 1, 1))).toBe('level');
    expect(matchWinner(fixture('1', 'A', 'B'))).toBeNull();
    expect(matchWinner(done('1', 'A', 'B', 0, 3, { status: 'forfeited', result_kind: 'forfeit' }))).toEqual({ winner: 'B', loser: 'A' });
  });
});

describe('a knockout', () => {
  const qfs = [done('1', 'A', 'H', 2, 0), done('2', 'D', 'E', 1, 1, { home_penalties: 5, away_penalties: 4 }), done('3', 'B', 'G', 0, 1), done('4', 'C', 'F', 2, 2)];

  it('sends winners on, decides ties on penalties and keeps a level tie without penalties pending', () => {
    const c = resolveCompetition({ format: 'knockout', stages: [ko], slots: bracket({ QF1: '1', QF2: '2', QF3: '3', QF4: '4' }), matches: qfs, teams });
    const slots = c.stages[0].slots!;
    const by = Object.fromEntries(slots.map((s) => [s.code, s]));
    expect(by.QF2.winnerId).toBe('D');
    expect(by.QF4.state).toBe('level');
    expect(by.SF1.home).toMatchObject({ teamId: 'A', expected: 'A', label: 'Winner of QF1' });
    expect(by.SF1.away.teamId).toBe('D');
    expect(by.SF2.home.teamId).toBe('G');
    expect(by.SF2.away).toMatchObject({ teamId: null, expected: null, label: 'Winner of QF4' });
    expect(by.F.state).toBe('unscheduled');
    expect(by.QF1.winnerTo).toBe('SF1');
    expect(c.championId).toBeNull();
    // SF1 has both teams and no fixture: a fill is proposed. SF2 has one team only: nothing yet.
    expect(c.proposals).toEqual([{ slotId: 'slot-SF1', code: 'SF1', matchId: null, home: 'A', away: 'D' }]);
    expect(c.conflicts).toEqual([]);
  });

  it('crowns the final\'s winner and ignores a third-place play-off', () => {
    const slots = [...bracket({ QF1: '1', QF2: '2', QF3: '3', QF4: '4', SF1: '5', SF2: '6', F: '8' }),
      slot('P3', 3, 2, { kind: 'loser', slot: 'SF1' }, { kind: 'loser', slot: 'SF2' }, '7')];
    const matches = [...qfs.slice(0, 3), done('4', 'C', 'F', 3, 2), done('5', 'A', 'D', 1, 0), done('6', 'G', 'C', 0, 2),
      done('7', 'D', 'G', 4, 0), done('8', 'A', 'C', 0, 1)];
    const c = resolveCompetition({ format: 'knockout', stages: [ko], slots, matches, teams });
    expect(c.championId).toBe('C');
    expect(c.stages[0].complete).toBe(true);
    expect(c.stages[0].slots!.find((s) => s.code === 'P3')!.home.label).toBe('Loser of SF1');
  });

  it('stays the same when fixtures are reordered or rescheduled', () => {
    const slots = bracket({ QF1: '1', QF2: '2', QF3: '3', QF4: '4' });
    const a = resolveCompetition({ format: 'knockout', stages: [ko], slots, matches: qfs, teams });
    const moved = [...qfs].reverse().map((m, i) => ({ ...m, date: `2027-0${i + 1}-01` }));
    const b = resolveCompetition({ format: 'knockout', stages: [ko], slots: [...slots].reverse(), matches: moved, teams });
    expect(b.stages[0].slots!.map((s) => [s.code, s.home.teamId, s.away.teamId, s.winnerId]))
      .toEqual(a.stages[0].slots!.map((s) => [s.code, s.home.teamId, s.away.teamId, s.winnerId]));
  });

  it('proposes filling an unplayed fixture with the wrong teams, and flags a played one as a conflict', () => {
    const matches = [...qfs, fixture('5', 'B', 'H'), done('6', 'G', 'E', 1, 0)];
    const four = done('4', 'C', 'F', 0, 1);
    const c = resolveCompetition({ format: 'knockout', stages: [ko], slots: bracket({ QF1: '1', QF2: '2', QF3: '3', QF4: '4', SF1: '5', SF2: '6' }), matches: [...matches.filter((m) => m.id !== '4'), four], teams });
    expect(c.proposals).toEqual([{ slotId: 'slot-SF1', code: 'SF1', matchId: '5', home: 'A', away: 'D' }]);
    // SF2 was played by G and E, but QF4 was won by F: the result stands and the dictator reviews it.
    expect(c.conflicts).toEqual([{ slotId: 'slot-SF2', code: 'SF2', matchId: '6', expected: { home: 'G', away: 'F' }, actual: { home: 'G', away: 'E' } }]);
    // The played result still feeds the final.
    expect(c.stages[0].slots!.find((s) => s.code === 'F')!.away.teamId).toBe('G');
  });

  it('accepts the expected teams either way round, and never flags a pinned slot', () => {
    const matches = [...qfs.slice(0, 2), done('5', 'D', 'A', 2, 0), done('6', 'B', 'C', 1, 0)];
    const c = resolveCompetition({ format: 'knockout', stages: [ko],
      slots: bracket({ QF1: '1', QF2: '2', SF1: '5', SF2: '6' }).map((s) => (s.code === 'SF2' ? { ...s, home_source: { kind: 'team', team_id: 'E' } as const, manual: true } : s)),
      matches, teams });
    expect(c.conflicts).toEqual([]);
    expect(c.stages[0].slots!.find((s) => s.code === 'SF2')!.home.label).toBe('Team E');
  });

  it('treats an event on a scheduled match as play', () => {
    const c = resolveCompetition({ format: 'knockout', stages: [ko], slots: bracket({ QF1: '1', QF2: '2', SF1: '5' }),
      matches: [qfs[0], qfs[1], fixture('5', 'B', 'C', { has_events: true })], teams });
    expect(c.conflicts.map((x) => x.code)).toEqual(['SF1']);
    expect(c.proposals).toEqual([]);
  });
});

describe('formats', () => {
  it('a season without stages is one implicit stage from its format', () => {
    const matches = [done('1', 'A', 'B', 2, 0), done('2', 'B', 'C', 1, 1)];
    const league = resolveCompetition({ format: 'league', stages: [], slots: [], matches, teams: teams.slice(0, 3) });
    expect(league).toMatchObject({ implicit: true, stages: [{ id: null, kind: 'league' }] });
    expect(seasonTable(league)!.map((r) => r.teamId)).toEqual(['A', 'C', 'B']); // C is level with B on points, ahead on goal difference
    const knockout = resolveCompetition({ format: 'knockout', stages: [], slots: [], matches, teams });
    expect(knockout.stages).toMatchObject([{ kind: 'knockout', slots: [] }]);
    expect(seasonTable(knockout)).toBeNull();
    expect(resolveCompetition({ format: 'league_knockout', stages: [], slots: [], matches, teams }).stages.map((s) => s.kind)).toEqual(['league', 'knockout']);
  });

  it('a league then a knockout: the table counts only league matches and seeds the bracket once it is complete', () => {
    const league: StageRow = { id: 'lg', kind: 'league', name: 'League', sort_order: 1, advance_top_n: 2 };
    const second = { ...ko, sort_order: 2 };
    const slots = [slot('F', 1, 1, { kind: 'seed', stage: 'lg', rank: 1 }, { kind: 'seed', stage: 'lg', rank: 2 }, '9')];
    const played = [done('1', 'A', 'B', 3, 0, { stage_id: 'lg' }), done('2', 'C', 'A', 0, 1, { stage_id: 'lg' }), done('3', 'B', 'C', 2, 0)];
    const final = done('9', 'A', 'B', 0, 5, { stage_id: 'ko' });
    const open = resolveCompetition({ format: 'league_knockout', stages: [league, second], slots,
      matches: [...played, fixture('4', 'A', 'C', { stage_id: 'lg' }), fixture('9', null, null, { stage_id: 'ko' })], teams: teams.slice(0, 3) });
    expect(open.stages[0].complete).toBe(false);
    expect(open.stages[1].slots![0].home).toMatchObject({ teamId: null, label: '1st in League' });
    expect(open.proposals).toEqual([]);

    const c = resolveCompetition({ format: 'league_knockout', stages: [league, second], slots, matches: [...played, final], teams: teams.slice(0, 3) });
    // The final (5-0 to B) is not part of the league table; the unassigned match counts for the first stage.
    expect(c.stages[0].table!.map((r) => [r.teamId, r.stats.points])).toEqual([['A', 6], ['B', 3], ['C', 0]]);
    expect(c.stages[0].complete).toBe(true);
    expect(c.stages[1].slots![0]).toMatchObject({ home: { expected: 'A' }, away: { expected: 'B' }, winnerId: 'B' });
    expect(c.championId).toBe('B');
    expect(seasonTable(c)!.length).toBe(3);
  });
});
