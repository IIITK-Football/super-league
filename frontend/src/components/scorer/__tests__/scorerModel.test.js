// Group: match-operations. The scorer workspace's pure helpers: the next whistle for each clock period, the list grouping, own goals counting for the other side, and
// the event form's checks.
import { describe, expect, it } from 'vitest';
import { countsFor, eventFields, formProblem, groupMatches, newestFirst, nextStep, resultRequests, kickRequest, nextKickOrder, shootoutOf, storedTotals } from '../scorerModel';

const match = { home_team_id: 'h', away_team_id: 'a' };

describe('the next whistle', () => {
  it('names one step for each period, and the choice at a level full time', () => {
    expect(nextStep({ period: 'not_started' })).toEqual({ step: 'start', label: 'Kick off' });
    expect(nextStep({ period: 'first_half' })).toEqual({ step: 'end', label: 'Half time' });
    expect(nextStep({ period: 'half_time' })).toEqual({ step: 'start', label: 'Start the 2nd half' });
    expect(nextStep({ period: 'second_half' })).toEqual({ step: 'end', label: 'Full time' });
    expect(nextStep({ period: 'full_time_pending' }, { level: false })).toEqual({ finish: true, label: 'Finish the match' });
    expect(nextStep({ period: 'full_time_pending' }, { level: true })).toMatchObject({ choose: true, extraPlayed: false });
    expect(nextStep({ period: 'full_time_pending' }, { level: true, afterLevel: 'extra_time' })).toMatchObject({ choose: true, extraPlayed: true });
    expect(nextStep({ period: 'extra_first', running: false, elapsed: 0 })).toEqual({ step: 'resume', label: 'Kick off extra time' });
    expect(nextStep({ period: 'extra_first', running: true, elapsed: 30 }).step).toBe('end');
    expect(nextStep({ period: 'extra_break' }).step).toBe('start');
    expect(nextStep({ period: 'extra_second' }).label).toBe('End of extra time');
    expect(nextStep({ period: 'penalties' })).toBeNull();
    expect(nextStep({ period: 'finished' })).toBeNull();
  });
});

describe('events', () => {
  it('counts an own goal for the other side, and builds its request with the conceding team', () => {
    expect(countsFor({ kind: 'own_goal', team_id: 'h' }, match)).toBe('a');
    expect(countsFor({ kind: 'yellow', team_id: 'h' }, match)).toBeNull();
    expect(eventFields({ kind: 'own_goal', side: 'a', player_id: 'p', assist_id: 'q', minute: '12', added: '' }, match))
      .toEqual({ kind: 'own_goal', team_id: 'h', player_id: 'p', assist_player_id: null, detail: null, minute: 12, added_minute: null });
  });

  it('sends how a goal was scored, a substitution\u2019s two players, and only the minute for half time', () => {
    expect(eventFields({ kind: 'goal', side: 'h', player_id: 'p', assist_id: '', detail: 'penalty', minute: '30', added: '' }, match))
      .toEqual({ kind: 'goal', team_id: 'h', player_id: 'p', assist_player_id: null, detail: 'penalty', minute: 30, added_minute: null });
    expect(eventFields({ kind: 'sub', side: 'a', player_id: 'off', assist_id: 'on', detail: 'header', minute: '60', added: '' }, match))
      .toEqual({ kind: 'sub', team_id: 'a', player_id: 'off', assist_player_id: 'on', detail: null, minute: 60, added_minute: null });
    expect(eventFields({ kind: 'penalty_miss', side: 'h', player_id: 'p', assist_id: 'q', minute: '70', added: '' }, match))
      .toMatchObject({ kind: 'penalty_miss', assist_player_id: null, detail: null });
    expect(eventFields({ kind: 'half_time', side: null, minute: '47', added: '' }, match)).toEqual({ minute: 47, added_minute: null });
  });

  it('asks for the players a substitution and a missed penalty need', () => {
    expect(formProblem({ kind: 'sub', player_id: 'off', assist_id: '', minute: '', added: '' })).toMatch(/coming on/);
    expect(formProblem({ kind: 'penalty_miss', player_id: '', minute: '', added: '' })).toMatch(/took the penalty/);
    expect(formProblem({ kind: 'sub', player_id: 'off', assist_id: 'on', minute: '60', added: '' })).toBeNull();
  });

  it('checks a card has its player and the minutes are in range', () => {
    expect(formProblem({ kind: 'red', player_id: '', minute: '', added: '' })).toMatch(/player/);
    expect(formProblem({ kind: 'goal', player_id: '', minute: '151', added: '' })).toMatch(/0 to 150/);
    expect(formProblem({ kind: 'goal', player_id: '', minute: '90', added: '31' })).toMatch(/0 to 30/);
    expect(formProblem({ kind: 'goal', player_id: '', minute: '90', added: '4' })).toBeNull();
  });

  it('orders the timeline newest first, unknown minutes last', () => {
    const order = newestFirst([{ id: 'a', minute: 10 }, { id: 'b', minute: null }, { id: 'c', minute: 45, added_minute: 2 }, { id: 'd', minute: 46 }]).map((e) => e.id);
    expect(order).toEqual(['d', 'c', 'a', 'b']);
  });
});

describe('the match list', () => {
  it('groups live, upcoming (soonest first) and recent (latest first), leaving out empty groups', () => {
    const groups = groupMatches([
      { id: '1', status: 'scheduled', date: '2026-12-10' }, { id: '2', status: 'scheduled', date: '2026-12-09' },
      { id: '3', status: 'completed', date: '2026-12-01' }, { id: '4', status: 'completed', date: '2026-12-05' },
    ]);
    expect(groups.map((g) => [g.title, g.matches.map((m) => m.id)])).toEqual([['Upcoming', ['2', '1']], ['Recent', ['4', '3']]]);
  });
});

describe('the result requests', () => {
  const draft = (over) => ({ kind: 'played', winner: 'home', home: 3, away: 0, reason: '', shootout: false, homePens: 0, awayPens: 0, ...over });
  const played = { result_kind: 'played', home_penalties: null, away_penalties: null };

  it('ends a match, with the shootout when there was one', () => {
    expect(resultRequests(played, draft(), true)).toEqual([{ action: 'close_match' }]);
    expect(resultRequests(played, draft({ shootout: true, homePens: 5, awayPens: 4 }), true)).toEqual([{ action: 'close_match', home_penalties: 5, away_penalties: 4 }]);
  });

  it('after full time sends only what changed: the shootout, its removal, or nothing', () => {
    const level = { ...played, home_penalties: 4, away_penalties: 3 };
    expect(resultRequests(level, draft({ shootout: true, homePens: 4, awayPens: 3 }), false)).toEqual([]);
    expect(resultRequests(level, draft({ shootout: true, homePens: 4, awayPens: 2 }), false)).toEqual([{ action: 'set_penalties', home_penalties: 4, away_penalties: 2 }]);
    expect(resultRequests(level, draft(), false)).toEqual([{ action: 'set_penalties', home_penalties: null, away_penalties: null }]);
  });

  it('awards a result, or clears an award back to the score the events give', () => {
    expect(resultRequests(played, draft({ kind: 'forfeit', home: 0, away: 3, reason: ' late ' }), false)).toEqual([{ action: 'award_result', kind: 'forfeit', home: 0, away: 3, reason: 'late' }]);
    expect(resultRequests({ ...played, result_kind: 'walkover' }, draft(), false)).toEqual([{ action: 'award_result', kind: 'played' }]);
  });
});

describe('the shoot-out', () => {
  const kick = (id, team, order, scored, over = {}) => ({ id, kind: 'shootout_kick', team_id: team, player_id: 'p', kick_order: order, kick_scored: scored, ...over });
  const events = [kick('k1', 'h', 1, true), kick('k2', 'a', 1, false), kick('k3', 'h', 2, true), kick('k4', 'h', 3, true, { voided_at: 'x' }), { id: 'g', kind: 'goal', team_id: 'h' }];
  it('counts each side’s kicks that stand, in order, and never a goal', () => {
    const s = shootoutOf(events, match);
    expect(s.home.map((k) => k.id)).toEqual(['k1', 'k3']);
    expect(s).toMatchObject({ any: true, homeScored: 2, awayScored: 0 });
    expect(nextKickOrder(events, 'h')).toBe(3);
    expect(nextKickOrder(events, 'a')).toBe(2);
  });
  it('stores totals only when they name a winner on a level score', () => {
    expect(storedTotals(events, { ...match, home_score: 1, away_score: 1 })).toEqual({ home_penalties: 2, away_penalties: 0 });
    expect(storedTotals(events, { ...match, home_score: 1, away_score: 0 })).toEqual({ home_penalties: null, away_penalties: null });
    expect(storedTotals([kick('k1', 'h', 1, true), kick('k2', 'a', 1, true)], match)).toEqual({ home_penalties: null, away_penalties: null });
    expect(storedTotals([], { ...match, home_penalties: 4, away_penalties: 3 })).toEqual({ home_penalties: 4, away_penalties: 3 });
  });
  it('builds a new kick at the next turn, and a correction of taker and mark', () => {
    expect(kickRequest({ team_id: 'h', player_id: 'p9', scored: 'missed' }, events)).toMatchObject({
      action: 'add_event', event: { kind: 'shootout_kick', team_id: 'h', player_id: 'p9', kick_scored: false, kick_order: 3 },
    });
    expect(kickRequest({ event_id: 'k1', version: 2, player_id: 'p', scored: 'scored' }, events)).toEqual({
      action: 'edit_event', event_id: 'k1', version: 2, changes: { player_id: 'p', kick_scored: true },
    });
  });
  it('the result sheet sends no totals once kicks exist', () => {
    const draft = { kind: 'played', shootout: true, homePens: 9, awayPens: 1, reason: '' };
    expect(resultRequests({ ...match, status: 'live' }, draft, true, true)).toEqual([{ action: 'close_match' }]);
    expect(resultRequests({ ...match, status: 'completed' }, draft, false, true)).toEqual([]);
  });
});
