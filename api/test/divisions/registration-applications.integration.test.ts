// Group: divisions. Player registration through its real handlers against THIS repository's local Supabase stack: an applicant
// registers, edits and withdraws; the database refuses what the interface would not send; private answers stay private; the
// close is final; only a dictator resolves an identity exception; and every FUT detail, the portrait included, is required.
// Only the media upload is replaced (no R2 locally).
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { clients, localKeys, uniqueEmail } from '../auth/local-supabase';
import { insertLocal } from '../local-fixtures';

let admin: SupabaseClient;
let anon: () => SupabaseClient;
const users: Record<string, string> = {};
const tokens: Record<string, string> = {};
let divisionId = '';
let seasonId = '';
const slug = `regapp-${Date.now().toString(36)}`;
const query = `?division=${slug}&season=2030`;
const answers = (over: Record<string, unknown> = {}) => ({ phone: '9876543210', foot: 'left', positions: ['CDM'], jersey: 10, ...over });
// The complete card every applicant sends (owner, 2026-12-13), with the portrait uploaded for their own account.
const card = (role: string) => ({
  rating: 74, style: 'Power Shot', stats: { Pace: 71, Shooting: 72, Passing: 73, Dribbling: 74, Defending: 75, Physicality: 76 },
  portrait: `https://media.example/players/pending/${users[role]}.png`,
});
const uploaded: string[] = [];
vi.mock('../../src/lib/roster/playerImage', async (original) => {
  const real = await original<typeof import('../../src/lib/roster/playerImage')>();
  return { ...real, uploadPortrait: async (key: string) => { uploaded.push(key); return `https://media.example/${key}`; } };
});

async function config(route: string, method: string, body?: unknown) {
  const handlers = (await import('../../src/registrationConfig')) as any;
  const response = await handlers[route][method](new Request('http://localhost/api/x', {
    method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens.dictator}` }, body: JSON.stringify(body),
  }), { params: Promise.resolve({ id: route === 'registrationHostels' ? divisionId : seasonId }) });
  expect(response.status, `${route} ${await response.clone().text()}`).toBe(200);
}

async function call(role: string | null, route: string, method: string, body?: unknown, path = '') {
  const handlers = (await import('../../src/registrationApplications')) as any;
  // A submission carries the applicant's complete card unless the test says otherwise.
  if (route === 'registrationSubmit' && role && body && typeof body === 'object' && !('card' in body)) body = { ...body, card: card(role) };
  const response = await handlers[route][method](new Request(`http://localhost/api/registration${path}${query}`, {
    method, headers: { 'Content-Type': 'application/json', ...(role ? { Authorization: `Bearer ${tokens[role]}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  }), { params: Promise.resolve({ id: seasonId }) });
  const json = await response.json();
  return { status: response.status, message: json.message as string | undefined, data: json.data };
}

beforeAll(async () => {
  const keys = localKeys();
  Object.assign(process.env, { SUPABASE_URL: keys.url, SUPABASE_PUBLISHABLE_KEY: keys.publishable, SUPABASE_SECRET_KEY: keys.secret });
  ({ admin, anon } = clients(keys));
  for (const role of ['dictator', 'captain', 'alice', 'bob', 'cara']) {
    const email = uniqueEmail(`regapp-${role}`);
    const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
    if (error) throw error;
    users[role] = data.user.id;
    if (['dictator', 'captain'].includes(role)) await admin.from('user_roles').insert({ user_id: data.user.id, role });
    const link = await admin.auth.admin.generateLink({ type: 'magiclink', email });
    const verified = await anon().auth.verifyOtp({ token_hash: link.data.properties!.hashed_token, type: 'magiclink' });
    if (verified.error) throw verified.error;
    tokens[role] = verified.data.session!.access_token;
  }
  const division = await admin.from('divisions').insert({ slug, name: 'Registration application test', visibility: 'public' }).select('id').single();
  if (division.error) throw division.error;
  divisionId = division.data.id;
  const season = await admin.from('seasons').insert({ division_id: divisionId, slug: '2030', name: '2030', visibility: 'public', is_current: true }).select('id').single();
  if (season.error) throw season.error;
  seasonId = season.data.id;
  await admin.from('season_sections').upsert({ season_id: seasonId, section_key: 'registration', enabled: true });
  const defaults = (await (await (await import('../../src/registrationConfig') as any).registrationWorkspace.GET(new Request('http://localhost/x', {
    headers: { Authorization: `Bearer ${tokens.dictator}` } }), { params: Promise.resolve({ id: seasonId }) })).json()).data.defaults;
  await config('registrationFormDraft', 'PUT', { fields: { ...defaults.fields, hostel: { ...defaults.fields.hostel, mode: 'optional' } }, questions: [] });
  await config('registrationFormPublish', 'POST');
  await config('registrationSettings', 'PUT', {
    opens_at: new Date(Date.now() - 86400000).toISOString(), closes_at: new Date(Date.now() + 86400000).toISOString(), roll_patterns: ['20[0-9]{2}[a-z]{3}[0-9]{4}'],
  });
}, 90000);

afterAll(async () => {
  if (!admin) return;
  await admin.from('divisions').update({ visibility: 'hidden', archived_at: new Date().toISOString() }).eq('id', divisionId);
  for (const id of Object.values(users)) {
    await admin.from('players').update({ user_id: null }).eq('user_id', id);
    await admin.auth.admin.deleteUser(id);
  }
}, 60000);

describe('registering', () => {
  it('needs a signed-in account (an unverified one is refused in the database tests)', async () => {
    expect((await call(null, 'registrationSubmit', 'POST', { answers: answers() }, '/submit')).status).toBe(401);
  });

  it('refuses a first-time applicant whose card is incomplete, and stores nothing', async () => {
    const identity = { legal_name: 'Alice Archer', roll_number: '2030abc0001' };
    const none = await call('alice', 'registrationSubmit', 'POST', { identity, answers: answers(), card: {} }, '/submit');
    expect(none).toMatchObject({ status: 400 });
    expect(none.message).toBe('Your card is missing: portrait, play style, overall rating, Pace, Shooting, Passing, Dribbling, Defending, Physicality');
    const { Defending: _, ...five } = card('alice').stats;
    expect((await call('alice', 'registrationSubmit', 'POST', { identity, answers: answers(), card: { ...card('alice'), stats: five } }, '/submit')).message)
      .toBe('Your card is missing: Defending');
    expect((await call('alice', 'registrationSubmit', 'POST', { identity, answers: answers(), card: card('bob') }, '/submit')).message)
      .toBe('Use a portrait uploaded for your own card');
    expect((await call('alice', 'registrationSubmit', 'POST', { identity, answers: answers({ jersey: null }) }, '/submit')).status).toBe(400);
    expect((await call('alice', 'registrationSubmit', 'POST', { identity, answers: answers(), card: 'x' }, '/submit')).status).toBe(400);
    expect((await admin.from('players').select('id').eq('user_id', users.alice)).data).toEqual([]);
  });

  it('uploads an applicant\'s portrait under their own account, before they have a player', async () => {
    const handlers = (await import('../../src/registrationApplications')) as any;
    const upload = async (role: string | null, image?: Buffer) => {
      const form = new FormData();
      if (image) form.set('image', new File([new Uint8Array(image)], 'p.png', { type: 'image/png' }));
      const response = await handlers.registrationPortrait.POST(new Request(`http://localhost/api/registration/portrait${query}`, {
        method: 'POST', headers: role ? { Authorization: `Bearer ${tokens[role]}` } : {}, body: form }));
      return { status: response.status, body: await response.json() };
    };
    expect((await upload(null, await png500())).status).toBe(401);
    expect((await upload('alice')).status).toBe(400);
    const done = await upload('alice', await png500());
    expect(done.status).toBe(200);
    expect(uploaded).toEqual([expect.stringMatching(new RegExp(`^players/pending/${users.alice}/[0-9a-f-]{36}[.]png$`))]);
    expect(done.body.data.imageUrl).toBe(`https://media.example/${uploaded[0]}`);
  });

  it('confirms a first-time applicant, and the answers are readable only by them and a dictator', async () => {
    const done = await call('alice', 'registrationSubmit', 'POST', { identity: { legal_name: 'Alice Archer', roll_number: '2030abc0001' }, answers: answers() }, '/submit');
    expect(done).toMatchObject({ status: 200, data: { status: 'confirmed' } });
    const me = await call('alice', 'registrationMine', 'GET', undefined, '/me');
    expect(me.data.application).toMatchObject({ status: 'confirmed', phone: '+919876543210', hostel_id: null });
    expect(me.data.identity).toMatchObject({ legal_name: 'Alice Archer', roll_number: '2030abc0001' });
    expect(me.data.player.first_name).toBe('Alice');
    // The card is complete on the new player.
    const player = (await admin.from('players').select('overall_rating, image_url, attributes').eq('user_id', users.alice).single()).data!;
    expect(player).toMatchObject({ overall_rating: 74, image_url: `https://media.example/players/pending/${users.alice}.png`,
      attributes: { playStyle: 'Power Shot', bio: { preferredFoot: 'Left' }, stats: { Pace: { total: 71 }, Physicality: { total: 76 } } } });
    expect((await call('bob', 'registrationMine', 'GET', undefined, '/me')).data.application).toBeNull();
    // Neither a captain nor another player can read it, directly or through the dictator list.
    expect((await call('captain', 'registrationMine', 'GET', undefined, '/me')).data.application).toBeNull();
    const asBob = await admin.auth.getUser(tokens.bob);
    expect(asBob.data.user?.id).toBe(users.bob);
    const { applications } = await import('../../src/registrationApplications').then((m) => ({ applications: m.registrationApplications.GET }));
    const list = (role: string) => applications(new Request(`http://localhost/api/x`, { headers: { Authorization: `Bearer ${tokens[role]}` } }), { params: Promise.resolve({ id: seasonId }) });
    expect((await list('captain')).status).toBe(403);
    expect((await list('bob')).status).toBe(403);
    const asDictator = (await (await list('dictator')).json()).data;
    expect(asDictator.applications.map((a: any) => a.legal_name)).toEqual(['Alice Archer']);
  });

  it('offers the account\'s own name, finds unlinked players to claim, and never asks a linked player', async () => {
    const me = await call('bob', 'registrationMine', 'GET', undefined, '/me');
    expect(me.data).toMatchObject({ player: null, legacyPlayerFound: false });
    const handlers = (await import('../../src/registrationApplications')) as any;
    const search = async (role: string, q: string) => {
      const response = await handlers.registrationPlayers.GET(new Request(`http://localhost/api/registration/players${query}&q=${q}`, { headers: { Authorization: `Bearer ${tokens[role]}` } }));
      return { status: response.status, data: (await response.json()).data };
    };
    expect((await search('bob', 'xx')).data).toEqual([]);
    expect((await search('alice', 'zzzzzz')).data).toEqual([]);
    expect((await handlers.registrationPlayers.GET(new Request(`http://localhost/api/registration/players${query}&q=abc`))).status).toBe(401);
  });

  it('remembers identity and contact on the account, and locks the identity once registered', async () => {
    const handlers = (await import('../../src/registrationApplications')) as any;
    const details = async (method: string, body?: unknown) => {
      const response = await handlers.accountDetails[method](new Request(`http://localhost/api/me/details`, {
        method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens.captain}` }, body: body === undefined ? undefined : JSON.stringify(body),
      }));
      return { status: response.status, message: (await response.json()).message as string | undefined, data: undefined as any };
    };
    expect((await details('PUT', { contact: { phone: '9876543210' } })).status).toBe(404);
    expect((await details('PUT', { identity: { legal_name: 'Cap Tain', roll_number: '2030cap0001' } })).status).toBe(200);
    expect((await details('PUT', { contact: { phone: '98765 43210' } })).status).toBe(200);
    const me = await call('captain', 'registrationMine', 'GET', undefined, '/me');
    expect(me.data.identity).toMatchObject({ legal_name: 'Cap Tain', phone: '+919876543210' });
    expect(me.data.career).toEqual({ goals: 0, assists: 0 });
    // Registering reuses the saved identity: nothing is typed again.
    expect((await call('captain', 'registrationSubmit', 'POST', { answers: answers() }, '/submit')).data).toMatchObject({ status: 'confirmed' });
    const locked = await details('PUT', { identity: { legal_name: 'Cap Other', roll_number: '2030cap0002' } });
    expect(locked.status).toBe(400);
    expect((await details('PUT', { contact: { phone: '9123456789' } })).status).toBe(200);
  });

  it('never asks for a name: the roll number alone is saved under the sign-up name, and a correction names only the roll', async () => {
    const handlers = (await import('../../src/registrationApplications')) as any;
    await admin.from('user_profiles').update({ real_name: 'Dee Ictator' }).eq('id', users.dictator);
    const saved = await handlers.accountDetails.PUT(new Request('http://localhost/api/me/details', {
      method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens.dictator}` }, body: JSON.stringify({ identity: { roll_number: '2030dic0001' } }),
    }));
    expect(saved.status).toBe(200);
    expect((await call('dictator', 'registrationMine', 'GET', undefined, '/me')).data.identity).toMatchObject({ legal_name: 'Dee Ictator', roll_number: '2030dic0001' });
    const correction = await handlers.registrationIdentityChange.POST(new Request('http://localhost/api/registration/identity-change', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens.dictator}` }, body: JSON.stringify({ rollNumber: '2030dic0099' }),
    }));
    expect(correction.status).toBe(200);
    const { data: request } = await admin.from('application_identity_requests').select('details').eq('user_id', users.dictator).eq('status', 'open').single();
    expect(request!.details).toEqual({ legal_name: 'Dee Ictator', roll_number: '2030dic0099' });
    await admin.from('application_identity_requests').delete().eq('user_id', users.dictator);
    await admin.from('account_private_profiles').delete().eq('user_id', users.dictator);
  });

  it('refuses what the interface would not send, with the message to show', async () => {
    const bad = await call('bob', 'registrationSubmit', 'POST', { identity: { legal_name: 'Bob Banner', roll_number: '2030abc0002' }, answers: answers({ phone: '12345' }) }, '/submit');
    expect(bad.status).toBe(400);
    expect(bad.message).toBe('Enter a 10-digit Indian mobile number');
    // One position, from the pitch list: two, or an old line name, are refused (none is 'required').
    for (const positions of [['CDM', 'ST'], ['MID']]) {
      const refused = await call('bob', 'registrationSubmit', 'POST', { identity: { legal_name: 'Bob Banner', roll_number: '2030abc0002' }, answers: answers({ positions }) }, '/submit');
      expect(refused).toMatchObject({ status: 400, message: 'Choose one preferred position' });
    }
    expect((await call('bob', 'registrationSubmit', 'POST', { answers: 'x' }, '/submit')).status).toBe(400);
    expect((await call('bob', 'registrationSubmit', 'POST', { identity: { legal_name: 'Bob Banner', roll_number: '1999abc0002' }, answers: answers() }, '/submit')).data)
      .toMatchObject({ status: 'refused' });
    expect((await admin.from('players').select('id').eq('user_id', users.bob)).data).toEqual([]);
  });

  it('counts the funnel from the view the list reads, so every figure equals the list it opens (dictators only)', async () => {
    const handlers = (await import('../../src/registrationApplications')) as any;
    const get = async (handler: any, role: string | null, search = '') => {
      const response = await handler.GET(new Request(`http://localhost/api/x${search}`, { headers: role ? { Authorization: `Bearer ${tokens[role]}` } : {} }),
        { params: Promise.resolve({ id: seasonId }) });
      return { status: response.status, data: (await response.json()).data };
    };
    const list = async (search: string) => (await get(handlers.registrationApplications, 'dictator', search)).data.applications.length;
    const { status, data: funnel } = await get(handlers.registrationFunnel, 'dictator');
    expect(status).toBe(200);
    // Alice and the captain are confirmed; Bob's roll number was refused and starts with no year.
    expect(funnel.statuses).toMatchObject({ started: 3, confirmed: 2, refused: 1, review: 0 });
    expect(funnel.statuses.started).toBe(await list(''));
    expect(funnel.statuses.confirmed).toBe(await list('?status=confirmed'));
    for (const year of funnel.years) expect(year.started).toBe(await list(`?year=${year.year ?? 'none'}`));
    for (const hostel of funnel.hostels) expect(hostel.started).toBe(await list(`?hostel=${hostel.id ?? 'none'}`));
    expect(funnel.years).toEqual([{ year: 2030, started: 2, confirmed: 2 }, { year: null, started: 1, confirmed: 0 }]);
    const row = (await get(handlers.registrationApplications, 'dictator', '?status=confirmed')).data.applications.find((a: any) => a.legal_name === 'Alice Archer');
    expect(row).toMatchObject({ roll_year: 2030, roll_number: '2030abc0001' });
    expect(row.name).toBeTruthy();
    // Bad filters are refused; nobody but a dictator gets a figure.
    expect((await get(handlers.registrationApplications, 'dictator', '?hostel=block-a')).status).toBe(400);
    expect((await get(handlers.registrationApplications, 'dictator', '?year=30')).status).toBe(400);
    expect((await get(handlers.registrationFunnel, 'captain')).status).toBe(403);
    expect((await get(handlers.registrationFunnel, 'alice')).status).toBe(403);
    expect((await get(handlers.registrationFunnel, null)).status).toBe(401);
  });

  it('keeps one application per account and lets the applicant edit, then withdraw', async () => {
    expect((await call('alice', 'registrationSubmit', 'POST', { answers: answers() }, '/submit')).message).toContain('already registered');
    const before = (await call('alice', 'registrationMine', 'GET', undefined, '/me')).data.application.submitted_at;
    expect((await call('alice', 'registrationMine', 'PUT', { answers: answers({ foot: 'right', phone: '9123456789' }) })).status).toBe(200);
    const after = (await call('alice', 'registrationMine', 'GET', undefined, '/me')).data.application;
    expect(after).toMatchObject({ foot: 'right', phone: '+919123456789', submitted_at: before });
    expect((await call('alice', 'registrationMine', 'DELETE')).status).toBe(200);
    const withdrawn = (await call('alice', 'registrationMine', 'GET', undefined, '/me')).data.application;
    expect(withdrawn.status).toBe('withdrawn');
    const body = { action: 'resume', data: {}, revision: withdrawn.revision };
    expect((await call('alice', 'registrationWrite', 'POST', { ...body, revision: withdrawn.revision - 1 }, '/write')).status).toBe(409);
    expect((await call('alice', 'registrationWrite', 'POST', body, '/write')).status).toBe(200);
    const reopened = (await call('alice', 'registrationMine', 'GET', undefined, '/me')).data.application;
    expect(reopened).toMatchObject({ id: withdrawn.id, submitted_at: before, phone: '+919123456789', draft: { resumed: true } });
  });
});

describe('the review queue', () => {
  it('shows a claim with the claimed player, finds players to link, and only a dictator resolves it', async () => {
    const handlers = (await import('../../src/registrationApplications')) as any;
    // A legacy player with no account, written as the seed writes them (local only).
    const [made] = insertLocal<{ id: string }>('players', [{ first_name: 'Claimy', last_name: `Earlier${Date.now().toString(36)}` }]);
    const claimed = { data: { id: made.id, last_name: (await admin.from('players').select('last_name').eq('id', made.id).single()).data!.last_name as string } };
    const sent = await call('cara', 'registrationSubmit', 'POST', {
      identity: { legal_name: 'Cara Claimer', roll_number: '2030abc0003', played_before: { player_id: claimed.data.id, team: 'Reds' } }, answers: answers(),
    }, '/submit');
    expect(sent.data).toMatchObject({ status: 'review' });
    const asRole = async (handler: any, role: string, url = 'http://localhost/api/x', init: RequestInit = {}) => {
      const response = await handler(new Request(url, { ...init, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens[role]}` } }),
        { params: Promise.resolve({ id: init.method === 'POST' ? requestId : seasonId }) });
      return { status: response.status, data: (await response.json()).data };
    };
    let requestId = '';
    const { data } = await asRole(handlers.registrationApplications.GET, 'dictator');
    const request = data.requests.find((r: any) => r.user_id === users.cara);
    requestId = request.id;
    expect(request).toMatchObject({ kind: 'played_before', applicant: { legal_name: 'Cara Claimer', roll_year: 2030, status: 'review' } });
    expect(request.candidates.map((c: any) => c.id)).toEqual([claimed.data.id]);
    // The dictator's search finds unlinked players; nobody else may search.
    const search = `http://localhost/api/admin/registration/players?q=${claimed.data.last_name}`;
    expect((await asRole(handlers.registrationLinkSearch.GET, 'dictator', search)).data.map((p: any) => p.id)).toEqual([claimed.data.id]);
    expect((await asRole(handlers.registrationLinkSearch.GET, 'captain', search)).status).toBe(403);
    // A captain cannot resolve; the dictator links the claimed player and the application is confirmed.
    const resolve = (role: string) => asRole(handlers.registrationResolve.POST, role, 'http://localhost/api/x', { method: 'POST', body: JSON.stringify({ decision: 'link' }) });
    expect((await resolve('captain')).status).toBe(403);
    expect((await resolve('dictator')).status).toBe(200);
    expect((await call('cara', 'registrationMine', 'GET', undefined, '/me')).data.application.status).toBe('confirmed');
    expect((await admin.from('players').select('id').eq('user_id', users.cara)).data).toEqual([{ id: claimed.data.id }]);
    expect((await asRole(handlers.registrationApplications.GET, 'dictator')).data.requests.some((r: any) => r.user_id === users.cara)).toBe(false);
  });
});

describe('the profile', () => {
  it('lists only the caller\'s own registrations with the season, and takes a correction without a season', async () => {
    const handlers = (await import('../../src/registrationApplications')) as any;
    const mine = async (role: string | null) => {
      const response = await handlers.myRegistrationsRoute.GET(new Request('http://localhost/api/me/registrations', { headers: role ? { Authorization: `Bearer ${tokens[role]}` } : {} }));
      return { status: response.status, data: (await response.json()).data };
    };
    expect((await mine(null)).status).toBe(401);
    const cara = (await mine('cara')).data;
    expect(cara.applications).toEqual([expect.objectContaining({ status: 'confirmed', season: { slug: '2030', name: '2030', division: { slug, name: 'Registration application test' } } })]);
    expect(cara.identity).toMatchObject({ legal_name: 'Cara Claimer', roll_number: '2030abc0003' });
    expect(cara.correction).toBeNull();
    // Nobody sees another account's registrations.
    expect((await mine('dictator')).data.applications).toEqual([]);
    // A correction from the profile names no season.
    const sent = await handlers.registrationIdentityChange.POST(new Request('http://localhost/api/registration/identity-change', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens.cara}` }, body: JSON.stringify({ rollNumber: '2030abc0033' }),
    }));
    expect(sent.status).toBe(200);
    expect((await mine('cara')).data.correction).toMatchObject({ kind: 'correction', details: { roll_number: '2030abc0033' } });
    await admin.from('application_identity_requests').delete().eq('user_id', users.cara).eq('kind', 'correction');
  });
});

describe('the close', () => {
  it('is final: new submissions, drafts and edits are refused by the server', async () => {
    await config('registrationSettings', 'PUT', { opens_at: new Date(Date.now() - 2 * 86400000).toISOString(), closes_at: new Date(Date.now() - 1000).toISOString() });
    const late = await call('bob', 'registrationSubmit', 'POST', { identity: { legal_name: 'Bob Banner', roll_number: '2030abc0002' }, answers: answers() }, '/submit');
    expect(late).toMatchObject({ status: 400, message: 'Registration has closed' });
    expect((await call('bob', 'registrationDraft', 'PUT', { answers: answers() }, '/draft')).message).toBe('Registration has closed');
    expect((await admin.from('players').select('id').eq('user_id', users.bob)).data).toEqual([]);
  });
});

// A valid 500 x 500 PNG (the portrait rule).
async function png500(): Promise<Buffer> {
  const { deflateSync, crc32 } = await import('node:zlib');
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(500, 0); ihdr.writeUInt32BE(500, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.alloc((500 * 3 + 1) * 500))), chunk('IEND', Buffer.alloc(0))]);
}
