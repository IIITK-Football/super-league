// Group: auth-roles (match-operations). The referee role (SL-125) through the real handlers and the local stack: a
// dictator assigns and revokes a referee (assign_referee, revoke_referee); the referee lists and opens their match,
// runs the clock, books, corrects and removes cards, and a queued card replays once; the live route refuses the
// referee every other action (a goal, an own goal, a substitution, the score step, the final whistle, an awarded
// result, a card turned into a goal, a scorer's goal) and another match; a captain and a normal account are refused
// the referee reads; a referee assignment that expired grants nothing.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { account, cleanup, startFixture, uuid, withPlayers, world } from '../match-operations/fixture';

const f = startFixture();
let w: Awaited<ReturnType<typeof world>>;
let ps: Awaited<ReturnType<typeof withPlayers>>;
const who: Record<string, Awaited<ReturnType<typeof account>>> = {};
const tag = `ref${Date.now().toString(36)}`;
const M = () => w.matches[0];
let assignment = '';

async function live(token: string, body: Record<string, unknown>, match = M()) {
  const { POST } = await import('../../src/handlers/admin-matches-live');
  const res = await POST(new Request('http://localhost/api/admin/matches/live', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ match_id: match, ...body }),
  }));
  return { status: res.status, body: await res.json() };
}
async function list(token: string | null) {
  const { GET } = await import('../../src/handlers/referee-matches');
  const res = await GET(new Request('http://localhost/api/referee/matches', { headers: token ? { Authorization: `Bearer ${token}` } : {} }));
  const body = await res.json();
  return { status: res.status, ids: ((body.data ?? []) as { id: string }[]).map((m) => m.id) };
}
async function open(token: string | null, matchId: string) {
  const { GET } = await import('../../src/handlers/referee-match');
  const res = await GET(new Request(`http://localhost/api/referee/matches/${matchId}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} }),
    { params: Promise.resolve({ match_id: matchId }) });
  return { status: res.status, body: await res.json() };
}
const card = (kind: string, player: string, team = w.teams[0]) => ({ action: 'add_event', event: { id: uuid(), kind, team_id: team, player_id: player, minute: 10 } });

beforeAll(async () => {
  Object.assign(process.env, { SUPABASE_URL: f.keys.url, SUPABASE_PUBLISHABLE_KEY: f.keys.publishable, SUPABASE_SECRET_KEY: f.keys.secret });
  w = await world(f, tag);
  ps = await withPlayers(f, w, tag);
  who.dictator = await account(f, 'ref-dictator', ['dictator']);
  who.referee = await account(f, 'referee');
  who.expired = await account(f, 'ref-expired', ['referee']);
  who.captain = await account(f, 'ref-captain', ['captain']);
  who.normal = await account(f, 'ref-normal');
  await f.admin.from('referee_assignments').insert({ user_id: who.expired.id, match_id: M(), expires_at: new Date(Date.now() - 3600_000).toISOString() });
  await f.admin.from('captain_assignments').insert({ team_entry_id: w.entries.cur[0], user_id: who.captain.id });
}, 120000);
afterAll(async () => {
  await f.admin?.from('referee_assignments').delete().in('user_id', Object.values(who).map((a) => a.id));
  await cleanup(f, ps?.all);
}, 60000);

describe('assigning a referee', () => {
  it('only a dictator assigns; the assignment grants the referee role', async () => {
    const refused = await who.normal.db.rpc('assign_referee', { p_user: who.referee.id, p_season: null, p_match: M() });
    expect(refused.error?.code).toBe('42501');
    const r = await who.dictator.db.rpc('assign_referee', { p_user: who.referee.id, p_season: null, p_match: M() });
    expect(r.error).toBeNull();
    assignment = r.data as string;
    const { data: roles } = await f.admin.from('user_roles').select('role').eq('user_id', who.referee.id);
    expect(roles).toEqual([{ role: 'referee' }]);
  });
});

describe('the referee reads', () => {
  it('lists and opens only the assigned match, with both squads', async () => {
    expect((await list(who.referee.token)).ids).toEqual([M()]);
    const r = await open(who.referee.token, M());
    expect(r.status).toBe(200);
    expect(r.body.data.match.id).toBe(M());
    expect(r.body.data.players.map((p: { id: string }) => p.id).sort()).toEqual([...ps.all].sort());
    expect((await open(who.referee.token, w.matches[1])).status).toBe(403);
  });

  it('a captain, a normal account and an expired referee are refused; signed out is a 401', async () => {
    for (const name of ['captain', 'normal', 'expired']) {
      expect((await list(who[name].token)).ids, name).toEqual([]);
      expect((await open(who[name].token, M())).status, name).toBe(403);
    }
    expect((await list(null)).status).toBe(401);
    expect((await open(null, M())).status).toBe(401);
  });
});

describe('the referee on the live route', () => {
  it('runs the clock', async () => {
    const r = await live(who.referee.token, { action: 'clock', step: 'start', args: { half_minutes: 20 } });
    expect(r.status).toBe(200);
    expect(r.body.match).toMatchObject({ status: 'live', period: 'first_half', half_minutes: 20 });
    expect((await live(who.referee.token, { action: 'clock', step: 'added', args: { minutes: 2 } })).status).toBe(200);
  });

  it('books a yellow, corrects it to a red and removes it; a queued card replays once', async () => {
    const add = { action_id: uuid(), ...card('yellow', ps.home[0]) };
    const first = await live(who.referee.token, add);
    expect(first.status).toBe(200);
    expect(first.body.event).toMatchObject({ kind: 'yellow', player_id: ps.home[0] });
    const again = await live(who.referee.token, add);
    expect(again.body.replayed).toBe(true);
    const { count } = await f.admin.from('match_events').select('id', { count: 'exact', head: true }).eq('match_id', M()).eq('kind', 'yellow');
    expect(count).toBe(1);

    const edit = await live(who.referee.token, { action: 'edit_event', event_id: first.body.event.id, version: 1, changes: { kind: 'red' } });
    expect(edit.status).toBe(200);
    expect(edit.body.event.kind).toBe('red');
    const toGoal = await live(who.referee.token, { action: 'edit_event', event_id: first.body.event.id, version: 2, changes: { kind: 'goal' } });
    expect(toGoal.status).toBe(403);
    const voided = await live(who.referee.token, { action: 'void_event', event_id: first.body.event.id, version: 2, reason: 'Wrong player' });
    expect(voided.status).toBe(200);
    expect(voided.body.event.voided_at).not.toBeNull();
  });

  it('is refused every other action, and nothing is written', async () => {
    const before = await f.admin.from('match_events').select('id', { count: 'exact', head: true }).eq('match_id', M());
    const refused = [
      card('goal', ps.home[0]),
      card('own_goal', ps.home[0]),
      { action: 'add_event', event: { id: uuid(), kind: 'sub', team_id: w.teams[0], player_id: ps.home[0], assist_player_id: ps.home[1], minute: 30 } },
      card('penalty_miss', ps.home[0]),
      { action: 'score_step', side: 'home', delta: 1 },
      { action: 'close_match' },
      { action: 'set_penalties', home_penalties: 4, away_penalties: 3 },
      { action: 'award_result', kind: 'walkover', home: 3, away: 0, reason: 'No show' },
    ];
    for (const body of refused) {
      const r = await live(who.referee.token, body);
      expect(r.status, JSON.stringify(body)).toBe(403);
      expect(r.body.message).toMatch(/referee records the clock and cards only/);
    }
    const after = await f.admin.from('match_events').select('id', { count: 'exact', head: true }).eq('match_id', M());
    expect(after.count).toBe(before.count);
    const { data: m } = await f.admin.from('matches').select('status, result_kind').eq('id', M()).single();
    expect(m).toEqual({ status: 'live', result_kind: 'played' });
  });

  it('cannot correct or remove a scorer\'s goal', async () => {
    const { data: goal } = await f.admin.from('match_events').insert({ match_id: M(), team_id: w.teams[0], kind: 'goal', minute: 5 }).select('id, version').single();
    expect((await live(who.referee.token, { action: 'edit_event', event_id: goal!.id, version: goal!.version, changes: { minute: 6 } })).status).toBe(403);
    expect((await live(who.referee.token, { action: 'void_event', event_id: goal!.id, version: goal!.version, reason: 'x' })).status).toBe(403);
  });

  it('another match, an expired referee, a captain and a normal account are refused', async () => {
    expect((await live(who.referee.token, card('yellow', ps.home[0]), w.matches[1])).status).toBe(403);
    for (const name of ['expired', 'captain', 'normal']) {
      expect((await live(who[name].token, { action: 'clock', step: 'pause' })).status, name).toBe(403);
    }
  });
});

describe('revoking a referee', () => {
  it('only a dictator revokes; the role goes with the last assignment', async () => {
    expect((await who.normal.db.rpc('revoke_referee', { p_assignment: assignment })).error?.code).toBe('42501');
    expect((await who.dictator.db.rpc('revoke_referee', { p_assignment: assignment })).error).toBeNull();
    const { data: roles } = await f.admin.from('user_roles').select('role').eq('user_id', who.referee.id);
    expect(roles).toEqual([]);
    expect((await live(who.referee.token, { action: 'clock', step: 'pause' })).status).toBe(403);
  });
});
