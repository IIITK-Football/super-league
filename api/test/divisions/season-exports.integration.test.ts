// Group: divisions. A season's exports and integrity report through the real handlers against THIS repository's local
// Supabase stack: only a dictator exports or reads the report; an export's rows equal the applicants list under the same
// filters; private answers and account data never leave in the wrong hands or the wrong columns; a spreadsheet formula
// is neutralised; every download is recorded in the audit history.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { spawnSync } from 'node:child_process';
import { clients, localKeys, uniqueEmail } from '../auth/local-supabase';

// Applications are written only by the registration functions; a direct local session sets them up in any state.
const DB = `postgresql://postgres:postgres@127.0.0.1:${54322 + (({ a: 100, b: 200, c: 300 } as Record<string, number>)[process.env.SL_STREAM ?? ''] ?? 0)}/postgres`;
function insertApplications(rows: Record<string, unknown>[]) {
  const json = JSON.stringify(rows.map((r) => ({ id: crypto.randomUUID(), revision: 0, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...r }))).replace(/'/g, "''");
  const sql = `INSERT INTO public.player_applications SELECT (jsonb_populate_record(NULL::public.player_applications, e)).* FROM jsonb_array_elements('${json}'::jsonb) e`;
  const res = spawnSync('psql', [DB, '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-c', sql], { encoding: 'utf8' });
  if (res.status !== 0) throw new Error(res.stderr);
}

let admin: SupabaseClient;
let anon: () => SupabaseClient;
const users: Record<string, string> = {};
const tokens: Record<string, string> = {};
let divisionId = '';
let seasonId = '';
const slug = `exp-${Date.now().toString(36)}`;

async function call(role: string | null, route: 'seasonExportSummary' | 'seasonExportDownload', kind = '', query = '') {
  const handlers = (await import('../../src/seasonExports')) as any;
  const response = await handlers[route].GET(new Request(`http://localhost/api/admin/seasons/${seasonId}/exports${kind ? `/${kind}` : ''}${query}`, {
    headers: role ? { Authorization: `Bearer ${tokens[role]}` } : {},
  }), { params: Promise.resolve({ id: seasonId, kind }) });
  return response;
}
const list = async (query: string) => {
  const handlers = (await import('../../src/registrationApplications')) as any;
  const response = await handlers.registrationApplications.GET(new Request(`http://localhost/x${query}`, { headers: { Authorization: `Bearer ${tokens.dictator}` } }), { params: Promise.resolve({ id: seasonId }) });
  return (await response.json()).data.applications as unknown[];
};

beforeAll(async () => {
  const keys = localKeys();
  Object.assign(process.env, { SUPABASE_URL: keys.url, SUPABASE_PUBLISHABLE_KEY: keys.publishable, SUPABASE_SECRET_KEY: keys.secret });
  ({ admin, anon } = clients(keys));
  for (const role of ['dictator', 'captain', 'normal', 'alice', 'bob', 'cara']) {
    const email = uniqueEmail(`exp-${role}`);
    const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
    if (error) throw error;
    users[role] = data.user.id;
    if (['dictator', 'captain'].includes(role)) await admin.from('user_roles').insert({ user_id: data.user.id, role });
    const link = await admin.auth.admin.generateLink({ type: 'magiclink', email });
    const verified = await anon().auth.verifyOtp({ token_hash: link.data.properties!.hashed_token, type: 'magiclink' });
    if (verified.error) throw verified.error;
    tokens[role] = verified.data.session!.access_token;
  }
  const division = await admin.from('divisions').insert({ slug, name: 'Export test', visibility: 'public' }).select('id').single();
  if (division.error) throw division.error;
  divisionId = division.data.id;
  const season = await admin.from('seasons').insert({ division_id: divisionId, slug: '2031', name: '2031', visibility: 'public', is_current: true }).select('id').single();
  if (season.error) throw season.error;
  seasonId = season.data.id;
  // Players are made the real way: a dictator creates each one for its verified account on a team of the season.
  const team = await admin.from('teams').insert({ name: `Export Ones ${slug}` }).select('id').single();
  if (team.error) throw team.error;
  const entry = await admin.from('team_entries').insert({ team_id: team.data.id, season_id: seasonId }).select('id').single();
  if (entry.error) throw entry.error;
  const asDictator = createClient(keys.url, keys.publishable, { global: { headers: { Authorization: `Bearer ${tokens.dictator}` } }, auth: { persistSession: false } });
  const ids: Record<string, string> = {};
  for (const n of ['alice', 'bob']) {
    const made = await asDictator.rpc('create_player_for_account', { p_user: users[n], p_team_entry_id: entry.data.id, p_first_name: n, p_last_name: 'Exp' });
    if (made.error) throw made.error;
    ids[n] = made.data;
  }
  const player = (n: string) => ids[n];
  insertApplications([
    { season_id: seasonId, user_id: users.alice, player_id: player('alice'), status: 'confirmed', submitted_at: new Date().toISOString(), legal_name: '=cmd|alice', roll_number: '2024bcs0001', phone: '+911', custom: { shirt_size: 'M' } },
    { season_id: seasonId, user_id: users.bob, player_id: player('bob'), status: 'review', submitted_at: new Date().toISOString(), legal_name: 'Bob, "B" Exp', roll_number: '2024bcs0002', phone: '+912' },
    { season_id: seasonId, user_id: users.cara, status: 'draft' },
  ]);
}, 90000);

afterAll(async () => {
  if (!admin) return;
  await admin.from('divisions').update({ visibility: 'hidden', archived_at: new Date().toISOString() }).eq('id', divisionId);
  for (const id of Object.values(users)) {
    await admin.from('players').update({ user_id: null }).eq('user_id', id);
    await admin.auth.admin.deleteUser(id);
  }
}, 60000);

describe('who may export', () => {
  it.each([[null, 401], ['normal', 403], ['captain', 403]])('%s gets %i from the report and every export', async (role, status) => {
    expect((await call(role, 'seasonExportSummary')).status).toBe(status);
    for (const kind of ['registrations', 'rosters', 'results', 'events', 'stats']) {
      const response = await call(role, 'seasonExportDownload', kind);
      expect(response.status, kind).toBe(status);
      expect(await response.text()).not.toContain('2024bcs0001');
    }
  });
  it('refuses an unknown kind or format', async () => {
    expect((await call('dictator', 'seasonExportDownload', 'accounts')).status).toBe(400);
    expect((await call('dictator', 'seasonExportDownload', 'registrations', '?format=xml')).status).toBe(400);
    expect((await call('dictator', 'seasonExportDownload', 'registrations', '?status=bogus')).status).toBe(400);
  });
});

describe('registrations', () => {
  it('exports as many rows as the applicants list shows under the same filters', async () => {
    for (const query of ['', '?status=confirmed', '?status=review', '?status=draft', '?placement=unplaced', '?placement=placed']) {
      const response = await call('dictator', 'seasonExportDownload', 'registrations', `${query}${query ? '&' : '?'}format=json`);
      const json = await response.json();
      expect(json.data.count, query).toBe((await list(query)).length);
      expect(json.data.rows).toHaveLength(json.data.count);
      const counted = await (await call('dictator', 'seasonExportDownload', 'registrations', `${query}${query ? '&' : '?'}format=count`)).json();
      expect(counted.data.count).toBe(json.data.count);
    }
  });
  it('holds the private answers and no account data', async () => {
    const json = (await (await call('dictator', 'seasonExportDownload', 'registrations', '?format=json&status=confirmed')).json()).data;
    expect(json.columns).toContain('shirt size');
    expect(json.rows[0]['shirt size']).toBe('M');
    expect(json.rows[0].Mobile).toBe('+911');
    const raw = JSON.stringify(json);
    expect(raw).not.toContain('@');
    expect(raw).not.toContain(users.alice);
  });
  it('writes a CSV that quotes commas and defuses formulas, with the row count in a header', async () => {
    const response = await call('dictator', 'seasonExportDownload', 'registrations', '?format=csv');
    expect(response.headers.get('content-type')).toContain('text/csv');
    expect(response.headers.get('x-row-count')).toBe('3');
    const body = await response.text();
    expect(body).toContain("'=cmd|alice");
    expect(body).toContain('"Bob, ""B"" Exp"');
    expect(body.split('\r\n').filter(Boolean)).toHaveLength(4);
  });
});

describe('the report and the history', () => {
  it('lists findings with titles and affected records', async () => {
    const { data } = await (await call('dictator', 'seasonExportSummary')).json();
    const incomplete = data.findings.find((f: any) => f.code === 'incomplete_registration');
    expect(incomplete).toBeUndefined(); // both live registrations are complete
    // Bob is on the team but only in review: a note, with its title and the record.
    const unregistered = data.findings.find((f: any) => f.code === 'roster_not_registered');
    expect(unregistered.total).toBe(1);
    expect(unregistered.severity).toBe('note');
    expect(unregistered.title).toBeTruthy();
    expect(unregistered.records).toHaveLength(1);
  });
  it('records every download, but not a count', async () => {
    const before = await admin.from('audit_log').select('id', { count: 'exact', head: true }).eq('table_name', 'season_exports').eq('record_id', seasonId);
    await call('dictator', 'seasonExportDownload', 'results', '?format=count');
    const mid = await admin.from('audit_log').select('id', { count: 'exact', head: true }).eq('table_name', 'season_exports').eq('record_id', seasonId);
    expect(mid.count).toBe(before.count);
    await call('dictator', 'seasonExportDownload', 'rosters', '?format=csv');
    const { data } = await admin.from('audit_log').select('changes, actor_id').eq('table_name', 'season_exports').eq('record_id', seasonId).order('id', { ascending: false }).limit(1);
    expect(data![0].changes).toMatchObject({ kind: 'rosters', format: 'csv', rows: 2 });
    expect(data![0].actor_id).toBe(users.dictator);
  });
});
