// Group: match-operations. The scorer's offline queue: storage per account and match that survives a reload, the
// local view of queued changes, the offline +1 and -1, and the sync outcomes (sent, still offline, conflict, refused,
// revoked into a read-only list), settling a conflict, and the unsent list as text.
import { describe, expect, it } from 'vitest';
import {
  applyLocally, conflicts, discardAction, goalOffline, loadStore, pendingCount, queued, resubmitAction, saveStore, syncQueue,
  takeBackOffline, unsentText, withQueue,
} from '../offlineQueue';

const memory = () => {
  const data = new Map();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: (k) => data.delete(k), data };
};
const match = { id: 'm1', status: 'live', home_team_id: 't1', away_team_id: 't2', home_score: 1, away_score: 0, minute: "20'", period: 'first_half', half_minutes: 45, period_started_at: null, period_elapsed_seconds: 2730, result_kind: 'played', home: { name: 'Reds' }, away: { name: 'Blues' } };
const goal = (over = {}) => ({ id: 'e1', team_id: 't1', kind: 'goal', player_id: null, minute: 12, version: 1, created_at: '2026-12-11T10:00:00Z', ...over });
const snapshot = () => ({ match, events: [goal()], players: [] });

describe('storage', () => {
  it('keeps the queue per account and match through a reload', () => {
    const s = memory();
    const store = { snapshot: snapshot(), actions: [queued({ action: 'half_time' }, 'Half time')], readOnly: null };
    saveStore('u1', 'm1', store, s);
    expect(loadStore('u1', 'm1', s).actions).toHaveLength(1);
    expect(loadStore('u2', 'm1', s).actions).toHaveLength(0);
    saveStore('u1', 'm1', { snapshot: null, actions: [], readOnly: null }, s);
    expect(s.data.size).toBe(0);
  });

  it('reads a broken entry as empty', () => {
    const s = memory();
    s.setItem('sl-scorer:u1:m1', '{not json');
    expect(loadStore('u1', 'm1', s)).toEqual({ snapshot: null, actions: [], readOnly: null });
  });
});

describe('the local view', () => {
  it('a queued goal shows at once and moves the score', () => {
    const next = applyLocally(snapshot(), goalOffline(match, 'away', 30));
    expect(next.events).toHaveLength(2);
    expect(next.events[1]).toMatchObject({ team_id: 't2', minute: 30, pending: true });
    expect(next.match).toMatchObject({ home_score: 1, away_score: 1 });
  });

  it('an own goal counts for the other side; a void takes the goal off', () => {
    const own = applyLocally(snapshot(), { action: 'add_event', event: { id: 'e2', kind: 'own_goal', team_id: 't1', minute: 33 } });
    expect(own.match).toMatchObject({ home_score: 1, away_score: 1 });
    const voided = applyLocally(own, { action: 'void_event', event_id: 'e1', version: 1, reason: 'x' });
    expect(voided.match).toMatchObject({ home_score: 0, away_score: 1 });
  });

  it('edits bump the version, and the clock and the final whistle apply', () => {
    let s = applyLocally(snapshot(), { action: 'edit_event', event_id: 'e1', version: 1, changes: { player_id: 'p1', minute: '14' } });
    expect(s.events[0]).toMatchObject({ player_id: 'p1', minute: 14, version: 2 });
    s = applyLocally(s, { action: 'half_time' });
    expect(s.match).toMatchObject({ period: 'half_time', period_started_at: null });
    expect(s.events.filter((e) => e.kind === 'half_time')).toMatchObject([{ minute: 45, added_minute: 1, team_id: null, pending: true }]);
    const before = { home: s.match.home_score, away: s.match.away_score };
    s = applyLocally(s, { action: 'clock', step: 'start' });
    expect(s.match).toMatchObject({ period: 'second_half', status: 'live' });
    s = applyLocally(s, { action: 'half_time' });
    expect(s.events.filter((e) => e.kind === 'half_time')).toHaveLength(1);
    s = applyLocally(s, { action: 'add_event', event: { id: 'e9', kind: 'sub', team_id: 't1', player_id: 'p1', assist_player_id: 'p2', minute: 50 } });
    s = applyLocally(s, { action: 'add_event', event: { id: 'e10', kind: 'penalty_miss', team_id: 't1', player_id: 'p1', minute: 55 } });
    expect({ home: s.match.home_score, away: s.match.away_score }).toEqual(before);
    s = applyLocally(s, { action: 'close_match', home_penalties: 4, away_penalties: 3 });
    expect(s.match).toMatchObject({ status: 'completed', minute: 'FT', period: 'finished', home_penalties: 4 });
  });

  it('withQueue applies only what is still waiting', () => {
    const store = { actions: [{ ...queued({ action: 'half_time' }, 'Half time') }, { ...queued({ action: 'close_match' }, 'Full time'), state: 'conflict' }] };
    expect(withQueue(snapshot(), store).match.period).toBe('half_time');
  });
});

describe('a shoot-out offline', () => {
  const level = { ...match, status: 'completed', minute: 'FT', home_score: 0, away_score: 0, home_penalties: null, away_penalties: null };
  const kickBody = (id, team, order, scored) => ({ action: 'add_event', event: { id, kind: 'shootout_kick', team_id: team, player_id: 'p', kick_order: order, kick_scored: scored } });
  it('queued kicks show at once and the totals follow them as the database derives them', () => {
    let s = { match: level, events: [], players: [] };
    s = applyLocally(s, kickBody('k1', 't1', 1, true));
    expect(s.match).toMatchObject({ home_penalties: 1, away_penalties: 0, home_score: 0, away_score: 0 });
    s = applyLocally(s, kickBody('k2', 't2', 1, true));
    expect(s.match).toMatchObject({ home_penalties: null, away_penalties: null }); // level so far: no winner stored
    s = applyLocally(s, { action: 'edit_event', event_id: 'k2', version: 1, changes: { kick_scored: false } });
    expect(s.match).toMatchObject({ home_penalties: 1, away_penalties: 0 });
    s = applyLocally(s, { action: 'void_event', event_id: 'k1', version: 1, reason: 'x' });
    expect(s.match).toMatchObject({ home_penalties: null, away_penalties: null });
  });
  it('a match without kicks keeps its typed totals', () => {
    const typed = { match: { ...level, home_penalties: 4, away_penalties: 3 }, events: [], players: [] };
    expect(applyLocally(typed, { action: 'clock', step: 'half_minutes', args: { minutes: 40 } }).match).toMatchObject({ home_penalties: 4, away_penalties: 3 });
  });
});

describe('the -1 offline', () => {
  it('voids the newest goal of that side with no scorer', () => {
    const s = { match, events: [goal(), goal({ id: 'e9', created_at: '2026-12-11T10:05:00Z' })] };
    expect(takeBackOffline(s, 'home').body).toMatchObject({ action: 'void_event', event_id: 'e9', version: 1 });
  });

  it('offers the goals to choose from when each has a scorer', () => {
    const s = { match, events: [goal({ player_id: 'p1' })] };
    expect(takeBackOffline(s, 'home')).toEqual({ candidates: [s.events[0]] });
  });
});

describe('sync', () => {
  const store = () => ({ snapshot: snapshot(), actions: [queued({ action: 'half_time' }, 'Half time'), queued({ action: 'edit_event', event_id: 'e1', version: 1, changes: { minute: 15 } }, 'Minute 15')], readOnly: null });

  it('sends each action in order with its own action id, and clears the queue', async () => {
    const sent = [];
    const s = store();
    const { store: after, outcome } = await syncQueue(s, async (body) => { sent.push(body); return { ok: true, status: 200 }; });
    expect(outcome).toBe('done');
    expect(sent.map((b) => b.action_id)).toEqual(s.actions.map((a) => a.id));
    expect(after.actions).toEqual([]);
  });

  it('a second delivery of the same queue sends the same action ids', async () => {
    const s = store();
    const first = [];
    await syncQueue(s, async (body) => { first.push(body.action_id); return { ok: false, status: 0 }; });
    const again = [];
    await syncQueue(s, async (body) => { again.push(body.action_id); return { ok: true, status: 200 }; });
    expect(again[0]).toBe(first[0]);
  });

  it('stops while offline and keeps everything waiting', async () => {
    const { store: after, outcome } = await syncQueue(store(), async () => ({ ok: false, status: 0 }));
    expect(outcome).toBe('offline');
    expect(pendingCount(after)).toBe(2);
  });

  it('a stale edit becomes a conflict with the server event; the rest is still sent', async () => {
    const server = goal({ minute: 13, version: 2 });
    const { store: after } = await syncQueue(store(), async (body) => (body.action === 'edit_event' ? { ok: false, status: 409, event: server } : { ok: true, status: 200 }));
    expect(conflicts(after)).toHaveLength(1);
    expect(conflicts(after)[0].server).toEqual(server);
  });

  it('settling a conflict: resubmit against the shown version with a new action id, or discard', async () => {
    const server = goal({ minute: 13, version: 2 });
    const { store: after } = await syncQueue(store(), async (body) => (body.action === 'edit_event' ? { ok: false, status: 409, event: server } : { ok: true, status: 200 }));
    const old = conflicts(after)[0];
    const again = resubmitAction(after, old.id);
    expect(again.actions[0]).toMatchObject({ state: 'pending', body: { version: 2, changes: { minute: 15 } } });
    expect(again.actions[0].id).not.toBe(old.id);
    expect(discardAction(after, old.id).actions).toEqual([]);
  });

  it('a revoked assignment keeps what was not sent as a read-only list', async () => {
    let n = 0;
    const { store: after, outcome } = await syncQueue(store(), async () => { n += 1; return n === 1 ? { ok: true, status: 200 } : { ok: false, status: 403, message: 'Not assigned.' }; });
    expect(outcome).toBe('revoked');
    expect(after.actions).toEqual([]);
    expect(after.readOnly.actions.map((a) => a.label)).toEqual(['Minute 15']);
    expect(unsentText(after, match)).toContain('Minute 15');
  });

  it('a signed-out session stops and keeps the queue', async () => {
    const { store: after, outcome } = await syncQueue(store(), async () => ({ ok: false, status: 401 }));
    expect(outcome).toBe('signed-out');
    expect(pendingCount(after)).toBe(2);
  });

  it('a refused action is marked with the reason and the rest continues', async () => {
    const { store: after, outcome } = await syncQueue(store(), async (body) => (body.action === 'half_time' ? { ok: false, status: 400, message: 'No.' } : { ok: true, status: 200 }));
    expect(outcome).toBe('done');
    expect(after.actions).toEqual([expect.objectContaining({ state: 'rejected', message: 'No.' })]);
  });
});
