// Group: match-operations. The final result belongs to the scorer of the match (the phone scorer workspace): through the
// live route an assigned scorer ends the match with the shootout totals when it is level, corrects those totals after
// full time, awards a walkover or forfeit once the goals are voided and clears it again. A correction to a graded
// match flags the regrade; the stored change carries the scorer as its actor. A scorer of another match, a captain and
// a normal account are refused and a signed-out caller must sign in. Handlers run for real against the local stack.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { account, cleanup, startFixture, uuid, withPlayers, world } from './fixture';

const f = startFixture();
let w: Awaited<ReturnType<typeof world>>;
let ps: Awaited<ReturnType<typeof withPlayers>>;
const who: Record<string, Awaited<ReturnType<typeof account>>> = {};
const tag = `fr${Date.now().toString(36)}`;
const M = () => w.matches[0];

async function live(token: string | null, body: Record<string, unknown>) {
  const { POST } = await import('../../src/handlers/admin-matches-live');
  const res = await POST(new Request('http://localhost/api/admin/matches/live', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ match_id: M(), ...body }),
  }));
  return { status: res.status, body: await res.json() };
}
const stored = async () => (await f.admin.from('matches')
  .select('status, home_score, away_score, home_penalties, away_penalties, result_kind, result_reason, events_version').eq('id', M()).single()).data!;

beforeAll(async () => {
  Object.assign(process.env, { SUPABASE_URL: f.keys.url, SUPABASE_PUBLISHABLE_KEY: f.keys.publishable, SUPABASE_SECRET_KEY: f.keys.secret });
  w = await world(f, tag);
  ps = await withPlayers(f, w, tag);
  who.scorer = await account(f, 'scorer', ['scorer']);
  who.elsewhere = await account(f, 'elsewhere', ['scorer']);
  who.captain = await account(f, 'captain', ['captain']);
  who.normal = await account(f, 'normal');
  who.dictator = await account(f, 'dictator', ['dictator']);
  await f.admin.from('scorer_assignments').insert([{ user_id: who.scorer.id, match_id: M() }, { user_id: who.elsewhere.id, match_id: w.matches[1] }]);
  await f.admin.from('captain_assignments').insert({ team_entry_id: w.entries.cur[0], user_id: who.captain.id });
}, 120000);
afterAll(async () => cleanup(f, ps?.all), 60000);

describe('the final result', () => {
  const goal = uuid();

  it('ends a level match with the shootout totals, and refuses one total alone', async () => {
    expect((await live(who.scorer.token, { action: 'add_event', event: { id: goal, kind: 'goal', team_id: w.teams[0], player_id: ps.home[0], minute: 30 } })).status).toBe(200);
    expect((await live(who.scorer.token, { action: 'add_event', event: { kind: 'goal', team_id: w.teams[1], minute: 70 } })).status).toBe(200);
    expect((await live(who.scorer.token, { action: 'close_match', home_penalties: 4 })).status).toBe(400);
    const r = await live(who.scorer.token, { action: 'close_match', home_penalties: 4, away_penalties: 3 });
    expect(r.status).toBe(200);
    expect(r.body.match).toMatchObject({ status: 'completed', minute: 'FT', home_penalties: 4, away_penalties: 3 });
    expect(await stored()).toMatchObject({ status: 'completed', home_score: 1, away_score: 1, home_penalties: 4, away_penalties: 3 });
  });

  it('corrects the shootout totals after full time, and removes them', async () => {
    expect((await live(who.scorer.token, { action: 'set_penalties', home_penalties: 5, away_penalties: -1 })).status).toBe(400);
    expect((await live(who.scorer.token, { action: 'set_penalties', home_penalties: 5, away_penalties: 4 })).status).toBe(200);
    expect(await stored()).toMatchObject({ home_penalties: 5, away_penalties: 4 });
    expect((await live(who.scorer.token, { action: 'set_penalties', home_penalties: null, away_penalties: null })).status).toBe(200);
    expect(await stored()).toMatchObject({ home_penalties: null, away_penalties: null });
  });

  it('corrects a scorer after full time: a graded match is flagged for the regrade', async () => {
    await f.admin.from('predictions').insert({ user_id: who.normal.id, match_id: M(), predicted_home_score: 1, predicted_away_score: 1, points_awarded: 3, status: 'graded', graded_events_version: (await stored()).events_version });
    await f.admin.from('matches').update({ is_graded: true }).eq('id', M());
    const flagged = async () => ((await who.dictator.db.rpc('matches_needing_regrade', { p_season: w.seasons.cur })).data ?? []) as string[];
    expect(await flagged()).not.toContain(M());
    const { data: ev } = await f.admin.from('match_events').select('version').eq('id', goal).single();
    const r = await live(who.scorer.token, { action: 'edit_event', event_id: goal, version: ev!.version, changes: { player_id: ps.home[1] } });
    expect(r.status).toBe(200);
    expect(await flagged()).toContain(M());
  });

  it('refuses an award while goals stand, then awards a walkover once they are voided, and clears it', async () => {
    const before = await stored();
    const blocked = await live(who.scorer.token, { action: 'award_result', kind: 'walkover', home: 3, away: 0, reason: 'ineligible player' });
    expect(blocked.status).toBe(409);
    expect(blocked.body.message).toMatch(/goal events/);
    expect((await live(who.scorer.token, { action: 'award_result', kind: 'walkover', home: 3, away: 0, reason: ' ' })).status).toBe(400);

    const { data: goals } = await f.admin.from('match_events').select('id, version').eq('match_id', M()).is('voided_at', null);
    for (const g of goals ?? []) expect((await live(who.scorer.token, { action: 'void_event', event_id: g.id, version: g.version, reason: 'awarded instead' })).status).toBe(200);
    const r = await live(who.scorer.token, { action: 'award_result', kind: 'forfeit', home: 0, away: 3, reason: 'ineligible player' });
    expect(r.status).toBe(200);
    expect(r.body.match).toMatchObject({ result_kind: 'forfeit', home_score: 0, away_score: 3, status: 'completed' });
    expect((await stored()).events_version).toBeGreaterThan(before.events_version);

    const audit = await f.admin.from('audit_log').select('changes').eq('table_name', 'matches').eq('record_id', M()).eq('actor_id', who.scorer.id);
    expect((audit.data ?? []).some((row: { changes: Record<string, unknown> }) => 'result_kind' in (row.changes ?? {}))).toBe(true);

    const cleared = await live(who.scorer.token, { action: 'award_result', kind: 'played' });
    expect(cleared.status).toBe(200);
    expect(await stored()).toMatchObject({ result_kind: 'played', result_reason: null, home_score: 0, away_score: 0 });
  });

  it('refuses everyone else, and writes nothing for them', async () => {
    const before = await stored();
    for (const name of ['elsewhere', 'captain', 'normal']) {
      expect((await live(who[name].token, { action: 'award_result', kind: 'walkover', home: 3, away: 0, reason: 'x' })).status, name).toBe(403);
      expect((await live(who[name].token, { action: 'set_penalties', home_penalties: 1, away_penalties: 0 })).status, name).toBe(403);
    }
    expect((await live(null, { action: 'award_result', kind: 'walkover', home: 3, away: 0, reason: 'x' })).status).toBe(401);
    expect(await stored()).toEqual(before);
  });

  it('a dictator corrects any match', async () => {
    expect((await live(who.dictator.token, { action: 'set_penalties', home_penalties: 2, away_penalties: 1 })).status).toBe(200);
    expect(await stored()).toMatchObject({ home_penalties: 2, away_penalties: 1 });
  });
});
