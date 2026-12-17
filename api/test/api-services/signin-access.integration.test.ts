// Group: api-services. Dictator-managed sign-in access through the real routes and THIS repository's local Supabase
// stack: only a dictator lists, adds and removes rules; a rule changes what Auth accepts (password sign-up and an email
// change) and removing one leaves existing accounts alone; every change is in the audit history.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { account, startFixture, type Roles } from '../roles/fixture';
import { uniqueEmail } from '../auth/local-supabase';

// Reading the local stack's keys and creating Auth users can be slow on a busy machine.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

let f: Roles;
const tag = `sa${Date.now().toString(36)}`;
const domain = `${tag}.example.edu`;
const made: string[] = [];
const tokens: Record<string, string | null> = {};
const ruleIds: string[] = [];

async function call(name: 'signinAccess' | 'signinAccessRule', method: string, token: string | null, opts: { id?: string; body?: unknown } = {}) {
  const mod = await import('../../src/signinAccess');
  const route = (mod[name] as Record<string, (r: Request, c?: { params: Promise<{ id?: string }> }) => Promise<Response>>)[method];
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const url = `http://localhost/api/admin/signin-access${opts.id ? `/${opts.id}` : ''}`;
  const res = await route(
    new Request(url, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) }),
    name === 'signinAccessRule' ? { params: Promise.resolve({ id: opts.id }) } : undefined,
  );
  return { status: res.status, body: await res.json() };
}

beforeAll(async () => {
  f = startFixture();
  Object.assign(process.env, { SUPABASE_URL: f.keys.url, SUPABASE_PUBLISHABLE_KEY: f.keys.publishable, SUPABASE_SECRET_KEY: f.keys.secret, SL_ENVIRONMENT: 'local' });
  tokens.dictator = (await account(f, 'sa-dictator', ['dictator'])).token;
  tokens.captain = (await account(f, 'sa-captain', ['captain'])).token;
  tokens.scorer = (await account(f, 'sa-scorer', ['scorer'])).token;
  tokens.editor = (await account(f, 'sa-editor', ['editor'])).token;
  tokens.normal = (await account(f, 'sa-normal')).token;
  tokens.out = null;
});

afterAll(async () => {
  for (const id of ruleIds) await call('signinAccessRule', 'DELETE', tokens.dictator, { id });
  for (const id of made) await f.admin.auth.admin.deleteUser(id);
  for (const id of f.users) await f.admin.auth.admin.deleteUser(id);
});

describe('who may manage sign-in access', () => {
  it.each(['captain', 'scorer', 'editor', 'normal'])('refuses a %s on every route', async (who) => {
    expect((await call('signinAccess', 'GET', tokens[who])).status).toBe(403);
    expect((await call('signinAccess', 'POST', tokens[who], { body: { kind: 'domain', value: 'x.edu' } })).status).toBe(403);
    expect((await call('signinAccessRule', 'DELETE', tokens[who], { id: '00000000-0000-4000-8000-000000000000' })).status).toBe(403);
  });

  it('refuses a signed-out caller with 401', async () => {
    expect((await call('signinAccess', 'GET', null)).status).toBe(401);
    expect((await call('signinAccess', 'POST', null, { body: { kind: 'domain', value: 'x.edu' } })).status).toBe(401);
    expect((await call('signinAccessRule', 'DELETE', null, { id: '00000000-0000-4000-8000-000000000000' })).status).toBe(401);
  });

  it('lists the default college domain for a dictator', async () => {
    const r = await call('signinAccess', 'GET', tokens.dictator);
    expect(r.status).toBe(200);
    expect(r.body.data).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'domain', value: 'iiitkottayam.ac.in' })]));
  });

  it('refuses a malformed body and a malformed id', async () => {
    expect((await call('signinAccess', 'POST', tokens.dictator, { body: { kind: 'domain' } })).status).toBe(400);
    expect((await call('signinAccess', 'POST', tokens.dictator, { body: { kind: 'email', value: 'nope' } })).status).toBe(400);
    expect((await call('signinAccess', 'POST', tokens.dictator, { body: { kind: 'other', value: 'a.edu' } })).status).toBe(400);
    expect((await call('signinAccessRule', 'DELETE', tokens.dictator, { id: 'not-an-id' })).status).toBe(400);
  });
});

describe('what Auth accepts follows the rules', () => {
  const create = (email: string) => f.admin.auth.admin.createUser({ email, email_confirm: true });

  it('refuses an unlisted domain, accepts it once added, and keeps the account after removal', async () => {
    const email = `new@${domain}`;
    const refused = await create(email);
    expect(refused.error).toBeTruthy();

    const added = await call('signinAccess', 'POST', tokens.dictator, { body: { kind: 'domain', value: `@${domain.toUpperCase()}` } });
    expect(added.status).toBe(201);
    expect(added.body.data.value).toBe(domain);
    ruleIds.push(added.body.data.id);
    expect((await call('signinAccess', 'POST', tokens.dictator, { body: { kind: 'domain', value: domain } })).status).toBe(409);

    const ok = await create(email);
    expect(ok.error).toBeNull();
    made.push(ok.data.user!.id);

    // The guarded local stack uses Turnstile's test secret. Use the matching public dummy token
    // so this checks the email policy after the CAPTCHA step.
    const options = { captchaToken: 'XXXX.DUMMY.TOKEN.XXXX' };
    const signup = await f.anon().auth.signUp({ email: `self@${domain}`, password: 'a-long-password-1', options });
    expect(signup.error).toBeNull();
    if (signup.data.user) made.push(signup.data.user.id);
    const outside = await f.anon().auth.signUp({ email: uniqueEmail('outside').replace('iiitkottayam.ac.in', 'blocked.example.org'), password: 'a-long-password-1', options });
    expect(outside.error).toBeTruthy();
    expect(outside.error?.message).not.toMatch(/captcha/i);

    const removed = await call('signinAccessRule', 'DELETE', tokens.dictator, { id: added.body.data.id });
    expect(removed.status).toBe(200);
    ruleIds.splice(ruleIds.indexOf(added.body.data.id), 1);

    // Grandfathered: same id, can still sign in; a new account on the domain is refused again.
    const still = await f.admin.auth.admin.getUserById(ok.data.user!.id);
    expect(still.data.user?.email).toBe(email);
    expect((await create(`later@${domain}`)).error).toBeTruthy();
    // An email change to a disallowed address is refused; to an allowed one it works.
    const moved = await f.admin.auth.admin.updateUserById(ok.data.user!.id, { email: `moved@${domain}` });
    expect(moved.error).toBeTruthy();
    const back = await f.admin.auth.admin.updateUserById(ok.data.user!.id, { email: uniqueEmail('moved-ok') });
    expect(back.error).toBeNull();
  });

  it('accepts a single allowed address and not its neighbours', async () => {
    const address = `guest@${domain}`;
    const added = await call('signinAccess', 'POST', tokens.dictator, { body: { kind: 'email', value: address.toUpperCase() } });
    expect(added.status).toBe(201);
    ruleIds.push(added.body.data.id);
    const ok = await create(address);
    expect(ok.error).toBeNull();
    made.push(ok.data.user!.id);
    expect((await create(`other@${domain}`)).error).toBeTruthy();
  });

  it('records the changes in the audit history', async () => {
    const { data } = await f.admin.from('audit_log').select('table_name, action, actor_id, changes').eq('table_name', 'signin_access_rules')
      .order('id', { ascending: false }).limit(10);
    expect(data?.some((row) => row.action === 'insert' && row.changes?.value === domain)).toBe(true);
    expect(data?.some((row) => row.action === 'delete' && row.changes?.value === domain)).toBe(true);
  });
});

describe('Google\'s account hint follows the rules', () => {
  const hint = async () => {
    const { signinHint } = await import('../../src/signinAccess');
    const res = await signinHint.GET();
    return { status: res.status, body: await res.json() };
  };

  it('gives a visitor no hint while a * pattern is allowed, and never the list', async () => {
    const pattern = `*.${tag}.example.edu`;
    const added = await call('signinAccess', 'POST', tokens.dictator, { body: { kind: 'domain', value: pattern } });
    expect(added.status).toBe(201);
    const shown = await hint();
    expect(shown).toMatchObject({ status: 200, body: { success: true, data: { domain: null } } });
    expect(JSON.stringify(shown.body)).not.toContain(tag);
    expect((await call('signinAccessRule', 'DELETE', tokens.dictator, { id: added.body.data.id })).status).toBe(200);
  });
});

it('restricts an already-issued token and restores access after removal', async () => {
  const address = uniqueEmail('restricted-session');
  const client = f.anon();
  const password = 'a-long-password-1';
  const created = await f.admin.auth.admin.createUser({ email: address, password, email_confirm: true });
  expect(created.error).toBeNull();
  made.push(created.data.user!.id);
  expect((await client.auth.signInWithPassword({ email: address, password })).error).toBeNull();

  const body = { kind: 'email', value: address, restricted: true };
  const impact = await call('signinAccess', 'POST', tokens.dictator, { body: { ...body, preview: true } });
  expect(impact.body.data).toBe(1);
  const added = await call('signinAccess', 'POST', tokens.dictator, { body });
  expect(added.status).toBe(201);
  ruleIds.push(added.body.data.id);

  const { createApp } = await import('../../src/app');
  const { data: { session } } = await client.auth.getSession();
  const response = await createApp().request('http://localhost/api/league?division=harbor-league', {
    headers: { Authorization: `Bearer ${session!.access_token}` },
  });
  expect(response.status).toBe(403);
  expect(await response.json()).toMatchObject({ code: 'signin_restricted' });
  const denied = await client.from('seasons').select('id').limit(1);
  expect(denied.error?.message).toBe('Sign-in restricted for this account.');
  expect((await call('signinAccessRule', 'DELETE', tokens.dictator, { id: added.body.data.id })).status).toBe(200);
  ruleIds.splice(ruleIds.indexOf(added.body.data.id), 1);
  expect((await client.from('seasons').select('id').limit(1)).error).toBeNull();
});
