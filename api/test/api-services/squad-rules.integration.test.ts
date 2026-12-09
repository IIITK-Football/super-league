// Group: api-services. Squad composition rules and the scouting profile through the real routes and THIS repository's
// local Supabase stack: only a dictator sets a season's rules; a captain sees how their team stands (counts only);
// another captain, a scorer, a normal account and a visitor are refused; a bad rule is refused with a readable reason;
// the scouting profile needs an account with a player. (A refused signing on every path is covered by pgTAP and the UI
// walkthrough, which register real applicants.)
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { account, cleanup, startFixture, world, type Roles } from '../roles/fixture';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

let f: Roles;
let season = '';
let entries: string[] = [];
const tokens: Record<string, string | null> = {};
const tag = `sr${Date.now().toString(36)}`;

async function call(name: 'squadRulesAdmin' | 'squadRuleStatus' | 'scoutingProfile', method: string, token: string | null, params: Record<string, string>, body?: unknown, search = '') {
  const mod = await import('../../src/squadRules');
  const route = (mod[name] as Record<string, (r: Request, c: { params: Promise<unknown> }) => Promise<Response>>)[method];
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await route(new Request(`http://localhost/api/x${search}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), { params: Promise.resolve(params) });
  return { status: res.status, body: await res.json() };
}
const rules = [{ kind: 'roll_prefix_min', prefix: '2026', min: 2 }, { kind: 'rating_cap', rating: 80, max: 1 }];

beforeAll(async () => {
  f = startFixture();
  Object.assign(process.env, { SUPABASE_URL: f.keys.url, SUPABASE_PUBLISHABLE_KEY: f.keys.publishable, SUPABASE_SECRET_KEY: f.keys.secret });
  const w = await world(f, tag);
  season = w.seasons.cur;
  entries = w.entries.cur;
  for (const [who, grants] of [['dictator', ['dictator']], ['captain', ['captain']], ['other', ['captain']], ['scorer', ['scorer']], ['normal', []]] as const) {
    tokens[who] = (await account(f, `sr-${who}`, [...grants])).token;
  }
  tokens.out = null;
  const { data } = await f.admin.auth.getUser(tokens.captain!);
  const { error } = await f.admin.from('captain_assignments').insert({ team_entry_id: entries[0], user_id: data.user!.id });
  if (error) throw new Error(error.message);
});

afterAll(async () => { await cleanup(f); });

describe('squad rules', () => {
  it('lets only a dictator read and set a season’s rules', async () => {
    for (const who of ['captain', 'other', 'scorer', 'normal']) {
      expect((await call('squadRulesAdmin', 'GET', tokens[who], { id: season })).status).toBe(403);
      expect((await call('squadRulesAdmin', 'PUT', tokens[who], { id: season }, { rules })).status).toBe(403);
    }
    expect((await call('squadRulesAdmin', 'GET', null, { id: season })).status).toBe(401);
    expect((await call('squadRulesAdmin', 'PUT', null, { id: season }, { rules })).status).toBe(401);
    const saved = await call('squadRulesAdmin', 'PUT', tokens.dictator, { id: season }, { rules });
    expect(saved.status).toBe(200);
    expect(saved.body.data.map((r: { label: string }) => r.label)).toEqual(['At least 2 players with a roll number starting 2026', 'At most 1 player rated 80 or higher']);
    expect((await call('squadRulesAdmin', 'GET', tokens.dictator, { id: season })).body.data).toHaveLength(2);
  });

  it('refuses a rule that cannot work, with the reason', async () => {
    const tooMany = await call('squadRulesAdmin', 'PUT', tokens.dictator, { id: season }, { rules: [{ kind: 'roll_prefix_min', prefix: '2026', min: 30 }] });
    expect(tooMany.status).toBe(400);
    expect(tooMany.body.message).toMatch(/at most 12 players/);
    expect((await call('squadRulesAdmin', 'PUT', tokens.dictator, { id: season }, { rules: [{ kind: 'nope' }] })).status).toBe(400);
    expect((await call('squadRulesAdmin', 'PUT', tokens.dictator, { id: season }, { rules: 'x' })).status).toBe(400);
    expect((await call('squadRulesAdmin', 'GET', tokens.dictator, { id: season })).body.data).toHaveLength(2); // the failed save changed nothing
  });

  it('shows a captain only counts against the rules', async () => {
    const status = await call('squadRuleStatus', 'GET', tokens.captain, { id: entries[0] });
    expect(status.status).toBe(200);
    expect(status.body.data).toEqual([
      expect.objectContaining({ kind: 'roll_prefix_min', have: 0, target: 2, ok: false }),
      expect.objectContaining({ kind: 'rating_cap', have: 0, target: 1, ok: true }),
    ]);
    expect(JSON.stringify(status.body)).not.toMatch(/roll_number|phone|hostel/);
    expect((await call('squadRuleStatus', 'GET', tokens.other, { id: entries[0] })).status).toBe(403);
    expect((await call('squadRuleStatus', 'GET', tokens.normal, { id: entries[0] })).status).toBe(403);
    expect((await call('squadRuleStatus', 'GET', null, { id: entries[0] })).status).toBe(401);
  });

  it('needs an account with a player for the scouting profile', async () => {
    await f.admin.from('season_sections').upsert({ season_id: season, section_key: 'registration', enabled: true, nav_visible: true }, { onConflict: 'season_id,section_key' });
    const scope = `?division=${tag}&season=cur`;
    expect((await call('scoutingProfile', 'GET', null, {}, undefined, scope)).status).toBe(401);
    expect((await call('scoutingProfile', 'PUT', null, {}, { looking_for: 'x', listed: true }, scope)).status).toBe(401);
    expect((await call('scoutingProfile', 'PUT', tokens.normal, {}, { looking_for: 'x' }, scope)).status).toBe(400);
  });
});
