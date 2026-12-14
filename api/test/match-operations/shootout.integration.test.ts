// Group: match-operations. A penalty shoot-out kick by kick through the live route (SL-121): the scorer records each
// kick (taker, scored or missed; the turn is filled in), the stored totals follow the kicks once they name a winner, a
// correction and a removal update them, a replayed action applies once, totals by hand are refused while a kick stands,
// a kick needs a level match, and a captain and a normal account are refused. A kick never changes the score. Handlers
// run for real against the local stack.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { account, cleanup, startFixture, uuid, withPlayers, world } from './fixture';

vi.setConfig({ testTimeout: 30_000 });

const f = startFixture();
let w: Awaited<ReturnType<typeof world>>;
let ps: Awaited<ReturnType<typeof withPlayers>>;
const who: Record<string, Awaited<ReturnType<typeof account>>> = {};
const tag = `so${Date.now().toString(36)}`;
const M = () => w.matches[0];

async function live(token: string, body: Record<string, unknown>, match = M()) {
  const { POST } = await import('../../src/handlers/admin-matches-live');
  const res = await POST(new Request('http://localhost/api/admin/matches/live', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ match_id: match, ...body }),
  }));
  return { status: res.status, body: await res.json() };
}
const kick = (team: 0 | 1, player: string, scored: boolean, extra: Record<string, unknown> = {}) =>
  ({ action: 'add_event', event: { id: uuid(), kind: 'shootout_kick', team_id: w.teams[team], player_id: player, kick_scored: scored, ...extra } });
const result = async (match = M()) => {
  const { data } = await f.admin.from('matches').select('home_score, away_score, home_penalties, away_penalties').eq('id', match).single();
  return `${data!.home_score}-${data!.away_score} pens ${data!.home_penalties ?? '-'}-${data!.away_penalties ?? '-'}`;
};

beforeAll(async () => {
  Object.assign(process.env, { SUPABASE_URL: f.keys.url, SUPABASE_PUBLISHABLE_KEY: f.keys.publishable, SUPABASE_SECRET_KEY: f.keys.secret });
  w = await world(f, tag);
  ps = await withPlayers(f, w, tag);
  who.scorer = await account(f, 'shootout', ['scorer']);
  who.captain = await account(f, 'shootout-captain', ['captain']);
  who.normal = await account(f, 'shootout-normal');
  await f.admin.from('scorer_assignments').insert([{ user_id: who.scorer.id, match_id: M() }, { user_id: who.scorer.id, match_id: w.matches[1] }]);
  await live(who.scorer.token, { action: 'close_match' });
}, 120000);
afterAll(async () => cleanup(f, ps?.all), 60000);

describe('a shoot-out kick by kick', () => {
  const ids: string[] = [];
  it('records kicks in turn: the turn is filled in and the totals follow once there is a winner', async () => {
    const first = await live(who.scorer.token, kick(0, ps.home[0], true));
    expect(first.status).toBe(200);
    expect(first.body.message).toBe('Kick scored.');
    expect(first.body.event).toMatchObject({ kind: 'shootout_kick', kick_order: 1, kick_scored: true, minute: null });
    expect(first.body.match).toMatchObject({ home_penalties: 1, away_penalties: 0, home_score: 0, away_score: 0 });
    const second = await live(who.scorer.token, kick(1, ps.away[0], false));
    expect(second.body.message).toBe('Kick missed.');
    const third = await live(who.scorer.token, kick(0, ps.home[1], true));
    expect(third.body.event.kick_order).toBe(2);
    ids.push(first.body.event.id, second.body.event.id, third.body.event.id);
    expect(await result()).toBe('0-0 pens 2-0');
  });

  it('a correction and a removal update the totals; level so far stores no winner', async () => {
    const { data: miss } = await f.admin.from('match_events').select('id, version').eq('id', ids[1]).single();
    const fixed = await live(who.scorer.token, { action: 'edit_event', event_id: miss!.id, version: miss!.version, changes: { kick_scored: true } });
    expect(fixed.status).toBe(200);
    expect(await result()).toBe('0-0 pens 2-1');
    const { data: third } = await f.admin.from('match_events').select('id, version').eq('id', ids[2]).single();
    const removed = await live(who.scorer.token, { action: 'void_event', event_id: third!.id, version: third!.version, reason: 'Wrong taker' });
    expect(removed.status).toBe(200);
    expect(await result()).toBe('0-0 pens ---');
  });

  it('a replayed kick (same action id) is applied once', async () => {
    const body = { ...kick(0, ps.home[1], true, { kick_order: 2 }), action_id: uuid() };
    const once = await live(who.scorer.token, body);
    const again = await live(who.scorer.token, body);
    expect(once.status).toBe(200);
    expect(again.body.replayed).toBe(true);
    const { count } = await f.admin.from('match_events').select('id', { count: 'exact', head: true }).eq('match_id', M()).eq('kind', 'shootout_kick').is('voided_at', null);
    expect(count).toBe(3);
    expect(await result()).toBe('0-0 pens 2-1');
  });

  it('refuses a turn taken twice, a kick without a taker, and totals by hand while kicks stand', async () => {
    const twice = await live(who.scorer.token, kick(0, ps.home[0], true, { kick_order: 1 }));
    expect(twice.status).toBe(409);
    expect(twice.body.message).toMatch(/already has a kick/);
    expect((await live(who.scorer.token, { action: 'add_event', event: { id: uuid(), kind: 'shootout_kick', team_id: w.teams[0], kick_scored: true } })).status).toBe(400);
    const byHand = await live(who.scorer.token, { action: 'set_penalties', home_penalties: 5, away_penalties: 4 });
    expect(byHand.status).toBe(409);
    expect(byHand.body.message).toMatch(/follow the kicks/);
    expect(await result()).toBe('0-0 pens 2-1');
  });

  it('refuses a kick after a match that was not level, and keeps totals by hand on a match without kicks', async () => {
    const other = w.matches[1];
    await live(who.scorer.token, { action: 'add_event', event: { id: uuid(), kind: 'goal', team_id: w.teams[0] } }, other);
    const notLevel = await live(who.scorer.token, kick(0, ps.home[0], true), other);
    expect(notLevel.status).toBe(409);
    expect(notLevel.body.message).toMatch(/not level/);
    await live(who.scorer.token, { action: 'add_event', event: { id: uuid(), kind: 'goal', team_id: w.teams[1] } }, other);
    const byHand = await live(who.scorer.token, { action: 'close_match', home_penalties: 4, away_penalties: 3 }, other);
    expect(byHand.status).toBe(200);
    expect(await result(other)).toBe('1-1 pens 4-3');
  });

  it('a captain and a normal account cannot record a kick', async () => {
    expect((await live(who.captain.token, kick(0, ps.home[0], true, { kick_order: 9 }))).status).toBe(403);
    expect((await live(who.normal.token, kick(0, ps.home[0], true, { kick_order: 9 }))).status).toBe(403);
  });

  it('the scorer’s match page reads the kicks with their turn and mark', async () => {
    const { GET } = await import('../../src/handlers/scorer-match');
    const res = await GET(new Request(`http://localhost/api/scorer/matches/${M()}`, { headers: { Authorization: `Bearer ${who.scorer.token}` } }),
      { params: Promise.resolve({ match_id: M() }) });
    const { data } = await res.json() as { data: { events: { kind: string; kick_order: number; kick_scored: boolean }[] } };
    const kicks = data.events.filter((e) => e.kind === 'shootout_kick').map((e) => `${e.kick_order}${e.kick_scored ? '+' : '-'}`).sort();
    expect(kicks).toEqual(['1+', '1+', '2+']);
  });
});
