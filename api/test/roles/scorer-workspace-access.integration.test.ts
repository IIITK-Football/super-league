// Group: auth-roles. The scorer workspace reads: GET /scorer/matches lists every match the caller may score across
// divisions and seasons (a dictator: every current-season match; a scorer: the matches of their live assignments), and
// GET /scorer/matches/:id opens one with its events and both squads. A season scorer, a match scorer and a dictator
// are let in; an expired or removed assignment, another match's scorer, a captain and a normal account see nothing
// and are refused the match; a signed-out caller must sign in. Handlers run for real against the local stack.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { account, cleanup, startFixture, withPlayers, world } from '../match-operations/fixture';

const f = startFixture();
let w: Awaited<ReturnType<typeof world>>;
let other: Awaited<ReturnType<typeof world>>;
let ps: Awaited<ReturnType<typeof withPlayers>>;
const who: Record<string, Awaited<ReturnType<typeof account>>> = {};
const tag = `sw${Date.now().toString(36)}`;

async function list(token: string | null) {
  const { GET } = await import('../../src/handlers/scorer-matches');
  const res = await GET(new Request('http://localhost/api/scorer/matches', { headers: token ? { Authorization: `Bearer ${token}` } : {} }));
  const body = await res.json();
  return { status: res.status, body, ids: ((body.data ?? []) as { id: string }[]).map((m) => m.id) };
}
async function open(token: string | null, matchId: string) {
  const { GET } = await import('../../src/handlers/scorer-match');
  const res = await GET(new Request(`http://localhost/api/scorer/matches/${matchId}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} }),
    { params: Promise.resolve({ match_id: matchId }) });
  return { status: res.status, body: await res.json() };
}

beforeAll(async () => {
  Object.assign(process.env, { SUPABASE_URL: f.keys.url, SUPABASE_PUBLISHABLE_KEY: f.keys.publishable, SUPABASE_SECRET_KEY: f.keys.secret });
  w = await world(f, tag);
  other = await world(f, `${tag}b`); // a second division: assignments span divisions
  ps = await withPlayers(f, w, tag);
  who.dictator = await account(f, 'dictator', ['dictator']);
  who.matchScorer = await account(f, 'match-scorer', ['scorer']);
  who.seasonScorer = await account(f, 'season-scorer', ['scorer']);
  who.expired = await account(f, 'expired', ['scorer']);
  who.revoked = await account(f, 'revoked', ['scorer']);
  who.captain = await account(f, 'captain', ['captain']);
  who.normal = await account(f, 'normal');
  const r = await f.admin.from('scorer_assignments').insert([
    { user_id: who.matchScorer.id, match_id: w.matches[0] },
    { user_id: who.matchScorer.id, match_id: other.matches[1] },
    { user_id: who.seasonScorer.id, season_id: w.seasons.cur },
    { user_id: who.expired.id, match_id: w.matches[0], expires_at: new Date(Date.now() - 3600_000).toISOString() },
    { user_id: who.revoked.id, match_id: w.matches[0] },
  ]);
  if (r.error) throw r.error;
  await f.admin.from('captain_assignments').insert({ team_entry_id: w.entries.cur[0], user_id: who.captain.id });
  await f.admin.from('match_events').insert({ match_id: w.matches[0], team_id: w.teams[0], kind: 'goal', minute: 9 });
}, 120000);
afterAll(async () => cleanup(f, ps?.all), 60000);

describe('the scorer match list', () => {
  it('a match scorer sees each assigned match, across divisions, with its teams, season and division', async () => {
    const r = await list(who.matchScorer.token);
    expect(r.status).toBe(200);
    expect(r.ids.sort()).toEqual([w.matches[0], other.matches[1]].sort());
    const first = r.body.data.find((m: { id: string }) => m.id === w.matches[0]);
    expect(first).toMatchObject({ home: { id: w.teams[0], name: `${tag} Reds` }, season: { slug: 'cur' }, division: { slug: tag }, home_score: 1, status: 'scheduled' });
  });

  it('a season scorer sees every match of the season, and a dictator every current-season match', async () => {
    expect((await list(who.seasonScorer.token)).ids.sort()).toEqual([...w.matches].sort());
    const all = (await list(who.dictator.token)).ids;
    for (const id of [...w.matches, ...other.matches]) expect(all).toContain(id);
  });

  it('an expired or removed assignment, a captain and a normal account see none; signed out is a 401', async () => {
    await f.admin.from('scorer_assignments').delete().eq('user_id', who.revoked.id);
    for (const name of ['expired', 'revoked', 'captain', 'normal']) expect((await list(who[name].token)).ids, name).toEqual([]);
    expect((await list(null)).status).toBe(401);
  });
});

describe('one match in the workspace', () => {
  it('opens the match with its standing events and both squads for whoever may score it', async () => {
    for (const name of ['dictator', 'seasonScorer', 'matchScorer']) {
      const r = await open(who[name].token, w.matches[0]);
      expect(r.status, name).toBe(200);
    }
    const { body } = await open(who.matchScorer.token, w.matches[0]);
    expect(body.data.match).toMatchObject({ id: w.matches[0], home_team_id: w.teams[0], away_team_id: w.teams[1] });
    expect(body.data.events).toHaveLength(1);
    expect(body.data.events[0]).toMatchObject({ kind: 'goal', team_id: w.teams[0], player_id: null, version: 1 });
    expect(body.data.players.map((p: { id: string }) => p.id).sort()).toEqual([...ps.home, ...ps.away].sort());
    expect(body.data.players.find((p: { id: string }) => p.id === ps.home[0])).toMatchObject({ team_id: w.teams[0], jersey_number: 1 });
    // The pickers show each player's card face: position, rating and portrait (null when not set).
    expect(Object.keys(body.data.players[0])).toEqual(expect.arrayContaining(['position', 'overall_rating', 'image_url']));
  });

  it('refuses another match, an expired or removed assignment, a captain and a normal account; signed out is a 401', async () => {
    expect((await open(who.matchScorer.token, w.matches[1])).status).toBe(403);
    for (const name of ['expired', 'revoked', 'captain', 'normal']) expect((await open(who[name].token, w.matches[0])).status, name).toBe(403);
    expect((await open(null, w.matches[0])).status).toBe(401);
  });

  it('answers 404 for a match that does not exist', async () => {
    expect((await open(who.dictator.token, crypto.randomUUID())).status).toBe(404);
    expect((await open(who.dictator.token, 'not-a-uuid')).status).toBe(404);
  });
});
