// Group: divisions. The public API routes read divisions and seasons, not the retired division strings. Each route
// handler runs for real against THIS repository's local Supabase stack (127.0.0.1:54321): a second WSL season with
// its own teams, match and goal is created, and every route must scope to the requested season, default to the
// current one, and refuse unknown, hidden or legacy names.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { localKeys } from '../auth/local-supabase';
import { account, startFixture, type Roles } from '../roles/fixture';
import { insertLocal } from '../local-fixtures';


const tag = `scope${Date.now().toString(36)}`;
const LAMB = '60000000-0000-4000-8000-000000000001'; // seeded fixture account with fantasy points
let admin: SupabaseClient;
let fixture: Roles;
let reader: Awaited<ReturnType<typeof account>>;
let routes: Record<string, (request: Request) => Promise<Response>>;
const made = { seasons: [] as string[], teams: [] as string[], players: [] as string[], matches: [] as string[] };
let wsl: { id: string };

const must = <T extends { error: unknown }>(r: T): T => {
  if (r.error) throw new Error(`setup failed: ${JSON.stringify(r.error)}`);
  return r;
};

const call = async (name: string, query: string, signed = true) => {
  const res = await routes[name](new Request(`http://localhost/api/${name}?${query}`, signed ? { headers: { Authorization: `Bearer ${reader.token}` } } : {}));
  return { status: res.status, body: await res.json() };
};

beforeAll(async () => {
  const keys = localKeys();
  process.env.SUPABASE_URL = keys.url;
  process.env.SUPABASE_PUBLISHABLE_KEY = keys.publishable;
  process.env.SUPABASE_SECRET_KEY = keys.secret;
  fixture = startFixture();
  admin = fixture.admin;
  reader = await account(fixture, 'season-access');
  routes = {
    'home/dashboard': (await import('../../src/handlers/home-dashboard')).GET,
    standings: (await import('../../src/handlers/standings')).GET,
    teams: (await import('../../src/handlers/teams')).GET,
    leaderboard: (await import('../../src/handlers/leaderboard')).GET,
    'predictions/leaderboard': (await import('../../src/handlers/predictions-leaderboard')).GET,
  };

  wsl = (await admin.from('divisions').select('id').eq('slug', 'ridge-cup').single()).data!;
  const { data: seasons } = must(await admin.from('seasons').insert([
    { division_id: wsl.id, slug: `${tag}-2027`, name: '2027', status: 'planned', visibility: 'public' },
    { division_id: wsl.id, slug: `${tag}-hidden`, name: 'Hidden', visibility: 'hidden' },
  ], { defaultToNull: false }).select('id, slug'));
  made.seasons = seasons!.map((s) => s.id);
  const next = seasons!.find((s) => s.slug === `${tag}-2027`)!.id;

  const { data: teams } = must(await admin.from('teams').insert([
    { name: `${tag} Rovers`, short_name: 'ROV' },
    { name: `${tag} United`, short_name: 'UTD' },
  ]).select('id, name'));
  made.teams = teams!.map((t) => t.id);
  must(await admin.from('team_entries').insert(made.teams.map((team_id) => ({ team_id, season_id: next }))));

  // Legacy players without an account, written as the seed writes them.
  made.players = insertLocal<{ id: string }>('players', [
    { first_name: tag, last_name: 'Striker' },
    { first_name: tag, last_name: 'Creator' },
  ]).map((p) => p.id);
  const rovers = must(await admin.from('team_entries').select('id').eq('team_id', made.teams[0]).eq('season_id', next).single()).data!;
  insertLocal('roster_memberships', made.players.map((player_id, i) => ({ player_id, team_entry_id: rovers.id, season_id: next, jersey_number: i + 1 })));
  const { data: match } = must(await admin.from('matches').insert({
    home_team_id: made.teams[0], away_team_id: made.teams[1], season_id: next,
    status: 'completed', date: '2027-02-01T12:00:00Z',
  }).select('id').single());
  made.matches = [match!.id];
  must(await admin.from('match_events').insert({ match_id: match!.id, team_id: made.teams[0], kind: 'goal', player_id: made.players[0], assist_player_id: made.players[1], minute: 10 }));
  must(await admin.from('division_flairs').upsert({ user_id: LAMB, division_id: wsl.id, team_name: 'Falcone Family' }));
}, 60000);

afterAll(async () => {
  if (!admin) return;
  await admin.from('division_flairs').delete().eq('user_id', LAMB).eq('division_id', wsl?.id ?? '');
  for (const id of made.matches) await admin.from('matches').delete().eq('id', id); // its events go with it
  await admin.from('roster_memberships').delete().in('season_id', made.seasons);
  for (const id of made.players) await admin.from('players').delete().eq('id', id);
  await admin.from('team_entries').delete().in('season_id', made.seasons);
  for (const id of made.teams) await admin.from('teams').delete().eq('id', id);
  for (const id of made.seasons) await admin.from('seasons').delete().eq('id', id);
  for (const id of fixture.users) await admin.auth.admin.deleteUser(id);
}, 60000);

describe('home dashboard', () => {
  it('defaults to the first public division and its current season', async () => {
    const { data: division } = must(await admin.from('divisions').select('slug')
      .eq('visibility', 'public').is('archived_at', null).order('sort_order').limit(1).single());
    const explicit = await call('home/dashboard', `division=${division!.slug}`);
    const implicit = await call('home/dashboard', '');
    expect(implicit.status).toBe(200);
    expect(implicit.body.data.scope.season.is_current).toBe(true);
    expect(implicit).toEqual(explicit);
  });

  it('serves the Harbor League seed standings and top scorer', async () => {
    const { status, body } = await call('home/dashboard', 'division=harbor-league&season=2026');
    expect(status).toBe(200);
    expect(body.data.scope.division.slug).toBe('harbor-league');
    expect(body.data.scope.season).toMatchObject({ slug: '2026', is_current: true });
    expect(body.data.standings).toHaveLength(4);
    expect(body.data.topScorer?.stat).toBeGreaterThan(0);
  });

  it('shows only the chosen season: its teams, its top scorer and assister', async () => {
    const { status, body } = await call('home/dashboard', `division=ridge-cup&season=${tag}-2027`);
    expect(status).toBe(200);
    expect(body.data.scope.season.name).toBe('2027');
    expect(body.data.standings.map((t: any) => t.teamName).sort()).toEqual([`${tag} Rovers`, `${tag} United`]);
    expect(body.data.topScorer).toMatchObject({ name: `${tag} Striker`, stat: 1 });
    expect(body.data.topAssist).toMatchObject({ name: `${tag} Creator`, stat: 1 });
    expect(body.data.liveMatch).toBeNull();
  });

  it('without a season shows the current season, not the new one', async () => {
    const { body } = await call('home/dashboard', 'division=ridge-cup');
    expect(body.data.scope.season.slug).toBe('2026');
    expect(body.data.standings.map((t: any) => t.teamName)).not.toContain(`${tag} Rovers`);
  });

  it('shows each fantasy leader with their flair for this division', async () => {
    const { body } = await call('home/dashboard', 'division=ridge-cup');
    const lamb = body.data.fantasyTop.find((u: any) => u.id === LAMB);
    if (lamb) expect(lamb.flair).toBe('Falcone Family');
    const sl = await call('home/dashboard', 'division=harbor-league');
    expect(sl.body.data.fantasyTop.find((u: any) => u.id === LAMB)?.flair ?? null).toBeNull();
  });

  it('refuses the retired division strings, unknown and hidden seasons, and malformed names', async () => {
    expect((await call('home/dashboard', 'division=mens')).status).toBe(404);
    expect((await call('home/dashboard', 'division=womens')).status).toBe(404);
    expect((await call('home/dashboard', 'division=ridge-cup&season=1999')).status).toBe(404);
    expect((await call('home/dashboard', `division=ridge-cup&season=${tag}-hidden`)).status).toBe(404);
    expect((await call('home/dashboard', 'division=ridge-cup&season=Bad%20Slug')).status).toBe(400);
    expect((await call('home/dashboard', 'division=Not%20A%20Slug')).status).toBe(400);
  });
});

// D-04: the season and its division are read in one Data API round; only a miss reads again, to say what is missing.
// RLS hides hidden seasons from the public client exactly as before.
describe('scope resolution', () => {
  it('resolves a division and season in one round, and names what is missing', async () => {
    const { resolveScope } = await import('../../src/lib/scope');
    const { publicClient, withTiming } = await import('../../src/lib/supabase/clients');
    const hit = withTiming(() => resolveScope(publicClient(), { division: 'ridge-cup', season: `${tag}-2027` }));
    expect(await hit.result).toMatchObject({ division: { slug: 'ridge-cup' }, season: { slug: `${tag}-2027`, name: '2027' } });
    expect(hit.timing.rounds).toBe(1);

    expect(await call('home/dashboard', 'division=no-such-division')).toEqual({ status: 404, body: { success: false, message: 'Division "no-such-division" not found' } });
    const hidden = await call('standings', `division=ridge-cup&season=${tag}-hidden`);
    expect(hidden.status).toBe(404);
    expect(hidden.body.message).toMatch(/^Season ".*-hidden" not found in /);
  });
});

describe('scope resolution of a switched-off section', () => {
  it('refuses it unless the caller asks to keep reading, and then says it is off', async () => {
    const { resolveScope } = await import('../../src/lib/scope');
    const { publicClient } = await import('../../src/lib/supabase/clients');
    const query = { division: 'ridge-cup', season: `${tag}-2027` };
    const { data: season } = await admin.from('seasons').select('id').eq('slug', `${tag}-2027`).single();
    await admin.from('season_sections').upsert({ season_id: season!.id, section_key: 'fantasy', enabled: false });
    await expect(resolveScope(publicClient(), query, { section: 'fantasy' })).rejects.toMatchObject({ status: 404 });
    expect(await resolveScope(reader.db, query, { section: 'fantasy', allowOff: true })).toMatchObject({ section_on: false });
    await admin.from('season_sections').upsert({ season_id: season!.id, section_key: 'fantasy', enabled: true });
    expect(await resolveScope(reader.db, query, { section: 'fantasy', allowOff: true })).toMatchObject({ section_on: true });
  });
});

describe('standings, teams and statistics', () => {
  it('standings are the season\'s own table and schedule', async () => {
    const { status, body } = await call('standings', `division=ridge-cup&season=${tag}-2027`);
    expect(status).toBe(200);
    expect(body.data.standings).toHaveLength(2);
    expect(body.data.standings[0]).toMatchObject({ teamName: `${tag} Rovers`, stats: expect.objectContaining({ points: 3 }) });
    expect(body.data.bracketMatches).toHaveLength(1);
    const current = await call('standings', 'division=harbor-league');
    expect(current.body.data.standings).toHaveLength(8);
  });

  it('teams are the teams entered in the season', async () => {
    const { body } = await call('teams', `division=ridge-cup&season=${tag}-2027`);
    expect(body.data.map((t: any) => t.name).sort()).toEqual([`${tag} Rovers`, `${tag} United`]);
    expect((await call('teams', 'division=summit-trophy')).body.data).toHaveLength(8);
  });

  it('the statistics leaderboard counts the season\'s goals', async () => {
    const { body } = await call('leaderboard', `division=ridge-cup&season=${tag}-2027`);
    expect(body.data.topScorers[0]).toMatchObject({ name: `${tag} Striker`, goalsScored: 1 });
    const sl = await call('leaderboard', 'division=harbor-league');
    const { data: best } = await admin.from('season_player_stats').select('goals')
      .eq('season_id', sl.body.data.topScorers.length ? (await admin.from('seasons').select('id').eq('is_current', true).eq('division_id',
        (await admin.from('divisions').select('id').eq('slug', 'harbor-league').single()).data!.id).single()).data!.id : '')
      .order('goals', { ascending: false }).limit(1);
    expect(sl.body.data.topScorers[0].goalsScored).toBe(best![0].goals);
  });

  it('a season played with registration rosters (Freshers) reports its players from the same source', async () => {
    const { status, body } = await call('leaderboard', 'division=summit-trophy');
    expect(status).toBe(200);
    expect(body.data.topScorers.length).toBeGreaterThan(0);
    const season = (await admin.from('seasons').select('id').eq('is_current', true)
      .eq('division_id', (await admin.from('divisions').select('id').eq('slug', 'summit-trophy').single()).data!.id).single()).data!;
    const { data: best } = await admin.from('season_player_stats').select('goals').eq('season_id', season.id).order('goals', { ascending: false }).limit(1);
    expect(body.data.topScorers[0].goalsScored).toBe(best![0].goals);
  });

  it('the fantasy leaderboard shows flairs of the requested division', async () => {
    const wslBoard = await call('predictions/leaderboard', 'division=ridge-cup');
    expect(wslBoard.body.data.overall.find((e: any) => e.user_id === LAMB)?.flair).toBe('Falcone Family');
    const slBoard = await call('predictions/leaderboard', 'division=harbor-league');
    expect(slBoard.body.data.overall.find((e: any) => e.user_id === LAMB)?.flair).toBeNull();
  });
});


it('keeps the Teams switch season-scoped and preserves public fixtures', async () => {
  const { data: season } = must(await admin.from('seasons').select('id').eq('slug', `${tag}-2027`).single());
  const query = `division=ridge-cup&season=${tag}-2027`;
  expect((await call('teams', query, false)).status).toBe(200);
  try {
    must(await admin.from('season_sections').upsert({ season_id: season!.id, section_key: 'teams', enabled: true, requires_login: true }));
    expect((await call('teams', query + '&all=1', false)).status).toBe(401);
    expect((await call('teams', query)).body.data).toHaveLength(2);
    expect((await call('teams', 'division=harbor-league', false)).status).toBe(200);
    const fixtures = (await call('standings', query, false)).body.data.bracketMatches;
    expect(fixtures[0].home.name).toBe(`${tag} Rovers`);
    const visitor = fixture.anon();
    expect(must(await visitor.from('roster_memberships').select('id').eq('season_id', season!.id)).data).toEqual([]);
    expect(must(await visitor.from('players').select('id').in('id', made.players)).data).toEqual([]);
    expect(must(await visitor.from('season_player_stats').select('name').eq('season_id', season!.id)).data).toEqual([]);
    const home = (await call('home/dashboard', query, false)).body.data;
    expect(home.topScorer).toBeNull();
    expect(home.fantasyTop).toEqual([]);
    const preview = must(await visitor.rpc('share_meta', {
      p_scope: 'section', p_params: { division: 'ridge-cup', season: `${tag}-2027`, section: 'teams' },
    }));
    expect(preview.data).toMatchObject({ title: 'Sign in · Super League', image: null });
  } finally {
    await admin.from('season_sections').update({ requires_login: null }).eq('season_id', season!.id).eq('section_key', 'teams');
  }
});


it('returns the public table without match or bracket details when Fixtures requires sign-in', async () => {
  const { data: season } = must(await admin.from('seasons').select('id').eq('slug', `${tag}-2027`).single());
  const setting = { season_id: season!.id, section_key: 'fixtures', enabled: true };
  must(await admin.from('season_sections').upsert({ ...setting, requires_login: true }));
  try {
    const query = `division=ridge-cup&season=${tag}-2027`;
    const visitor = await call('standings', query, false);
    expect(visitor.status).toBe(200);
    expect(visitor.body.data.standings[0]).toMatchObject({ teamName: `${tag} Rovers`, stats: { points: 3 } });
    expect(visitor.body.data.bracketMatches).toEqual([]);
    expect(visitor.body.data.competition).toBeNull();
    expect((await call('standings', query)).body.data.bracketMatches).toHaveLength(1);
  } finally {
    await admin.from('season_sections').upsert({ ...setting, requires_login: null });
  }
});
