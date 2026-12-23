// Group: match-operations. The match clock through the live route (SL-122): kick-off with the half length, actions
// landing at the time the scorer acted (a queued pause keeps its second), injury time and the half time event from the
// clock, full time, extra time then penalties at a level score, a replayed step applied once, a step that no longer
// fits refused with 409, the scorer's read carrying the server time and the season's half length, the time endpoint,
// and a captain and a normal account refused. Handlers run for real against the local stack.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { account, cleanup, startFixture, uuid, world } from './fixture';

vi.setConfig({ testTimeout: 30_000 });

const f = startFixture();
let w: Awaited<ReturnType<typeof world>>;
const who: Record<string, Awaited<ReturnType<typeof account>>> = {};
const tag = `clk${Date.now().toString(36)}`;
const M = () => w.matches[0];
const ago = (minutes: number) => new Date(Date.now() - minutes * 60000).toISOString();

async function live(token: string, body: Record<string, unknown>, match = M()) {
  const { POST } = await import('../../src/handlers/admin-matches-live');
  const res = await POST(new Request('http://localhost/api/admin/matches/live', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ match_id: match, ...body }),
  }));
  return { status: res.status, body: await res.json() };
}
const clock = (step: string, extra: Record<string, unknown> = {}) => ({ action: 'clock', step, ...extra });
const state = async (match = M()) => {
  const { data } = await f.admin.from('matches')
    .select('status, period, minute, half_minutes, extra_half_minutes, after_level, period_started_at, period_elapsed_seconds')
    .eq('id', match).single();
  return data!;
};

beforeAll(async () => {
  Object.assign(process.env, { SUPABASE_URL: f.keys.url, SUPABASE_PUBLISHABLE_KEY: f.keys.publishable, SUPABASE_SECRET_KEY: f.keys.secret });
  w = await world(f, tag);
  who.scorer = await account(f, 'clock', ['scorer']);
  who.captain = await account(f, 'clock-captain', ['captain']);
  who.normal = await account(f, 'clock-normal');
  await f.admin.from('scorer_assignments').insert([{ user_id: who.scorer.id, match_id: M() }]);
  await f.admin.from('matches').update({ status: 'scheduled' }).eq('id', M());
}, 120000);
afterAll(async () => cleanup(f), 60000);

describe('the match clock', () => {
  let startedAt: string;
  it('kicks off with the half length chosen, at the time the scorer pressed', async () => {
    const r = await live(who.scorer.token, clock('start', { args: { half_minutes: 25 }, at: ago(30) }));
    expect(r.status).toBe(200);
    expect(r.body.message).toBe('Kick-off.');
    expect(typeof r.body.server_time).toBe('number');
    expect(r.body.match).toMatchObject({ status: 'live', period: 'first_half', half_minutes: 25 });
    startedAt = r.body.match.period_started_at;
    expect(Date.now() - new Date(startedAt).getTime()).toBeGreaterThan(29.9 * 60000);
  });

  it('a pause sent late from a lost connection keeps the second it was pressed', async () => {
    const pausedAt = new Date(Date.parse(startedAt) + 20 * 60_000).toISOString();
    const pause = { action_id: uuid(), ...clock('pause', { at: pausedAt }) };
    expect((await live(who.scorer.token, pause)).status).toBe(200);
    expect(Number((await state()).period_elapsed_seconds)).toBeCloseTo(1200, 0);
    const again = await live(who.scorer.token, pause);
    expect(again.body.replayed).toBe(true);
    expect((await live(who.scorer.token, clock('pause'))).status).toBe(409);
  });

  it('half time lands in injury time from the clock, then the second half starts', async () => {
    await live(who.scorer.token, clock('set_clock', { args: { seconds: 26 * 60 + 5 } }));
    const ht = await live(who.scorer.token, { action: 'half_time' });
    expect(ht.status).toBe(200);
    const { data: events } = await f.admin.from('match_events').select('minute, added_minute').eq('match_id', M()).eq('kind', 'half_time');
    expect(events).toEqual([{ minute: 25, added_minute: 2 }]);
    expect(await state()).toMatchObject({ period: 'half_time', minute: 'HT' });
    expect((await live(who.scorer.token, clock('start'))).body.match.period).toBe('second_half');
  });

  it('a level full time goes to extra time, then straight to the penalties chosen', async () => {
    expect((await live(who.scorer.token, clock('end'))).body.match).toMatchObject({ period: 'full_time_pending', status: 'live' });
    const choose = await live(who.scorer.token, clock('choose', { args: { choice: 'extra_time_then_penalties', extra_half_minutes: 10 } }));
    expect(choose.body.match).toMatchObject({ period: 'extra_first', extra_half_minutes: 10, after_level: 'extra_time_then_penalties' });
    for (const step of ['resume', 'end', 'start', 'end']) expect((await live(who.scorer.token, clock(step))).status).toBe(200);
    expect(await state()).toMatchObject({ period: 'penalties', minute: 'Pens' });
    const closed = await live(who.scorer.token, { action: 'close_match' });
    expect(closed.body.match).toMatchObject({ status: 'completed', period: 'finished', minute: 'FT' });
  });

  it('refuses an unknown step and a bad time', async () => {
    expect((await live(who.scorer.token, clock('rewind'))).status).toBe(400);
    expect((await live(who.scorer.token, clock('pause', { at: 'yesterday' }))).status).toBe(400);
  });

  it('a captain and a normal account cannot run the clock', async () => {
    for (const token of [who.captain.token, who.normal.token]) {
      expect((await live(token, clock('half_minutes', { args: { minutes: 30 } }))).status).toBe(403);
    }
    expect((await state()).half_minutes).toBe(25);
  });

  it('the scorer reads the server time and the half length the season plays', async () => {
    const { GET } = await import('../../src/handlers/scorer-match');
    const res = await GET(new Request(`http://localhost/api/scorer/matches/${w.matches[1]}`, { headers: { Authorization: `Bearer ${who.scorer.token}` } }),
      { params: Promise.resolve({ match_id: w.matches[1] }) });
    // Not assigned to the second match: refused, and the first one reads.
    expect(res.status).toBe(403);
    const mine = await GET(new Request(`http://localhost/api/scorer/matches/${M()}`, { headers: { Authorization: `Bearer ${who.scorer.token}` } }),
      { params: Promise.resolve({ match_id: M() }) });
    const body = await mine.json();
    expect(typeof body.server_time).toBe('number');
    expect(body.data.match).toMatchObject({ period: 'finished', half_minutes: 25 });
    expect(body.data.suggested_half_minutes).toBeGreaterThan(0);
  });

  it('expires a running row and still lets the scorer confirm the result', async () => {
    await f.admin.from('matches').update({ status: 'live', period: 'second_half',
      live_deadline_at: ago(1), period_started_at: ago(45) }).eq('id', M());
    const { default: worker } = await import('../../src/index');
    await worker.scheduled();
    expect((await state()).status).toBe('awaiting_result');
    expect((await live(who.scorer.token, clock('resume'))).status).toBe(409);
    expect((await live(who.scorer.token, { action: 'close_match' })).body.match.status).toBe('completed');
  });

  it('the time endpoint answers the server time, never cached', async () => {
    const { createApp } = await import('../../src/app');
    const res = await createApp().request('/api/time');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(Math.abs((await res.json()).now - Date.now())).toBeLessThan(5000);
  });
});

it('undoes an eventless kickoff once and rejects actions queued before the undo', async () => {
  const match = w.matches[1];
  await f.admin.from('scorer_assignments').insert({ user_id: who.scorer.id, match_id: match });
  await f.admin.from('matches').update({ status: 'scheduled', date: new Date(Date.now() + 3_600_000).toISOString() }).eq('id', match);
  const start = await live(who.scorer.token, clock('start', { args: { half_minutes: 30 } }), match);
  expect(start.status).toBe(200);
  expect((await live(who.scorer.token, clock('pause'), match)).status).toBe(200);
  const undo = clock('undo_kickoff', { action_id: uuid(), args: { expected_deadline: start.body.match.live_deadline_at } });
  const result = await live(who.scorer.token, undo, match);
  expect(result.status).toBe(200);
  expect(result.body.match).toMatchObject({
    status: 'scheduled', period: 'not_started', minute: null, live_deadline_at: null, period_started_at: null, half_minutes: 30,
  });
  expect((await live(who.scorer.token, undo, match)).body.replayed).toBe(true);
  expect((await live(who.scorer.token, clock('start'), match)).status).toBe(409);
  const revision = { kickoff_undone_at: result.body.match.kickoff_undone_at };
  const restarted = await live(who.scorer.token, clock('start', revision), match);
  expect(restarted.status).toBe(200);
  expect((await live(who.scorer.token, clock('end', revision), match)).status).toBe(200);
  const afterEvent = clock('undo_kickoff', { ...revision, args: { expected_deadline: restarted.body.match.live_deadline_at } });
  expect((await live(who.scorer.token, afterEvent, match)).status).toBe(409);
});

it('serializes an undo racing a goal and preserves whichever change wins', async () => {
  const { data: fixture, error } = await f.admin.from('matches')
    .select('season_id,home_team_id,away_team_id').eq('id', M()).single();
  if (error) throw error;
  const { data: created, error: insertError } = await f.admin.from('matches').insert({
    ...fixture, status: 'scheduled', date: new Date(Date.now() + 3_600_000).toISOString(),
  }).select('id').single();
  if (insertError) throw insertError;
  const match = created.id;
  f.made.matches.push(match);
  const assigned = await f.admin.from('scorer_assignments').insert({ user_id: who.scorer.id, match_id: match });
  if (assigned.error) throw assigned.error;
  const start = await live(who.scorer.token, clock('start'), match);
  expect(start.status).toBe(200);

  const [undo, goal] = await Promise.all([
    live(who.scorer.token, clock('undo_kickoff', { args: { expected_deadline: start.body.match.live_deadline_at } }), match),
    live(who.scorer.token, { action: 'score_step', side: 'home', delta: 1 }, match),
  ]);
  expect([undo.status, goal.status].sort()).toEqual([200, 409]);
  const { data: events } = await f.admin.from('match_events').select('kind').eq('match_id', match);
  expect((await state(match)).status).toBe(undo.status === 200 ? 'scheduled' : 'live');
  expect(events).toEqual(undo.status === 200 ? [] : [{ kind: 'goal' }]);
});
