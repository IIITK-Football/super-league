// Group: match-operations. Match event details through the live route (SL-120): a goal says how it was scored, a missed
// penalty and a substitution are recorded with their players, and half time writes one half_time event at the clock's
// minute. None of them changes the score. A captain is refused. Handlers run for real against the local stack.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { account, cleanup, startFixture, uuid, withPlayers, world } from './fixture';

const f = startFixture();
let w: Awaited<ReturnType<typeof world>>;
let ps: Awaited<ReturnType<typeof withPlayers>>;
const who: Record<string, Awaited<ReturnType<typeof account>>> = {};
const tag = `ed${Date.now().toString(36)}`;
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
const halfTimes = async () => (await f.admin.from('match_events').select('id, minute, added_minute, team_id').eq('match_id', M()).eq('kind', 'half_time').is('voided_at', null)).data!;

beforeAll(async () => {
  Object.assign(process.env, { SUPABASE_URL: f.keys.url, SUPABASE_PUBLISHABLE_KEY: f.keys.publishable, SUPABASE_SECRET_KEY: f.keys.secret });
  w = await world(f, tag);
  ps = await withPlayers(f, w, tag);
  who.scorer = await account(f, 'details', ['scorer']);
  who.captain = await account(f, 'details-captain', ['captain']);
  await f.admin.from('scorer_assignments').insert({ user_id: who.scorer.id, match_id: M() });
}, 120000);
afterAll(async () => cleanup(f, ps?.all), 60000);

describe('event details through the live route', () => {
  it('records a penalty goal, which counts like any goal', async () => {
    const r = await live(who.scorer.token, { action: 'add_event', event: { id: uuid(), kind: 'goal', team_id: w.teams[0], player_id: ps.home[0], detail: 'penalty', minute: 12 } });
    expect(r.status).toBe(200);
    expect(r.body.event).toMatchObject({ kind: 'goal', detail: 'penalty' });
    expect(await score()).toBe('1-0');
  });

  it('records a missed penalty and a substitution without changing the score', async () => {
    const miss = await live(who.scorer.token, { action: 'add_event', event: { id: uuid(), kind: 'penalty_miss', team_id: w.teams[1], player_id: ps.away[0], minute: 30 } });
    expect(miss.status).toBe(200);
    expect(miss.body.message).toBe('Missed penalty recorded.');
    const sub = await live(who.scorer.token, { action: 'add_event', event: { id: uuid(), kind: 'sub', team_id: w.teams[0], player_id: ps.home[0], assist_player_id: ps.home[1], minute: 60 } });
    expect(sub.status).toBe(200);
    expect(sub.body.event).toMatchObject({ kind: 'sub', player_id: ps.home[0], assist_player_id: ps.home[1] });
    expect(await score()).toBe('1-0');
  });

  it('refuses a substitution without the player coming on, and a detail on anything but a goal', async () => {
    expect((await live(who.scorer.token, { action: 'add_event', event: { id: uuid(), kind: 'sub', team_id: w.teams[0], player_id: ps.home[0], minute: 61 } })).status).toBe(400);
    expect((await live(who.scorer.token, { action: 'add_event', event: { id: uuid(), kind: 'penalty_miss', team_id: w.teams[0], player_id: ps.home[0], detail: 'penalty', minute: 62 } })).status).toBe(400);
  });

  it('half time writes one half_time event at the clock’s minute, and pressing it again keeps the first', async () => {
    // Kicked off 46 minutes and a half ago: half time lands at 45+2.
    const kickOff = new Date(Date.now() - 46.5 * 60000).toISOString();
    expect((await live(who.scorer.token, { action: 'clock', step: 'start', args: { half_minutes: 45 }, at: kickOff })).status).toBe(200);
    const first = await live(who.scorer.token, { action: 'half_time' });
    expect(first.status).toBe(200);
    expect(await halfTimes()).toMatchObject([{ minute: 45, added_minute: 2, team_id: null }]);
    const { data: m } = await f.admin.from('matches').select('minute, period, period_started_at').eq('id', M()).single();
    expect(m).toMatchObject({ minute: 'HT', period: 'half_time', period_started_at: null });
    expect((await live(who.scorer.token, { action: 'half_time' })).status).toBe(409);
    expect(await halfTimes()).toHaveLength(1);
    expect(await score()).toBe('1-0');
  });

  it('a scorer corrects the half-time minute like any event', async () => {
    const [ht] = (await f.admin.from('match_events').select('id, version').eq('match_id', M()).eq('kind', 'half_time').is('voided_at', null)).data!;
    const r = await live(who.scorer.token, { action: 'edit_event', event_id: ht.id, version: ht.version, changes: { minute: 46 } });
    expect(r.status).toBe(200);
    expect(r.body.event).toMatchObject({ kind: 'half_time', minute: 46 });
  });

  it('the scorer\u2019s match page reads each event with its detail', async () => {
    const { GET } = await import('../../src/handlers/scorer-match');
    const res = await GET(new Request(`http://localhost/api/scorer/matches/${M()}`, { headers: { Authorization: `Bearer ${who.scorer.token}` } }),
      { params: Promise.resolve({ match_id: M() }) });
    const { data } = await res.json() as { data: { events: { kind: string; detail: string | null }[] } };
    expect(data.events.find((e) => e.kind === 'goal')?.detail).toBe('penalty');
    expect(data.events.map((e) => e.kind).sort()).toEqual(['goal', 'half_time', 'penalty_miss', 'sub']);
  });

  it('a captain cannot record a substitution', async () => {
    const r = await live(who.captain.token, { action: 'add_event', event: { id: uuid(), kind: 'sub', team_id: w.teams[0], player_id: ps.home[1], assist_player_id: ps.home[0], minute: 70 } });
    expect(r.status).toBe(403);
  });
});
