// Group: match-operations. Brackets built from entrants in three styles: fixed pairings, seeded, and drawn; later rounds follow
// from the first, a third-place match is optional, and only fields of 2, 4, 8, 16, 32 or 64 are accepted.
import { describe, expect, it } from 'vitest';
import { buildBracket, poolQualifiers, seedOrder } from '../../src/lib/bracketTemplates';
import type { Source } from '../../src/lib/competition';

const team = (n: number): Source => ({ kind: 'team', team_id: `t${n}` });
const entrants = (n: number) => Array.from({ length: n }, (_, i) => team(i + 1));
const label = (s: Source) => (s && 'team_id' in s ? s.team_id : s && 'slot' in s ? `${s.kind} ${s.slot}` : String(s?.kind));

describe('seed order', () => {
  it('pairs the best with the weakest and keeps the top seeds apart', () => {
    expect(seedOrder(4)).toEqual([1, 4, 2, 3]);
    expect(seedOrder(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
  });
});

describe('a seeded bracket', () => {
  it('builds quarter-finals, semi-finals and a final from eight entrants', () => {
    const slots = buildBracket({ style: 'seeded', entrants: entrants(8) });
    expect(slots.map((s) => s.code)).toEqual(['QF1', 'QF2', 'QF3', 'QF4', 'SF1', 'SF2', 'F']);
    expect(slots.slice(0, 4).map((s) => [label(s.home_source), label(s.away_source)])).toEqual([['t1', 't8'], ['t4', 't5'], ['t2', 't7'], ['t3', 't6']]);
    expect(slots[4]).toMatchObject({ round_label: 'Semi-finals', round_order: 2, home_source: { kind: 'winner', slot: 'QF1' }, away_source: { kind: 'winner', slot: 'QF2' } });
    expect(slots[6]).toMatchObject({ code: 'F', round_order: 3, home_source: { kind: 'winner', slot: 'SF1' }, away_source: { kind: 'winner', slot: 'SF2' } });
  });

  it('adds a third-place match between the semi-final losers in the final round', () => {
    const slots = buildBracket({ style: 'seeded', entrants: entrants(4), thirdPlace: true });
    expect(slots.find((s) => s.code === 'TP')).toMatchObject({ round_order: 2, position: 2, home_source: { kind: 'loser', slot: 'SF1' }, away_source: { kind: 'loser', slot: 'SF2' } });
  });

  it('refuses a field that is not a power of two', () => {
    expect(() => buildBracket({ style: 'seeded', entrants: entrants(6) })).toThrow(/2, 4, 8/);
    expect(() => buildBracket({ style: 'seeded', entrants: entrants(1) })).toThrow();
  });
});

describe('a fixed bracket', () => {
  it('uses the dictator\'s pairings for the first round', () => {
    const slots = buildBracket({ style: 'fixed', pairs: [[team(1), team(2)], [team(3), team(4)]] });
    expect(slots.map((s) => s.code)).toEqual(['SF1', 'SF2', 'F']);
    expect(label(slots[1].home_source)).toBe('t3');
  });

  it('uses the owner\'s table: pool winners against the best runner-up', () => {
    const stage = 'pools';
    const winner = (group: string): Source => ({ kind: 'group', stage, group, rank: 1 });
    const best = (place: number): Source => ({ kind: 'best', stage, rank: 2, place });
    const slots = buildBracket({ style: 'fixed', pairs: [[winner('A'), best(2)], [winner('B'), winner('C')], [winner('D'), best(1)], [winner('E'), winner('F')]] });
    expect(slots).toHaveLength(7);
    expect(slots[0]).toMatchObject({ code: 'QF1', home_source: { kind: 'group', group: 'A' }, away_source: { kind: 'best', place: 2 } });
  });
});

describe('a drawn bracket', () => {
  const group = (code: string, rank: number): Source => ({ kind: 'group', stage: 'p', group: code, rank });
  it('uses every entrant once and never draws a pool against itself', () => {
    const list = [group('A', 1), group('A', 2), group('B', 1), group('B', 2), group('C', 1), group('C', 2), group('D', 1), group('D', 2)];
    for (let seed = 1; seed <= 25; seed++) {
      let state = seed;
      const random = () => { state = (state * 48271) % 2147483647; return state / 2147483647; };
      const slots = buildBracket({ style: 'draw', entrants: list, random }).filter((s) => s.round_order === 1);
      const used = slots.flatMap((s) => [s.home_source, s.away_source]).map((s) => (s && 'group' in s ? `${s.group}${s.rank}` : ''));
      expect(new Set(used).size).toBe(8);
      for (const s of slots) expect((s.home_source as { group: string }).group).not.toBe((s.away_source as { group: string }).group);
    }
  });
});

describe('the sides a pools stage sends on', () => {
  it('lists pool winners in pool order, then the best runners-up', () => {
    const list = poolQualifiers({ id: 'p', groups: ['B', 'A', 'C'].map((code, i) => ({ code, sort_order: i + 1 })), rules: { advance_per_group: 1 }, best_placed: { rank: 2, count: 2 } });
    expect(list.map((s) => (s && s.kind === 'group' ? `${s.group}${s.rank}` : s && s.kind === 'best' ? `best${s.place}` : ''))).toEqual(['B1', 'A1', 'C1', 'best1', 'best2']);
  });
});
