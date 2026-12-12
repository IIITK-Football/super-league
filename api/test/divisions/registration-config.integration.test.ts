// Group: divisions. Registration configuration through its real handlers against THIS repository's local Supabase stack:
// who may configure, what the database refuses with the UI bypassed, and what a visitor may read.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { clients, localKeys, uniqueEmail } from '../auth/local-supabase';

let admin: SupabaseClient;
let anon: () => SupabaseClient;
const users: string[] = [];
const tokens: Record<string, string> = {};
let divisionId = '';
let seasonId = '';
let otherSeasonId = '';
const slug = `regcfg-${Date.now().toString(36)}`;

beforeAll(async () => {
  const keys = localKeys();
  Object.assign(process.env, { SUPABASE_URL: keys.url, SUPABASE_PUBLISHABLE_KEY: keys.publishable, SUPABASE_SECRET_KEY: keys.secret });
  ({ admin, anon } = clients(keys));
  for (const role of ['dictator', 'captain']) {
    const email = uniqueEmail(`regcfg-${role}`);
    const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
    if (error) throw error;
    users.push(data.user.id);
    await admin.from('user_roles').insert({ user_id: data.user.id, role });
    const link = await admin.auth.admin.generateLink({ type: 'magiclink', email });
    const verified = await anon().auth.verifyOtp({ token_hash: link.data.properties!.hashed_token, type: 'magiclink' });
    if (verified.error) throw verified.error;
    tokens[role] = verified.data.session!.access_token;
  }
  const division = await admin.from('divisions').insert({ slug, name: 'Registration config test', visibility: 'public' }).select('id').single();
  if (division.error) throw division.error;
  divisionId = division.data.id;
  const seasons = await admin.from('seasons').insert([
    { division_id: divisionId, slug: '2030', name: '2030', visibility: 'public', is_current: true },
    { division_id: divisionId, slug: '2031', name: '2031', visibility: 'public', is_current: false },
  ]).select('id, slug');
  if (seasons.error) throw seasons.error;
  seasonId = seasons.data.find((s) => s.slug === '2030')!.id;
  otherSeasonId = seasons.data.find((s) => s.slug === '2031')!.id;
}, 60000);

afterAll(async () => {
  if (!admin) return;
  // Published versions are immutable by design, so the throwaway division stays (it is hidden from every page).
  await admin.from('divisions').update({ visibility: 'hidden', archived_at: new Date().toISOString() }).eq('id', divisionId);
  for (const id of users) await admin.auth.admin.deleteUser(id);
}, 60000);

async function call(role: string | null, route: string, method: string, id: string, body?: unknown) {
  const handlers = (await import('../../src/registrationConfig')) as Record<string, Record<string, (r: Request, c: any) => Promise<Response>>>;
  const response = await handlers[route][method](
    new Request(`http://localhost/api/x`, {
      method, headers: { 'Content-Type': 'application/json', ...(role ? { Authorization: `Bearer ${tokens[role]}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
  const json = await response.json();
  return { status: response.status, message: json.message as string | undefined, data: json.data };
}
const settings = (role: string | null, body: unknown, id = seasonId) => call(role, 'registrationSettings', 'PUT', id, body);

describe('registration settings', () => {
  it('refuses visitors and every role but the dictator', async () => {
    expect((await settings(null, { squad_max: 9 })).status).toBe(401);
    expect((await settings('captain', { squad_max: 9 })).status).toBe(403);
    expect((await call('captain', 'registrationWorkspace', 'GET', seasonId)).status).toBe(403);
  });

  it('saves the window and limits and reads them back', async () => {
    const saved = await settings('dictator', {
      opens_at: '2030-01-01T00:00:00Z', closes_at: '2030-02-01T00:00:00Z',
      teaming_opens_at: '2030-01-10T00:00:00Z', teaming_closes_at: '2030-01-31T00:00:00Z',
      squad_min: 6, squad_max: 10, captain_applications: true, roll_patterns: ['2030[a-z]{3}[0-9]+'],
    });
    expect(saved.status).toBe(200);
    const read = await call('dictator', 'registrationWorkspace', 'GET', seasonId);
    expect(read.status).toBe(200);
    expect(Date.parse(read.data.settings.teaming_opens_at)).toBe(Date.parse('2030-01-10T00:00:00Z'));
    expect(read.data.settings).toMatchObject({ squad_min: 6, squad_max: 10, captain_applications: true, roll_patterns: ['2030[a-z]{3}[0-9]+'] });
    expect(read.data.defaults.fields.phone.mode).toBe('required');
  });

  it('refuses a bad value with the interface bypassed, and keeps what was stored', async () => {
    expect((await settings('dictator', { squad_min: 20, squad_max: 10 })).status).toBe(400);
    expect((await settings('dictator', { closes_at: '2029-01-01T00:00:00Z' })).status).toBe(400);
    expect((await settings('dictator', { teaming_closes_at: '2030-01-09T00:00:00Z' })).status).toBe(400);
    expect((await settings('dictator', { roll_patterns: ['(a)\\1'] })).status).toBe(400);
    expect((await settings('dictator', { surprise: 1 })).status).toBe(400);
    expect((await settings('dictator', [])).status).toBe(400);
    expect((await settings('dictator', { squad_max: 9 }, 'not-an-id')).status).toBe(400);
    const read = await call('dictator', 'registrationWorkspace', 'GET', seasonId);
    expect(read.data.settings).toMatchObject({ squad_min: 6, squad_max: 10 });
  });
});

describe('hostels', () => {
  it('are managed by the dictator, never duplicated, and retired rather than deleted', async () => {
    expect((await call('captain', 'registrationHostels', 'POST', divisionId, { name: 'Block A' })).status).toBe(403);
    const made = await call('dictator', 'registrationHostels', 'POST', divisionId, { name: 'Block A' });
    expect(made.status).toBe(200);
    expect((await call('dictator', 'registrationHostels', 'POST', divisionId, { name: ' block a ' })).status).toBe(409);
    expect((await call('dictator', 'registrationHostels', 'POST', divisionId, { name: '' })).status).toBe(400);
    await call('dictator', 'registrationHostels', 'POST', divisionId, { name: 'Block B' });
    expect((await call('dictator', 'registrationHostels', 'POST', divisionId, { id: made.data.id, name: 'Block A', retired: true })).status).toBe(200);
    const read = await call('dictator', 'registrationWorkspace', 'GET', seasonId);
    expect(read.data.hostels.map((h: any) => [h.name, h.retired_at !== null])).toEqual([['Block A', true], ['Block B', false]]);
  });
});

describe('the form', () => {
  it('is drafted, validated by the database, published as numbered versions and copied to another season', async () => {
    const { data: workspace } = await call('dictator', 'registrationWorkspace', 'GET', seasonId);
    const fields = workspace.defaults.fields;
    const questions = [{ id: 'first_year', type: 'text', label: 'Entrance rank', required: true, pattern: '[0-9]{1,6}', condition: { field: 'roll_number', op: 'prefix', value: '2030' } }];
    const draft = (role: string | null, body: unknown) => call(role, 'registrationFormDraft', 'PUT', seasonId, body);
    expect((await draft('captain', { fields, questions })).status).toBe(403);
    expect((await draft('dictator', { fields: { ...fields, phone: { ...fields.phone, pattern: '(a)\\1' } }, questions })).status).toBe(400);
    expect((await draft('dictator', { fields: { ...fields, phone: undefined }, questions })).status).toBe(400);
    expect((await draft('dictator', { fields, questions })).status).toBe(200);
    expect((await call('captain', 'registrationFormPublish', 'POST', seasonId)).status).toBe(403);
    expect((await call('dictator', 'registrationFormPublish', 'POST', seasonId)).data).toEqual({ version: 1 });
    expect((await call('dictator', 'registrationFormPublish', 'POST', seasonId)).status).toBe(400);
    // The FUT details are never optional or hidden, whatever the dictator sends.
    expect((await draft('dictator', { fields: { ...fields, foot: { ...fields.foot, mode: 'optional' } }, questions })).status).toBe(400);
    const changed = { ...fields, phone: { ...fields.phone, mode: 'optional' } };
    await draft('dictator', { fields: changed, questions });
    expect((await call('dictator', 'registrationFormPublish', 'POST', seasonId)).data).toEqual({ version: 2 });
    const stored = await admin.from('registration_form_versions').select('version, fields').eq('season_id', seasonId).order('version');
    expect(stored.data!.map((v) => [v.version, v.fields.phone.mode])).toEqual([[1, 'required'], [2, 'optional']]);

    const copied = await call('dictator', 'registrationFormCopy', 'POST', otherSeasonId, { source: seasonId });
    expect(copied.data).toEqual({ copiedFromVersion: 2 });
    const other = await call('dictator', 'registrationWorkspace', 'GET', otherSeasonId);
    expect(other.data.draft.fields.phone.mode).toBe('optional');
    expect(other.data.copyFrom.map((s: any) => s.name)).toEqual(['2030']);
    expect((await call('dictator', 'registrationFormCopy', 'POST', otherSeasonId, { source: 'nope' })).status).toBe(400);
  });
});

describe('what a visitor may read', () => {
  async function publicRead() {
    const { registrationPublic } = await import('../../src/registrationConfig');
    const response = await registrationPublic.GET(new Request(`http://localhost/api/registration?division=${slug}&season=2030`));
    return { status: response.status, data: (await response.json()).data };
  }

  it('is nothing while the registration section is off', async () => {
    const off = await publicRead();
    expect(off.status).toBe(404);
  });

  it('is the window, the latest form and the active hostel names once the section is on, and never a setting or draft', async () => {
    await admin.from('season_sections').upsert({ season_id: seasonId, section_key: 'registration', enabled: true });
    await settings('dictator', { opens_at: new Date(Date.now() - 86400000).toISOString(), closes_at: new Date(Date.now() + 86400000).toISOString(), teaming_opens_at: null, teaming_closes_at: null });
    const on = await publicRead();
    expect(on.status).toBe(200);
    expect(on.data.window).toMatchObject({ phase: 'open', squad_max: 10 });
    expect(on.data.form.version).toBe(2);
    expect(on.data.hostels.map((h: any) => h.name)).toEqual(['Block B']);
    expect(JSON.stringify(on.data)).not.toContain('roll_patterns');
    expect((await anon().from('season_registration_settings').select('*')).error?.code).toBe('42501');
    expect((await anon().from('registration_form_drafts').select('*')).error?.code).toBe('42501');
  });
});

describe('a season reachable by its registration link only', () => {
  const read = async (division: string, season: string) => {
    const { registrationPublic } = await import('../../src/registrationConfig');
    const response = await registrationPublic.GET(new Request(`http://localhost/api/registration?division=${division}&season=${season}`));
    return { status: response.status, data: (await response.json()).data };
  };

  it('opens its registration page but stays out of every other read', async () => {
    await admin.from('seasons').update({ visibility: 'registration' }).eq('id', otherSeasonId);
    await admin.from('season_sections').upsert({ season_id: otherSeasonId, section_key: 'registration', enabled: true });
    const found = await read(slug, '2031');
    expect(found.status).toBe(200);
    expect(found.data.season).toBe('2031');
    expect((await anon().from('seasons').select('id').eq('id', otherSeasonId)).data).toEqual([]);
    const standings = await import('../../src/handlers/standings');
    const standingsResponse = await standings.GET(new Request(`http://localhost/api/standings?division=${slug}&season=2031`));
    expect(standingsResponse.status).toBe(404);
  });

  it('works when the whole division is registration only, and is refused again once it is hidden', async () => {
    await admin.from('divisions').update({ visibility: 'registration' }).eq('id', divisionId);
    expect((await read(slug, '2031')).status).toBe(200);
    expect((await anon().from('divisions').select('id').eq('id', divisionId)).data).toEqual([]);
    await admin.from('divisions').update({ visibility: 'hidden' }).eq('id', divisionId);
    expect((await read(slug, '2031')).status).toBe(404);
    await admin.from('divisions').update({ visibility: 'public' }).eq('id', divisionId);
  });
});
