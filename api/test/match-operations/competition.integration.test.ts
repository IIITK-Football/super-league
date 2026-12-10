// Group: match-operations. Stages and brackets through the real routes and THIS repository's local Supabase stack:
// only a dictator configures them; a remap keeps the slot; ties wait for penalties; advancement fills the next round
// on request; a correction that changes a played downstream tie keeps its result and is flagged for the dictator, who
// keeps it or replaces it. The public standings show the bracket from its slots.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { account, startFixture, type Roles } from '../roles/fixture';
import { handler } from '../handler';

let f: Roles;
let dictator: string;
const made = { division: '', season: '', teams: [] as string[], matches: [] as string[] };
const tag = `comp-${Date.now().toString(36)}`;
const base = () => `http://localhost/api/admin/seasons/${made.season}/competition`;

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
const get = (token: string | null) => call('competitionWorkspace', 'GET', base(), token, { id: made.season });
const id = { id: '' };

async function goals(match: string, team: string, n: number) {
  for (let i = 0; i < n; i += 1) must(await f.admin.from('match_events').insert({ match_id: match, team_id: team, kind: 'goal', source: 'migration' }));
}
const finish = async (match: string, extra: Record<string, unknown> = {}) => must(await f.admin.from('matches').update({ status: 'completed', ...extra }).eq('id', match));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const slotOf = (body: any, code: string) => body.data.competition.stages.find((s: any) => s.kind === 'knockout').slots.find((s: any) => s.code === code);

beforeAll(async () => {
  f = startFixture();
  Object.assign(process.env, { SUPABASE_URL: f.keys.url, SUPABASE_PUBLISHABLE_KEY: f.keys.publishable, SUPABASE_SECRET_KEY: f.keys.secret });
  dictator = (await account(f, 'comp-dictator', ['dictator'])).token;
  made.division = must(await f.admin.from('divisions').insert({ visibility: 'public', slug: tag, name: `Competition ${tag}` }).select('id').single()).id;
  made.season = must(await f.admin.from('seasons').insert({ visibility: 'public', division_id: made.division, slug: 'cup', name: 'Cup', status: 'active', is_current: true }).select('id').single()).id;
  id.id = made.season;
  const teams = must(await f.admin.from('teams').insert(['A', 'B', 'C', 'D'].map((n) => ({ name: `${tag} ${n}` }))).select('id, name')) as { id: string; name: string }[];
  teams.sort((a, b) => a.name.localeCompare(b.name));
  made.teams = teams.map((t) => t.id);
  must(await f.admin.from('team_entries').insert(made.teams.map((team_id) => ({ team_id, season_id: made.season }))));
  const [a, b, c, d] = made.teams;
  const rows = must(await f.admin.from('matches').insert([
    { home_team_id: a, away_team_id: b, season_id: made.season, status: 'scheduled', date: '2026-12-20T10:00:00Z' },
    { home_team_id: c, away_team_id: d, season_id: made.season, status: 'scheduled', date: '2026-12-20T12:00:00Z' },
    { home_team_id: b, away_team_id: a, season_id: made.season, status: 'scheduled', date: '2026-12-21T10:00:00Z' },
  ]).select('id')) as { id: string }[];
  made.matches = rows.map((r) => r.id);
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

describe('who configures stages and brackets', () => {
  it('refuses captains, scorers, normal accounts and visitors, reading and writing', async () => {
    const captain = (await account(f, 'comp-captain', ['captain'])).token;
    const scorer = await account(f, 'comp-scorer', ['scorer']);
    must(await f.admin.from('scorer_assignments').insert({ user_id: scorer.id, season_id: made.season }));
    const normal = (await account(f, 'comp-normal')).token;
    for (const token of [captain, scorer.token, normal]) {
      expect((await get(token)).status).toBe(403);
      expect((await call('competitionStages', 'PUT', `${base()}/stages`, token, id, { stages: [{ kind: 'league', name: 'L' }] })).status).toBe(403);
    }
    expect((await get(null)).status).toBe(401);
    expect((await call('competitionFill', 'POST', `${base()}/fill`, null, id, {})).status).toBe(401);
    expect(must(await f.admin.from('competition_stages').select('id').eq('season_id', made.season))).toEqual([]);
  });

  it('a dictator reads the implicit stage of a season without stages', async () => {
    const res = await get(dictator);
    expect(res.status).toBe(200);
    expect(res.body.data.competition).toMatchObject({ implicit: true, format: 'league', stages: [{ kind: 'league', id: null }] });
  });
});

describe('a knockout season', () => {
  it('saves its stage and bracket, and the format follows', async () => {
    const saved = await call('competitionStages', 'PUT', `${base()}/stages`, dictator, id, { stages: [{ kind: 'knockout', name: 'Cup' }] });
    expect(saved.status).toBe(200);
    expect(must(await f.admin.from('seasons').select('format').eq('id', made.season).single()).format).toBe('knockout');
    const stage = saved.body.data.stages[0].id;
    const slots = await call('competitionSlots', 'PUT', `${base()}/stages/${stage}/slots`, dictator, { id: made.season, stage }, { slots: [
      { code: 'SF1', round_label: 'Semi-finals', round_order: 1, position: 1 },
      { code: 'SF2', round_label: 'Semi-finals', round_order: 1, position: 2 },
      { code: 'F', round_label: 'Final', round_order: 2, position: 1, home_source: { kind: 'winner', slot: 'SF1' }, away_source: { kind: 'winner', slot: 'SF2' } },
    ] });
    expect(slots.status).toBe(200);
    const bad = await call('competitionSlots', 'PUT', `${base()}/stages/${stage}/slots`, dictator, { id: made.season, stage }, { slots: [
      { code: 'F', round_label: 'Final', round_order: 1, position: 1, home_source: { kind: 'winner', slot: 'SF9' } }] });
    expect(bad.status).toBe(400);
    expect(bad.body.message).toMatch(/no slot SF9/);
  });

  it('maps fixtures, and a remap or a reschedule keeps every slot', async () => {
    const before = (await get(dictator)).body;
    const sf1 = slotOf(before, 'SF1');
    const sf2 = slotOf(before, 'SF2');
    const map = (slot: string, match: string | null) => call('competitionSlotMatch', 'PUT', `${base()}/slots/${slot}/match`, dictator, { id: made.season, slot }, { match_id: match });
    expect((await map(sf1.id, made.matches[2])).status).toBe(200);
    expect((await map(sf2.id, made.matches[1])).status).toBe(200);
    const remapped = await map(sf1.id, made.matches[0]);
    expect(remapped.status).toBe(200);
    expect(slotOf(remapped.body, 'SF1')).toMatchObject({ id: sf1.id, code: 'SF1', position: 1, matchId: made.matches[0] });
    // The unmapped fixture stays in the season with its stage.
    expect(remapped.body.data.matches.find((m: { id: string }) => m.id === made.matches[2]).stage_id).toBe(remapped.body.data.stages[0].id);

    must(await f.admin.from('matches').update({ date: '2026-12-01T09:00:00Z' }).eq('id', made.matches[1]));
    const after = (await get(dictator)).body;
    const pick = (b: unknown) => ['SF1', 'SF2', 'F'].map((c) => { const s = slotOf(b, c); return [s.id, s.matchId, s.home.teamId, s.away.teamId]; });
    expect(pick(after)).toEqual(pick(remapped.body));

    const other = must(await f.admin.from('seasons').insert({ visibility: 'public', division_id: made.division, slug: 'other', name: 'Other' }).select('id').single()).id;
    const stray = must(await f.admin.from('matches').insert({ season_id: other, status: 'scheduled' }).select('id').single()).id;
    expect((await map(sf1.id, stray)).status).toBe(400);
    await f.admin.from('matches').delete().eq('id', stray);
    await f.admin.from('seasons').delete().eq('id', other);
  });

  it('places a fixture in a stage or the default, but requires remapping a bracket slot first', async () => {
    const loaded = (await get(dictator)).body.data;
    const stage = loaded.stages[0].id;
    const assign = (match: string, stage_id: string | null, token = dictator) =>
      call('competitionMatchStage', 'PUT', `${base()}/matches/${match}/stage`, token, { id: made.season, match }, { stage_id });
    const unassigned = await assign(made.matches[2], null);
    expect(unassigned.status).toBe(200);
    expect(unassigned.body.data.matches).toContainEqual(expect.objectContaining({ id: made.matches[2], stage_id: null }));
    const assigned = await assign(made.matches[2], stage);
    expect(assigned.status).toBe(200);
    expect(assigned.body.data.matches).toContainEqual(expect.objectContaining({ id: made.matches[2], stage_id: stage }));
    expect((await assign(made.matches[0], null)).status).toBe(400);
    expect((await assign(crypto.randomUUID(), stage)).status).toBe(404);
    expect((await assign(made.matches[2], stage, (await account(f, 'comp-assignment-captain', ['captain'])).token)).status).toBe(403);
  });

  it('keeps a level tie pending until penalties decide it, and refuses penalties on an unlevel score', async () => {
    const [a, b, c, d] = made.teams;
    await goals(made.matches[0], a, 1);
    await goals(made.matches[0], b, 1);
    await finish(made.matches[0]);
    let body = (await get(dictator)).body;
    expect(slotOf(body, 'SF1')).toMatchObject({ state: 'level', winnerId: null });
    expect(slotOf(body, 'F').home).toMatchObject({ teamId: null, label: 'Winner of SF1' });

    expect((await f.admin.from('matches').update({ home_penalties: 3, away_penalties: 3 }).eq('id', made.matches[0])).error?.code).toBe('23514');
    await finish(made.matches[0], { home_penalties: 5, away_penalties: 4 });
    await goals(made.matches[1], c, 2);
    expect((await f.admin.from('matches').update({ home_penalties: 1, away_penalties: 0 }).eq('id', made.matches[1])).error?.code).toBe('23514');
    body = (await get(dictator)).body;
    expect(slotOf(body, 'SF1')).toMatchObject({ state: 'decided', winnerId: a });
    expect(slotOf(body, 'SF2')).toMatchObject({ state: 'scheduled', winnerId: null }); // two goals, still unfinished
    await finish(made.matches[1]);
    body = (await get(dictator)).body;
    expect(slotOf(body, 'F')).toMatchObject({ state: 'unscheduled', home: { teamId: a }, away: { teamId: c } });
    expect(body.data.competition.proposals).toEqual([expect.objectContaining({ code: 'F', home: a, away: c, matchId: null })]);
    void d;
  });

  it('fills the next round on request, and the public standings show it from the slots', async () => {
    const [a, , c] = made.teams;
    const filled = await call('competitionFill', 'POST', `${base()}/fill`, dictator, id, {});
    expect(filled.status).toBe(200);
    expect(filled.body.data.filled).toEqual(['F']);
    const final = slotOf(filled.body, 'F');
    expect(final.matchId).toBeTruthy();
    made.matches.push(final.matchId);
    expect(must(await f.admin.from('matches').select('home_team_id, away_team_id, status').eq('id', final.matchId).single()))
      .toEqual({ home_team_id: a, away_team_id: c, status: 'scheduled' });
    expect(filled.body.data.competition.proposals).toEqual([]);

    const { GET } = await handler('standings');
    const res = await GET(new Request(`http://localhost/api/standings?division=${tag}&season=cup`));
    const pub = await res.json();
    expect(res.status).toBe(200);
    expect(pub.data.competition).not.toHaveProperty('conflicts');
    expect(pub.data.competition.stages.map((s: { kind: string }) => s.kind)).toEqual(['knockout']);
    expect(slotOf(pub, 'SF1').match).toMatchObject({ home_penalties: 5, away_penalties: 4 });
    expect(pub.data.bracketMatches.length).toBe(4);
  });

  it('flags a correction that changes a played downstream tie, keeping its result, until the dictator decides', async () => {
    const [a, , c, d] = made.teams;
    const finalId = made.matches[3];
    await goals(finalId, a, 1);
    must(await f.admin.from('matches').update({ status: 'live' }).eq('id', finalId));

    // SF2 is corrected: C's goals are voided and D scores three. D, not C, won the semi-final.
    must(await f.admin.from('match_events').update({ voided_at: new Date().toISOString(), void_reason: 'Wrong team' }).eq('match_id', made.matches[1]));
    await goals(made.matches[1], d, 3);
    const body = (await get(dictator)).body;
    expect(body.data.competition.conflicts).toEqual([{ slotId: slotOf(body, 'F').id, code: 'F', matchId: finalId,
      expected: { home: a, away: d }, actual: { home: a, away: c } }]);
    expect(must(await f.admin.from('matches').select('home_team_id, away_team_id, home_score, status').eq('id', finalId).single()))
      .toEqual({ home_team_id: a, away_team_id: c, home_score: 1, status: 'live' });
    const refused = await call('competitionFill', 'POST', `${base()}/fill`, dictator, id, { slot_id: slotOf(body, 'F').id });
    expect(refused.status).toBe(400);

    const slot = slotOf(body, 'F').id;
    const decide = (decision: string) => call('competitionDecision', 'POST', `${base()}/slots/${slot}/decision`, dictator, { id: made.season, slot }, { decision });
    const captain = (await account(f, 'comp-captain-2', ['captain'])).token;
    expect((await call('competitionDecision', 'POST', `${base()}/slots/${slot}/decision`, captain, { id: made.season, slot }, { decision: 'keep' })).status).toBe(403);

    const replaced = await decide('replace');
    expect(replaced.status).toBe(200);
    made.matches.push(replaced.body.data.match_id);
    expect(slotOf(replaced.body, 'F')).toMatchObject({ matchId: replaced.body.data.match_id, decision: 'replace', home: { teamId: a }, away: { teamId: d } });
    expect(replaced.body.data.competition.conflicts).toEqual([]);
    // The played final keeps its teams, its goal and its stage.
    expect(must(await f.admin.from('matches').select('home_team_id, away_team_id, home_score, stage_id').eq('id', finalId).single()))
      .toEqual({ home_team_id: a, away_team_id: c, home_score: 1, stage_id: replaced.body.data.stages[0].id });
    const { data: audit } = await f.admin.from('audit_log').select('changes').eq('table_name', 'bracket_slots').eq('record_id', slot);
    expect((audit ?? []).some((r: { changes: Record<string, unknown> }) => 'decision' in r.changes)).toBe(true);

    // Put the played final back in the slot: the conflict returns, and "keep" pins it.
    await call('competitionSlotMatch', 'PUT', `${base()}/slots/${slot}/match`, dictator, { id: made.season, slot }, { match_id: finalId });
    expect((await get(dictator)).body.data.competition.conflicts.map((x: { code: string }) => x.code)).toEqual(['F']);
    const kept = await decide('keep');
    expect(kept.status).toBe(200);
    expect(slotOf(kept.body, 'F')).toMatchObject({ manual: true, decision: 'keep', home: { teamId: a }, away: { teamId: c } });
    expect(kept.body.data.competition.conflicts).toEqual([]);
    expect((await decide('keep')).status).toBe(400);
  });
});
