// Group: api-services. Team lineups through the real routes and THIS repository's local Supabase stack: a captain keeps a
// private draft, submits from 30 minutes before kickoff, and both lineups publish together; wrong-team, duplicate,
// incomplete and out-of-squad choices are refused without touching the roster; after kickoff only a dictator can
// change a lineup; a reschedule keeps a public lineup and moves the window.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { account, cleanup, startFixture, world, type Roles } from '../roles/fixture';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

let f: Roles;
let match = '';
let entries: string[] = [];
const tokens: Record<string, string | null> = {};
const home: string[] = [];
const away: string[] = [];
const tag = `lu${Date.now().toString(36)}`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const must = (r: { data: any; error: { message: string } | null }): any => {
  if (r.error) throw new Error(r.error.message);
  return r.data;
};

async function call(name: 'matchLineups' | 'matchLineupSave' | 'captainLineupFixtures', method: string, token: string | null, params: Record<string, string>, body?: unknown) {
  const mod = await import('../../src/lineups');
  const route = (mod[name] as Record<string, (r: Request, c: { params: Promise<unknown> }) => Promise<Response>>)[method];
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await route(new Request('http://localhost/api/x', { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), { params: Promise.resolve(params) });
  return { status: res.status, body: await res.json() };
}
const read = (token: string | null) => call('matchLineups', 'GET', token, { id: match });
const save = (who: string, side: 0 | 1, slots: (string | null)[], submit = false, formation = '1-2-2') =>
  call('matchLineupSave', 'PUT', tokens[who], { id: match, entry: entries[side] }, { formation, slots, submit });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const team = (answer: any, side: string) => answer.body.data.teams.find((t: any) => t.side === side);
const kickoff = async (offsetMinutes: number) => { must(await f.admin.from('matches').update({ date: new Date(Date.now() + offsetMinutes * 60_000).toISOString() }).eq('id', match)); };

beforeAll(async () => {
  f = startFixture();
  Object.assign(process.env, { SUPABASE_URL: f.keys.url, SUPABASE_PUBLISHABLE_KEY: f.keys.publishable, SUPABASE_SECRET_KEY: f.keys.secret });
  const w = await world(f, tag);
  match = w.matches[0];
  entries = w.entries.cur;
  let dictatorDb: Awaited<ReturnType<typeof account>>['db'] | undefined;
  for (const [who, grants] of [['dictator', ['dictator']], ['homeCaptain', ['captain']], ['awayCaptain', ['captain']], ['scorer', ['scorer']], ['normal', []]] as const) {
    const made = await account(f, `lu-${who}`, [...grants]);
    tokens[who] = made.token;
    if (who === 'dictator') dictatorDb = made.db;
  }
  tokens.out = null;
  const users = await Promise.all(['homeCaptain', 'awayCaptain'].map(async (who) => {
    const { data } = await f.admin.auth.getUser(tokens[who]!);
    return data.user!.id;
  }));
  must(await f.admin.from('captain_assignments').insert([
    { team_entry_id: entries[0], user_id: users[0] }, { team_entry_id: entries[1], user_id: users[1] },
  ]));
  // Players need a verified account and are added to a roster through the dictator's functions.
  for (const [side, list] of [[0, home], [1, away]] as const) {
    for (let i = 0; i < 6; i += 1) {
      const user = must(await f.admin.auth.admin.createUser({ email: `${tag}-${side}${i}@iiitkottayam.ac.in`, email_confirm: true }));
      f.users.push(user.user.id);
      const player = must(await dictatorDb!.rpc('create_player_for_account', {
        p_user: user.user.id, p_team_entry_id: entries[side], p_first_name: `L${side}${i}`, p_last_name: tag, p_jersey_number: i + 1,
      }));
      list.push(typeof player === 'string' ? player : player.id ?? player.player_id);
    }
  }
});

afterAll(async () => {
  if (match) await f.admin.from('matches').delete().eq('id', match);
  const ids = [...home, ...away];
  if (ids.length) {
    await f.admin.from('match_lineup_slots').delete().in('player_id', ids);
    await f.admin.from('roster_memberships').delete().in('player_id', ids);
    await f.admin.from('players').delete().in('id', ids);
  }
  await cleanup(f);
});

describe('lineups', () => {
  it('keeps a draft private, and refuses what is not allowed', async () => {
    expect((await save('homeCaptain', 0, home.slice(0, 5))).status).toBe(200);
    expect(team(await read(null), 'home').formation).toBeUndefined();
    expect(team(await read(tokens.awayCaptain), 'home').formation).toBeUndefined();
    const own = team(await read(tokens.homeCaptain), 'home');
    expect(own.slots).toHaveLength(5);
    expect(own.roster).toHaveLength(6);
    expect(team(await read(null), 'home').roster).toBeUndefined();

    for (const who of ['awayCaptain', 'scorer', 'normal']) expect((await save(who, 0, home.slice(0, 5))).status).toBe(403);
    expect((await save('out', 0, home.slice(0, 5))).status).toBe(401);
    expect((await save('homeCaptain', 1, away.slice(0, 5))).status).toBe(403);

    const dup = await save('homeCaptain', 0, [home[0], home[0], home[1], home[2], home[3]]);
    expect(dup.status).toBe(400);
    expect(dup.body.message).toMatch(/only one position/);
    const outside = await save('homeCaptain', 0, [home[0], home[1], home[2], home[3], away[0]]);
    expect(outside.status).toBe(400);
    expect(outside.body.message).toMatch(/squad/);
    expect((await save('homeCaptain', 0, home.slice(0, 4))).status).toBe(400);
    expect((await save('homeCaptain', 0, home.slice(0, 5), false, '1-9-9')).status).toBe(400);
    const roster = must(await f.admin.from('roster_memberships').select('player_id').eq('team_entry_id', entries[0]));
    expect(roster).toHaveLength(6);

    const early = await save('homeCaptain', 0, home.slice(0, 5), true);
    expect(early.status).toBe(403);
    expect(early.body.message).toMatch(/30 minutes before kickoff/);
  });

  it('supports the three formations', async () => {
    const eleven = Array.from({ length: 11 }, (_, i) => home[i % 6]);
    expect((await save('homeCaptain', 0, eleven, false, '1-4-3-3')).status).toBe(400); // duplicates
    const view = await read(tokens.homeCaptain);
    expect(view.body.data.formations.map((x: { key: string; size: number }) => `${x.key}:${x.size}`)).toEqual(['1-2-2:5', '1-3-3-2:9', '1-4-3-3:11']);
  });

  it('publishes both lineups together once both are submitted in the window', async () => {
    await kickoff(20);
    expect((await save('homeCaptain', 0, [...home.slice(0, 4), null], true)).status).toBe(400);
    expect((await save('homeCaptain', 0, home.slice(0, 5), true)).status).toBe(200);
    expect(team(await read(null), 'home').state).toBe('waiting');
    expect(team(await read(tokens.homeCaptain), 'home').mine_status).toBe('submitted');
    expect((await save('awayCaptain', 1, away.slice(0, 5), true)).status).toBe(200);
    const visitor = await read(null);
    expect(team(visitor, 'home').state).toBe('published');
    expect(team(visitor, 'away').slots).toHaveLength(5);
    expect((await call('captainLineupFixtures', 'GET', tokens.homeCaptain, { id: entries[0] })).body.data[0]).toMatchObject({ match_id: match, lineup_status: 'submitted', published: true });
    expect((await call('captainLineupFixtures', 'GET', tokens.awayCaptain, { id: entries[0] })).status).toBe(403);
  });

  it('keeps the public lineup when the match is rescheduled and refuses edits outside the new window', async () => {
    await kickoff(180);
    expect(team(await read(null), 'home').state).toBe('published');
    expect((await save('homeCaptain', 0, home.slice(1, 6))).status).toBe(403);
    const slots = team(await read(null), 'home').slots.map((s: { player_id: string }) => s.player_id);
    expect(slots).toEqual(home.slice(0, 5));
  });

  it('locks captains at kickoff, lets a dictator override, and shows a missing lineup', async () => {
    await kickoff(-1);
    expect((await save('homeCaptain', 0, home.slice(0, 5))).status).toBe(403);
    expect((await save('dictator', 0, home.slice(1, 6))).status).toBe(200);
    expect(team(await read(null), 'home').slots.map((s: { player_id: string }) => s.player_id)).toEqual(home.slice(1, 6));
    // A second match that has started, with only the home lineup (a dictator submits it): the away side shows as missing.
    const second = f.made.matches[1];
    must(await f.admin.from('matches').update({ date: new Date(Date.now() - 60_000).toISOString() }).eq('id', second));
    const only = await call('matchLineupSave', 'PUT', tokens.dictator, { id: second, entry: entries[1] }, { formation: '1-2-2', slots: home.slice(0, 5).map((_, i) => away[i]), submit: true });
    expect(only.status).toBe(200);
    const after = await call('matchLineups', 'GET', null, { id: second });
    expect(team(after, 'home').state).toBe('published'); // the second match is the reverse fixture
    expect(team(after, 'away').state).toBe('missing');
  });
});
