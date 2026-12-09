// Group: match-operations. Match sharing through the Worker and the real local database: the public target follows the
// rule (pinned, live, upcoming, none) and is cacheable; only a dictator reads or edits the content; a hidden season
// answers nothing; the preview content is what the dictator saved.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { clients, localKeys, uniqueEmail } from '../auth/local-supabase';

const keys = localKeys();
const { admin, anonWithoutCaptcha } = clients(keys);
const tag = `share-${Date.now().toString(36)}`;
let app: ReturnType<typeof createApp>;
const users = new Map<string, { id: string; token: string }>();
let seasonId = '';
let divisionId = '';
const ids: string[] = [];

const call = (path: string, method = 'GET', body?: unknown, role: string | null = 'dictator') => {
  const token = role ? users.get(role)!.token : null;
  return app.request(`http://localhost/api${path}`, {
    method, headers: { 'Content-Type': 'application/json', 'User-Agent': `share-${tag}-${path}-${method}`, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
};
const target = async () => (await (await call(`/share/target?division=${tag}&season=cup`, 'GET', undefined, null)).json()).data;

beforeAll(async () => {
  Object.assign(process.env, { SUPABASE_URL: keys.url, SUPABASE_PUBLISHABLE_KEY: keys.publishable, SUPABASE_SECRET_KEY: keys.secret, SL_ENVIRONMENT: 'local' });
  app = createApp();
  for (const role of ['dictator', 'scorer']) {
    const email = uniqueEmail(`share-${role}`);
    const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
    if (error) throw error;
    await admin.from('user_roles').insert({ user_id: data.user.id, role });
    const link = await admin.auth.admin.generateLink({ type: 'magiclink', email });
    const verified = await anonWithoutCaptcha().auth.verifyOtp({ token_hash: link.data.properties!.hashed_token, type: 'magiclink' });
    if (verified.error) throw verified.error;
    users.set(role, { id: data.user.id, token: verified.data.session!.access_token });
  }
  const division = await admin.from('divisions').insert({ slug: tag, name: 'Share Test', visibility: 'public' }).select('id').single();
  if (division.error) throw division.error;
  divisionId = division.data.id;
  const season = await admin.from('seasons').insert({ division_id: divisionId, slug: 'cup', name: 'Cup', visibility: 'public', is_current: true }).select('id').single();
  if (season.error) throw season.error;
  seasonId = season.data.id;
  const teams = await admin.from('teams').insert([{ name: `Ash ${tag}`, short_name: 'ASH' }, { name: `Birch ${tag}`, short_name: 'BIR' }]).select('id');
  ids.push(...teams.data!.map((t) => t.id));
}, 90000);

afterAll(async () => {
  await admin.from('matches').delete().eq('season_id', seasonId);
  await admin.from('seasons').delete().eq('id', seasonId);
  await admin.from('divisions').delete().eq('id', divisionId);
  await admin.from('teams').delete().in('id', ids);
  for (const { id } of users.values()) await admin.auth.admin.deleteUser(id);
}, 30000);

const match = async (status: string, date: string) => {
  const { data, error } = await admin.from('matches').insert({ home_team_id: ids[0], away_team_id: ids[1], season_id: seasonId, status, date }).select('id').single();
  if (error) throw error;
  return data.id as string;
};

describe('share target', { timeout: 30000 }, () => {
  it('falls back to the fixtures with no match, and is cacheable', async () => {
    const res = await call(`/share/target?division=${tag}&season=cup`, 'GET', undefined, null);
    expect(res.headers.get('Cache-Control')).toContain('s-maxage=30');
    expect((await res.json()).data).toMatchObject({ match: null, destination: `/${tag}/cup/fixtures` });
  });

  it('follows the rule: upcoming, then live, then a pinned match', async () => {
    const later = await match('scheduled', new Date(Date.now() + 86400000).toISOString());
    const soon = await match('scheduled', new Date(Date.now() + 3600000).toISOString());
    expect((await target()).match.id).toBe(soon);
    const live = await match('live', new Date(Date.now() - 600000).toISOString());
    expect((await target()).destination).toBe(`/matches/${live}`);
    const season = (path: string, body: unknown) => call(`/admin/seasons/${seasonId}/share${path}`, 'PUT', body);
    expect((await season('', { kind: 'division', fields: { pinned_match_id: later, title: 'Derby day', message: 'Come along' } })).status).toBe(200);
    const pinned = await target();
    expect([pinned.match.id, pinned.title, pinned.message]).toEqual([later, 'Derby day', 'Come along']);
  });

  it('refuses a pin from another season, a picture that is not a web address, and everyone but a dictator', async () => {
    const other = await admin.from('matches').select('id').neq('season_id', seasonId).limit(1).single();
    const put = (fields: unknown, role = 'dictator') => call(`/admin/seasons/${seasonId}/share`, 'PUT', { kind: 'division', fields }, role);
    expect((await put({ pinned_match_id: other.data!.id })).status).toBe(400);
    expect((await put({ image_url: 'javascript:alert(1)' })).status).toBe(400);
    expect((await put({ title: 'x' }, 'scorer')).status).toBe(403);
    expect((await call(`/admin/seasons/${seasonId}/share`, 'GET', undefined, 'scorer')).status).toBe(403);
    expect((await call(`/admin/seasons/${seasonId}/share`, 'GET', undefined, null)).status).toBe(401);
    expect((await call(`/admin/seasons/${seasonId}/share/image`, 'POST', undefined, null)).status).toBe(401);
  });

  it('reads the content for the dictator and answers nothing for a hidden season', async () => {
    const read = await (await call(`/admin/seasons/${seasonId}/share`)).json();
    expect(read.data).toMatchObject({ link: `/go/${tag}/cup`, content: [{ kind: 'division', title: 'Derby day' }] });
    await admin.from('seasons').update({ visibility: 'hidden' }).eq('id', seasonId);
    expect((await call(`/share/target?division=${tag}&season=cup`, 'GET', undefined, null)).status).toBe(404);
    await admin.from('seasons').update({ visibility: 'public' }).eq('id', seasonId);
  });
});
