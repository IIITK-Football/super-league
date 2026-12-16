// Group: match-operations. GET /api/matches/:match_id/players (SL-124): one public read gives the match page every
// player card it needs, both teams' season rosters with the card's public fields and the season's goals and assists,
// replacing a request per player. Nothing private (account link, contact details) is returned; a match that is not
// public, or does not exist, is 404. Handlers run for real against the local stack.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { account, cleanup, startFixture, withPlayers, world } from './fixture';

const f = startFixture();
let w: Awaited<ReturnType<typeof world>>;
let ps: Awaited<ReturnType<typeof withPlayers>>;
const tag = `mpl${Date.now().toString(36)}`;

async function read(matchId: string, token?: string) {
  const { GET } = await import('../../src/handlers/matches-players');
  const res = await GET(new Request(`http://localhost/api/matches/${matchId}/players`, { headers: token ? { Authorization: `Bearer ${token}` } : {} }), { params: Promise.resolve({ id: matchId }) });
  return { status: res.status, body: await res.json(), cache: res.headers.get('Cache-Control') };
}

beforeAll(async () => {
  Object.assign(process.env, { SUPABASE_URL: f.keys.url, SUPABASE_PUBLISHABLE_KEY: f.keys.publishable, SUPABASE_SECRET_KEY: f.keys.secret });
  w = await world(f, tag);
  ps = await withPlayers(f, w, tag);
  const updated = await f.admin.from('players').update({ overall_rating: 84, image_url: 'https://example.test/p1.png', display_name: `${tag} Ace`, attributes: { stats: { Pace: { total: 90 } }, playStyle: 'Acrobatic' } }).eq('id', ps.home[0]);
  expect(updated.error).toBeNull();
  await f.admin.from('roster_memberships').update({ position: 'ST' }).eq('player_id', ps.home[0]).eq('season_id', w.seasons.cur);
});
afterAll(async () => { await cleanup(f, ps?.all ?? []); });

describe('the match players read', () => {
  it('gives both rosters with their public card fields, number, position and team', async () => {
    const { status, body } = await read(w.matches[0]);
    expect(status).toBe(200);
    expect(body.success).toBe(true);
    const { players } = body.data;
    expect(players.map((p: { id: string }) => p.id).sort()).toEqual([...ps.home, ...ps.away].sort());
    const ace = players.find((p: { id: string }) => p.id === ps.home[0]);
    expect(ace).toMatchObject({
      name: `${tag} Ace`, team_id: w.teams[0], jersey_number: 1, position: 'ST', overall_rating: 84,
      image_url: 'https://example.test/p1.png', attributes: { stats: { Pace: { total: 90 } }, playStyle: 'Acrobatic' }, goals: 0, assists: 0,
    });
    expect(players.find((p: { id: string }) => p.id === ps.away[0])).toMatchObject({ team_id: w.teams[1], name: `${tag}P3 Player`, overall_rating: null });
  });

  it('hides player cards on public fixtures when Teams requires sign-in', async () => {
    const visitor = await account(f, 'match-players-reader');
    const setting = { season_id: w.seasons.cur, section_key: 'teams', enabled: true };
    expect((await f.admin.from('season_sections').upsert({ ...setting, requires_login: true })).error).toBeNull();
    try {
      expect((await read(w.matches[0])).body.data.players).toEqual([]);
      expect((await read(w.matches[0], visitor.token)).body.data.players).toHaveLength(ps.all.length);
    } finally {
      await f.admin.from('season_sections').upsert({ ...setting, requires_login: null });
    }
  });

  it('returns no private field', async () => {
    const { body } = await read(w.matches[0]);
    const keys = new Set(body.data.players.flatMap((p: object) => Object.keys(p)));
    for (const hidden of ['user_id', 'email', 'roll_number', 'first_name', 'last_name']) expect(keys.has(hidden)).toBe(false);
  });

  it('is 404 for a malformed or unknown match', async () => {
    expect((await read('not-a-match')).status).toBe(404);
    expect((await read(crypto.randomUUID())).status).toBe(404);
  });

  it('is 404 for a match whose season is not public', async () => {
    await f.admin.from('seasons').update({ visibility: 'hidden' }).eq('id', w.seasons.cur);
    try {
      expect((await read(w.matches[0])).status).toBe(404);
    } finally {
      await f.admin.from('seasons').update({ visibility: 'public' }).eq('id', w.seasons.cur);
    }
  });
});
