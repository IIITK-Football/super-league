// Group: match-operations. Offline scoring sync through the live route: actions carry stable action ids, so a retry or a
// duplicate delivery applies once and returns the first answer; the same id with other content is refused; a queued edit
// against an old version is a conflict that keeps the server's event, and a correction against the shown version is
// accepted; a scorer whose assignment was revoked before reconnecting is refused and nothing is written. Handlers run
// for real against the local stack with each account's token.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { account, cleanup, startFixture, uuid, withPlayers, world } from './fixture';

const f = startFixture();
let w: Awaited<ReturnType<typeof world>>;
let ps: Awaited<ReturnType<typeof withPlayers>>;
const who: Record<string, Awaited<ReturnType<typeof account>>> = {};
const tag = `os${Date.now().toString(36)}`;
const M = () => w.matches[0];

async function live(token: string, body: Record<string, unknown>) {
  const { POST } = await import('../../src/handlers/admin-matches-live');
  const res = await POST(new Request('http://localhost/api/admin/matches/live', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ match_id: M(), ...body }),
  }));
  return { status: res.status, body: await res.json() };
}
const score = async () => { const { data } = await f.admin.from('matches').select('home_score, away_score').eq('id', M()).single(); return `${data!.home_score}-${data!.away_score}`; };
const events = async () => (await f.admin.from('match_events').select('id, minute, version, voided_at').eq('match_id', M())).data!;

beforeAll(async () => {
  Object.assign(process.env, { SUPABASE_URL: f.keys.url, SUPABASE_PUBLISHABLE_KEY: f.keys.publishable, SUPABASE_SECRET_KEY: f.keys.secret });
  w = await world(f, tag);
  ps = await withPlayers(f, w, tag);
  who.scorer = await account(f, 'offline', ['scorer']);
  who.other = await account(f, 'offline-other', ['scorer']);
  await f.admin.from('scorer_assignments').insert([{ user_id: who.scorer.id, match_id: M() }, { user_id: who.other.id, match_id: M() }]);
}, 120000);
afterAll(async () => cleanup(f, ps?.all), 60000);

describe('replaying queued actions', () => {
  const goal = uuid();
  const action = uuid();
  const body = () => ({ action_id: action, action: 'add_event', event: { id: goal, kind: 'goal', team_id: w.teams[0], minute: 20 } });

  it('applies an action once, and a second delivery returns the first answer', async () => {
    const first = await live(who.scorer.token, body());
    expect(first.status).toBe(200);
    expect(first.body.event).toMatchObject({ id: goal, minute: 20 });
    const again = await live(who.scorer.token, body());
    expect(again.status).toBe(200);
    expect(again.body.replayed).toBe(true);
    expect(again.body.event.id).toBe(goal);
    expect(await score()).toBe('1-0');
    expect(await events()).toHaveLength(1);
  });

  it('the same action id with other content is refused and writes nothing', async () => {
    const clash = await live(who.scorer.token, { ...body(), event: { id: uuid(), kind: 'goal', team_id: w.teams[1], minute: 21 } });
    expect(clash.status).toBe(409);
    expect(clash.body.mismatch).toBe(true);
    expect(await score()).toBe('1-0');
  });

  it('another scorer cannot reuse the action id', async () => {
    const r = await live(who.other.token, body());
    expect(r.status).toBe(409);
    expect(await events()).toHaveLength(1);
  });

  it('the clock is replayed without a second change', async () => {
    const clock = { action_id: uuid(), action: 'update_time', minute: "30'", timer_start_time: null, timer_calibration: 30 };
    expect((await live(who.scorer.token, clock)).status).toBe(200);
    const again = await live(who.scorer.token, clock);
    expect(again.body.replayed).toBe(true);
  });

  it('a refused action keeps no receipt, so the same id can be sent again once it is valid', async () => {
    const id = uuid();
    const bad = await live(who.scorer.token, { action_id: id, action: 'add_event', event: { id: uuid(), kind: 'goal', team_id: uuid(), minute: 5 } });
    expect(bad.status).toBe(400);
    const { count } = await f.admin.from('match_action_receipts').select('action_id', { count: 'exact', head: true }).eq('action_id', id);
    expect(count).toBe(0);
  });

  it('a malformed action id is refused', async () => {
    const r = await live(who.scorer.token, { action_id: 'not-a-uuid', action: 'half_time' });
    expect(r.status).toBe(400);
  });
});

describe('conflicts with the server version', () => {
  const ev = uuid();
  it('a queued edit against an old version is a conflict that keeps the server event', async () => {
    await live(who.scorer.token, { action_id: uuid(), action: 'add_event', event: { id: ev, kind: 'goal', team_id: w.teams[1], minute: 40 } });
    // Another scorer, online, changes it first.
    expect((await live(who.other.token, { action_id: uuid(), action: 'edit_event', event_id: ev, version: 1, changes: { minute: 41 } })).status).toBe(200);
    const queued = await live(who.scorer.token, { action_id: uuid(), action: 'edit_event', event_id: ev, version: 1, changes: { minute: 44 } });
    expect(queued.status).toBe(409);
    expect(queued.body.event).toMatchObject({ id: ev, minute: 41, version: 2 });
    expect((await events()).find((e) => e.id === ev)).toMatchObject({ minute: 41, version: 2 });
  });

  it('a correction against the version shown is accepted', async () => {
    const fix = await live(who.scorer.token, { action_id: uuid(), action: 'edit_event', event_id: ev, version: 2, changes: { minute: 44 } });
    expect(fix.status).toBe(200);
    expect(fix.body.event).toMatchObject({ minute: 44, version: 3 });
  });
});

describe('a revoked scorer reconnecting', () => {
  it('is refused on every sync action and nothing is written', async () => {
    await f.admin.from('scorer_assignments').delete().eq('user_id', who.scorer.id);
    const before = await events();
    const r = await live(who.scorer.token, { action_id: uuid(), action: 'add_event', event: { id: uuid(), kind: 'goal', team_id: w.teams[0], minute: 60 } });
    expect(r.status).toBe(403);
    const clock = await live(who.scorer.token, { action_id: uuid(), action: 'half_time' });
    expect(clock.status).toBe(403);
    expect(await events()).toHaveLength(before.length);
  });
});
