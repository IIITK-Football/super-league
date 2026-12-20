// Group: match-operations. Pools through the real routes and THIS repository's local Supabase stack: only a dictator builds them,
// fixtures are made once, advancement waits for the pools to finish, the best runners-up are ranked across pools, a dictator's
// hand order settles a tie, and the public standings show the pools.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { account, startFixture, type Roles } from '../roles/fixture';

let f: Roles;
let dictator: string;
const made = { division: '', season: '', teams: [] as string[] };
const tag = `pools-${Date.now().toString(36)}`;
const base = () => `http://localhost/api/admin/seasons/${made.season}/competition`;
const season = () => ({ id: made.season });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const must = (r: { data: any; error: { message: string } | null }): any => {
  if (r.error) throw new Error(r.error.message);
  return r.data;
};

async function call(name: string, method: string, url: string, token: string | null, params: Record<string, string>, body?: unknown) {
  const mod = await import('../../src/competition');
  const route = (mod as Record<string, Record<string, (r: Request, c: { params: Promise<unknown> }) => Promise<Response>>>)[name][method];
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await route(new Request(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), { params: Promise.resolve(params) });
  return { status: res.status, body: await res.json() };
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const stageOf = (response: { body: any }, kind: string) => response.body.data.competition.stages.find((s: any) => s.kind === kind);

beforeAll(async () => {
  f = startFixture();
  Object.assign(process.env, { SUPABASE_URL: f.keys.url, SUPABASE_PUBLISHABLE_KEY: f.keys.publishable, SUPABASE_SECRET_KEY: f.keys.secret });
  dictator = (await account(f, 'pools-dictator', ['dictator'])).token;
  made.division = must(await f.admin.from('divisions').insert({ visibility: 'public', slug: tag, name: `Pools ${tag}` }).select('id').single()).id;
  made.season = must(await f.admin.from('seasons').insert({ visibility: 'public', division_id: made.division, slug: 'cup', name: 'Cup', status: 'active', is_current: true }).select('id').single()).id;
  const teams = must(await f.admin.from('teams').insert(['1', '2', '3', '4', '5', '6'].map((n) => ({ name: `${tag} T${n}` }))).select('id, name')) as { id: string; name: string }[];
  teams.sort((a, b) => a.name.localeCompare(b.name));
  made.teams = teams.map((t) => t.id);
  must(await f.admin.from('team_entries').insert(made.teams.map((team_id) => ({ team_id, season_id: made.season }))));
}, 60000);

afterAll(async () => {
  if (!f?.admin) return;
  const { data: all } = await f.admin.from('matches').select('id').eq('season_id', made.season);
  for (const m of all ?? []) await f.admin.from('matches').delete().eq('id', m.id);
  await f.admin.from('competition_stages').delete().eq('season_id', made.season);
  await f.admin.from('team_entries').delete().eq('season_id', made.season);
  for (const t of made.teams) await f.admin.from('teams').delete().eq('id', t);
  await f.admin.from('seasons').delete().eq('id', made.season);
  await f.admin.from('divisions').delete().eq('id', made.division);
  for (const u of f.users) await f.admin.auth.admin.deleteUser(u);
}, 60000);

describe('two pools of three feeding a four-team knockout', () => {
  let poolsId = '';
  let knockoutId = '';

  it('refuses anyone but a dictator', async () => {
    const normal = (await account(f, 'pools-normal')).token;
    expect((await call('competitionGroups', 'PUT', `${base()}/stages/${made.season}/groups`, normal, { id: made.season, stage: made.season }, { groups: [] })).status).toBe(403);
    expect((await call('competitionFixtures', 'POST', `${base()}/stages/${made.season}/fixtures`, null, { id: made.season, stage: made.season }, {})).status).toBe(401);
  });

  it('saves the stages, the pools and the fixtures', async () => {
    const stages = await call('competitionStages', 'PUT', `${base()}/stages`, dictator, season(), { stages: [
      { kind: 'groups', name: 'Pools', rules: { advance_per_group: 1 }, best_placed: { rank: 2, count: 2 } },
      { kind: 'knockout', name: 'Knockout' },
    ] });
    expect(stages.status).toBe(200);
    poolsId = stageOf(stages, 'groups').id;
    knockoutId = stageOf(stages, 'knockout').id;
    const [t1, t2, t3, t4, t5, t6] = made.teams;
    const groups = await call('competitionGroups', 'PUT', `${base()}/stages/${poolsId}/groups`, dictator, { id: made.season, stage: poolsId },
      { groups: [{ code: 'A', name: 'Pool A', team_ids: [t1, t2, t3] }, { code: 'B', name: 'Pool B', team_ids: [t4, t5, t6] }] });
    expect(groups.status).toBe(200);
    expect(stageOf(groups, 'groups').groups.map((g: { code: string }) => g.code)).toEqual(['A', 'B']);
    const fixtures = await call('competitionFixtures', 'POST', `${base()}/stages/${poolsId}/fixtures`, dictator, { id: made.season, stage: poolsId }, { legs: 1 });
    expect(fixtures.body.data.created).toBe(6);
    const again = await call('competitionFixtures', 'POST', `${base()}/stages/${poolsId}/fixtures`, dictator, { id: made.season, stage: poolsId }, {});
    expect(again.status).not.toBe(200);
  });

  it('builds the knockout from the owner\'s table: pool winners against the best runners-up', async () => {
    const win = (group: string) => ({ kind: 'group', stage: poolsId, group, rank: 1 });
    const best = (place: number) => ({ kind: 'best', stage: poolsId, rank: 2, place });
    const built = await call('competitionBuild', 'POST', `${base()}/stages/${knockoutId}/bracket`, dictator, { id: made.season, stage: knockoutId },
      { style: 'fixed', pairs: [[win('A'), best(2)], [win('B'), best(1)]] });
    expect(built.status).toBe(200);
    expect(stageOf(built, 'knockout').slots.map((s: { code: string }) => s.code)).toEqual(['SF1', 'SF2', 'F']);
    const twice = await call('competitionBuild', 'POST', `${base()}/stages/${knockoutId}/bracket`, dictator, { id: made.season, stage: knockoutId }, { style: 'seeded' });
    expect(twice.status).not.toBe(200);
  });

  it('waits for the pools, then names the qualifiers and fills the semi-finals', async () => {
    const before = await call('competitionWorkspace', 'GET', base(), dictator, season());
    expect(before.body.data.competition.proposals).toEqual([]);
    expect(stageOf(before, 'knockout').slots[0].home.expected).toBeNull();

    // In each pool the first team beats the others and the second beats the third, all 1-0.
    const matches = must(await f.admin.from('matches').select('id, home_team_id, away_team_id').eq('stage_id', poolsId)) as { id: string; home_team_id: string; away_team_id: string }[];
    const rank = (team: string) => made.teams.indexOf(team) % 3;
    for (const m of matches) {
      const homeWins = rank(m.home_team_id) < rank(m.away_team_id);
      must(await f.admin.from('match_events').insert({ match_id: m.id, team_id: homeWins ? m.home_team_id : m.away_team_id, kind: 'goal', source: 'migration' }));
      must(await f.admin.from('matches').update({ status: 'completed' }).eq('id', m.id));
    }
    const after = await call('competitionWorkspace', 'GET', base(), dictator, season());
    const pools = stageOf(after, 'groups');
    expect(pools.groups.map((g: { table: { teamId: string }[] }) => g.table[0].teamId)).toEqual([made.teams[0], made.teams[3]]);
    expect(pools.best.rows).toHaveLength(2);
    expect(pools.best.needsLots).toBe(false);
    expect(after.body.data.competition.proposals).toEqual([]);
    expect(pools.best.rows.every((row: { seedPending: boolean }) => row.seedPending)).toBe(true);
    const [, runner, third] = made.teams;
    const corrected = matches.find((m) => [m.home_team_id, m.away_team_id].includes(runner)
      && [m.home_team_id, m.away_team_id].includes(third))!;
    must(await f.admin.from('match_events').insert({ match_id: corrected.id, team_id: runner, kind: 'goal', source: 'migration' }));

    const filled = await call('competitionFill', 'POST', `${base()}/fill`, dictator, season(), {});
    expect(filled.status).toBe(200);
    const semis = stageOf(filled, 'knockout').slots;
    expect(semis[0].home.teamId).toBe(made.teams[0]);
    expect(semis[1].home.teamId).toBe(made.teams[3]);
    expect([semis[0].away.teamId, semis[1].away.teamId].sort()).toEqual([made.teams[1], made.teams[4]].sort());
  });

  it('lets the dictator order the best-placed table by hand, and the public standings show the pools', async () => {
    const [, t2, , , t5] = made.teams;
    const ordered = await call('competitionOverrides', 'PUT', `${base()}/stages/${poolsId}/overrides`, dictator, { id: made.season, stage: poolsId },
      { scope: 'best', team_ids: [t5, t2], reason: 'drawn by lots' });
    expect(ordered.status).toBe(200);
    expect(stageOf(ordered, 'groups').best.rows.map((r: { teamId: string }) => r.teamId)).toEqual([t5, t2]);
    const bad = await call('competitionOverrides', 'PUT', `${base()}/stages/${poolsId}/overrides`, dictator, { id: made.season, stage: poolsId }, { scope: 'A', team_ids: [t5] });
    expect(bad.status).toBe(400);

    const standings = await import('../../src/handlers/standings');
    const response = await standings.GET(new Request(`http://localhost/api/standings?division=${tag}&season=cup`));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.data.competition.stages[0].kind).toBe('groups');
    expect(body.data.competition.stages[0].groups).toHaveLength(2);
    expect(body.data.competition.conflicts).toBeUndefined();
  });
});
