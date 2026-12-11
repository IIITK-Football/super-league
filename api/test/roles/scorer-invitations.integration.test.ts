// Group: roles. Account-bound scorer invitations through the Worker routes on the local stack: only a dictator makes,
// lists and revokes them, only for a verified account; the link previews without naming the account; only the intended
// account accepts, once, and gains the scorer role and the one scoped assignment, nothing else; wrong, expired, used and
// revoked invitations are refused; every change is audited.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { account, cleanup, startFixture, world } from './fixture';
import { uniqueEmail } from '../auth/local-supabase';

const f = startFixture();
let w: Awaited<ReturnType<typeof world>>;
const who: Record<string, Awaited<ReturnType<typeof account>>> = {};
let unverified = '';
const tag = `si${Date.now().toString(36)}`;

const ctx = (params: Record<string, string>) => ({ params: Promise.resolve(params) });
const req = (path: string, token: string | null, init: RequestInit = {}) => new Request(`http://localhost/api${path}`, {
  ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
});
const routes = () => import('../../src/scorerInvitations');
async function create(token: string, body: Record<string, unknown>) {
  const res = await (await routes()).scorerInvitations.POST(req('/admin/scorer-invitations', token, { method: 'POST', body: JSON.stringify(body) }));
  return { status: res.status, body: await res.json() };
}
async function accept(token: string | null, invite: string) {
  const res = await (await routes()).scorerInviteAccept.POST(req(`/scorer-invitations/${invite}/accept`, token, { method: 'POST' }), ctx({ token: invite }));
  return { status: res.status, body: await res.json() };
}
async function preview(token: string | null, invite: string) {
  const res = await (await routes()).scorerInvite.GET(req(`/scorer-invitations/${invite}`, token), ctx({ token: invite }));
  return (await res.json()).data;
}

beforeAll(async () => {
  Object.assign(process.env, { SUPABASE_URL: f.keys.url, SUPABASE_PUBLISHABLE_KEY: f.keys.publishable, SUPABASE_SECRET_KEY: f.keys.secret });
  w = await world(f, tag);
  who.dictator = await account(f, 'inv-dictator', ['dictator']);
  who.invitee = await account(f, 'inv-invitee');
  who.other = await account(f, 'inv-other');
  who.captain = await account(f, 'inv-captain', ['captain']);
  const { data, error } = await f.admin.auth.admin.createUser({ email: uniqueEmail('roles-inv-unverified'), email_confirm: false });
  if (error) throw error;
  unverified = data.user!.id;
  f.users.push(unverified);
}, 120000);
afterAll(async () => {
  await f.admin?.from('scorer_invitations').delete().in('user_id', f.users);
  await cleanup(f);
}, 60000);

describe('making invitations', () => {
  it('a captain and a normal account cannot invite', async () => {
    expect((await create(who.captain.token, { user_id: who.invitee.id, match_id: w.matches[0] })).status).toBe(403);
    expect((await create(who.other.token, { user_id: who.invitee.id, match_id: w.matches[0] })).status).toBe(403);
  });

  it('an unverified account cannot be invited', async () => {
    const r = await create(who.dictator.token, { user_id: unverified, match_id: w.matches[0] });
    expect(r.status).toBe(400);
    expect(r.body.message).toMatch(/verified/);
  });

  it('a dictator gets a link once, and the list never shows a token', async () => {
    const r = await create(who.dictator.token, { user_id: who.invitee.id, match_id: w.matches[0] });
    expect(r.status).toBe(201);
    expect(r.body.data.token).toMatch(/^[0-9a-f]{64}$/);
    expect(r.body.data.path).toBe(`/invite/scorer/${r.body.data.token}`);
    const res = await (await routes()).scorerInvitations.GET(req(`/admin/scorer-invitations?season=${w.seasons.cur}`, who.dictator.token));
    const list = (await res.json()).data;
    expect(list.map((i: { id: string }) => i.id)).toContain(r.body.data.id);
    expect(JSON.stringify(list)).not.toContain(r.body.data.token);
  });
});

describe('accepting', () => {
  let token = '';
  let revoked = '';
  beforeAll(async () => {
    token = (await create(who.dictator.token, { user_id: who.invitee.id, match_id: w.matches[1] })).body.data.token;
    const r = await create(who.dictator.token, { user_id: who.invitee.id, season_id: w.seasons.cur });
    revoked = r.body.data.token;
    const res = await (await routes()).scorerInvitation.DELETE(req(`/admin/scorer-invitations/${r.body.data.id}`, who.dictator.token, { method: 'DELETE' }), ctx({ id: r.body.data.id }));
    expect(res.status).toBe(200);
  });

  it('the preview names the match but masks the account', async () => {
    const p = await preview(null, token);
    expect(p).toMatchObject({ state: 'open', is_for_you: false, scope: { kind: 'match' } });
    expect(p.for_email).toMatch(/^.•••@[a-z.]+$/);
    expect((await preview(who.invitee.token, token)).is_for_you).toBe(true);
  });

  it('signed out, accepting is refused', async () => {
    expect((await accept(null, token)).status).toBe(401);
  });

  it('another account is refused and gains nothing', async () => {
    const r = await accept(who.other.token, token);
    expect(r.status).toBe(403);
    expect(r.body.state).toBe('wrong_account');
    const { count } = await f.admin.from('scorer_assignments').select('id', { count: 'exact', head: true }).eq('user_id', who.other.id);
    expect(count).toBe(0);
  });

  it('a revoked invitation is refused', async () => {
    const r = await accept(who.invitee.token, revoked);
    expect(r.status).toBe(410);
    expect(r.body.state).toBe('revoked');
  });

  it('the intended account accepts once and can score only that match', async () => {
    const r = await accept(who.invitee.token, token);
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ state: 'accepted', match_id: w.matches[1] });
    expect((await accept(who.invitee.token, token)).body.state).toBe('consumed');
    const roles = (await f.admin.from('user_roles').select('role').eq('user_id', who.invitee.id)).data!.map((x) => x.role);
    expect(roles).toEqual(['scorer']);
    const scoped = (await f.admin.from('scorer_assignments').select('match_id, season_id').eq('user_id', who.invitee.id)).data;
    expect(scoped).toEqual([{ match_id: w.matches[1], season_id: null }]);
  });

  it('an expired invitation is refused', async () => {
    const r = await create(who.dictator.token, { user_id: who.invitee.id, match_id: w.matches[0] });
    await f.admin.from('scorer_invitations').update({ expires_at: new Date(Date.now() - 60000).toISOString() }).eq('id', r.body.data.id);
    const a = await accept(who.invitee.token, r.body.data.token);
    expect(a.status).toBe(410);
    expect(a.body.state).toBe('expired');
  });

  it('every invitation change is in the audit history', async () => {
    const ids = (await f.admin.from('scorer_invitations').select('id').eq('user_id', who.invitee.id)).data!.map((x) => x.id);
    const { data } = await f.admin.from('audit_log').select('action').eq('table_name', 'scorer_invitations').in('record_id', ids);
    expect(data!.filter((x) => x.action === 'insert').length).toBe(ids.length);
    expect(data!.some((x) => x.action === 'update')).toBe(true);
  });
});
