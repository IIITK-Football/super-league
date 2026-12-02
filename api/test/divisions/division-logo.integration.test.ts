// Group: divisions. A dictator uploads, replaces and removes a division's logo through the Worker: stored under a server
// key in the logos bucket, saved with update_division as the caller, the old file removed only after the new value is
// saved. Every other role and a visitor are refused and store nothing; invalid files and a missing binding change nothing.
// Runs the Worker app against THIS repository's local Supabase stack (127.0.0.1:54321).
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app';
import { bindBuckets } from '../../src/lib/storage';
import { clients, localKeys, uniqueEmail } from '../auth/local-supabase';
import { memoryBucket } from '../api-services/memory-bucket';
import { makePng } from '../../../scripts/media-fixtures.mjs';

// One test makes the database call fail, to prove no orphan object is left behind.
let failUpdate = false;
vi.mock('../../src/lib/supabase/clients', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/lib/supabase/clients')>();
  return {
    ...real,
    requestClient: (request: Request) => {
      const client = real.requestClient(request);
      return new Proxy(client, {
        get(target, prop) {
          if (prop === 'rpc') {
            return (name: string, args: never) => (failUpdate && name === 'update_division'
              ? Promise.resolve({ data: null, error: { message: 'update refused', code: 'XX000' } })
              : target.rpc(name, args));
          }
          const value = (target as unknown as Record<string | symbol, unknown>)[prop];
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
    },
  };
});

const BASE = 'https://pub-logos.example.test';
let app: ReturnType<typeof createApp>;
let admin: ReturnType<typeof clients>['admin'];
let store = memoryBucket();
let divisionId = '';
const users: string[] = [];
const token: Record<string, string> = {};
const tag = `dl${Date.now().toString(36)}`;

async function account(label: string, role?: string) {
  const keys = localKeys();
  const { data, error } = await admin.auth.admin.createUser({ email: uniqueEmail(`${tag}-${label}`), email_confirm: true });
  if (error) throw error;
  users.push(data.user.id);
  if (role) await admin.from('user_roles').upsert({ user_id: data.user.id, role }, { onConflict: 'user_id,role', ignoreDuplicates: true });
  const link = await admin.auth.admin.generateLink({ type: 'magiclink', email: data.user.email! });
  const verified = await clients(keys).anon().auth.verifyOtp({ token_hash: link.data.properties!.hashed_token, type: 'magiclink' });
  if (verified.error) throw verified.error;
  return verified.data.session!.access_token;
}

const png = (w = 128, h = 128, style = 'badge', index = 1) => new Uint8Array(makePng(w, h, style, index) as Buffer);
const form = (bytes: Uint8Array, name = 'logo.png', type = 'image/png') => {
  const body = new FormData();
  body.set('logo', new File([bytes as BlobPart], name, { type }));
  return body;
};
const url = (id = divisionId) => `http://localhost/api/admin/divisions/${id}/logo`;
const post = (who: string | null, body: FormData, id = divisionId) =>
  app.request(url(id), { method: 'POST', body, headers: who ? { Authorization: `Bearer ${token[who]}`, 'user-agent': `dl-${who}` } : { 'user-agent': 'dl-none' } });
const remove = (who: string | null, id = divisionId) =>
  app.request(url(id), { method: 'DELETE', headers: who ? { Authorization: `Bearer ${token[who]}`, 'user-agent': `dl-${who}` } : { 'user-agent': 'dl-none' } });
const logoUrl = async () => (await admin.from('divisions').select('logo_url').eq('id', divisionId).single()).data!.logo_url as string | null;
const keysHeld = () => [...store.objects.keys()].sort();

beforeAll(async () => {
  const keys = localKeys();
  Object.assign(process.env, {
    SUPABASE_URL: keys.url, SUPABASE_PUBLISHABLE_KEY: keys.publishable, SUPABASE_SECRET_KEY: keys.secret,
    SL_ENVIRONMENT: 'local', MEDIA_BASE_LOGOS: BASE,
  });
  admin = clients(keys).admin;
  app = createApp();
  for (const [label, role] of [['dictator', 'dictator'], ['captain', 'captain'], ['scorer', 'scorer'], ['editor', 'editor'], ['normal', undefined]] as const) {
    token[label] = await account(label, role);
  }
  const made = await admin.from('divisions').insert({ slug: `logo-${tag}`, name: `Logo test ${tag}`, short_name: 'LT' }).select('id').single();
  if (made.error) throw made.error;
  divisionId = made.data.id;
}, 90000);

afterAll(async () => {
  bindBuckets({});
  if (!admin) return;
  if (divisionId) await admin.from('divisions').delete().eq('id', divisionId);
  for (const id of users) await admin.auth.admin.deleteUser(id);
}, 60000);

beforeEach(async () => {
  failUpdate = false;
  store = memoryBucket();
  bindBuckets({ R2_LOGOS: store.bucket });
  await admin.from('divisions').update({ logo_url: null }).eq('id', divisionId);
});

describe('a dictator manages the logo', () => {
  it('uploads a PNG under a server key and saves its address on the division', async () => {
    const res = await post('dictator', form(png(), '../../evil.html.png'));
    expect(res.status).toBe(200);
    const body = await res.json();
    const [key] = keysHeld();
    expect(key).toMatch(new RegExp(`^divisions/${divisionId}/[0-9a-f-]{8,}\\.png$`));
    expect(key).not.toMatch(/evil|\.\./);
    expect(body.data.logo_url).toBe(`${BASE}/${key}`);
    expect(await logoUrl()).toBe(`${BASE}/${key}`);
    expect(store.objects.get(key)?.contentType).toBe('image/png');
  });

  it('replaces it: a new key, and the old file goes only after the new value is saved', async () => {
    await post('dictator', form(png(128, 128, 'rings', 2)));
    const [first] = keysHeld();
    const res = await post('dictator', form(png(160, 160, 'stripes', 3)));
    expect(res.status).toBe(200);
    const [second] = keysHeld();
    expect(keysHeld()).toHaveLength(1);
    expect(second).not.toBe(first);
    expect(await logoUrl()).toBe(`${BASE}/${second}`);
  });

  it('keeps the old logo and stores nothing new when saving the division fails', async () => {
    await post('dictator', form(png()));
    const [first] = keysHeld();
    failUpdate = true;
    const res = await post('dictator', form(png(160, 160, 'dots', 4)));
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(keysHeld()).toEqual([first]);
    expect(await logoUrl()).toBe(`${BASE}/${first}`);
  });

  it('removes it, deleting the file, and removing again is harmless', async () => {
    await post('dictator', form(png()));
    expect((await remove('dictator')).status).toBe(200);
    expect(await logoUrl()).toBeNull();
    expect(keysHeld()).toEqual([]);
    expect((await remove('dictator')).status).toBe(200);
  });

  it('never deletes an address that is not one of its own files', async () => {
    await admin.from('divisions').update({ logo_url: 'https://elsewhere.example.test/logo.png' }).eq('id', divisionId);
    await store.bucket.put('divisions/keep.png', new Uint8Array([1]));
    expect((await remove('dictator')).status).toBe(200);
    expect(keysHeld()).toEqual(['divisions/keep.png']);
    expect(await logoUrl()).toBeNull();
  });
});

describe('everyone else is refused and nothing changes', () => {
  it.each(['captain', 'scorer', 'editor', 'normal'])('a %s cannot upload or remove', async (who) => {
    await admin.from('divisions').update({ logo_url: `${BASE}/divisions/${divisionId}/existing.png` }).eq('id', divisionId);
    expect((await post(who, form(png()))).status).toBe(403);
    expect((await remove(who)).status).toBe(403);
    expect(keysHeld()).toEqual([]);
    expect(await logoUrl()).toBe(`${BASE}/divisions/${divisionId}/existing.png`);
  });

  it('a visitor without a session is refused', async () => {
    expect((await post(null, form(png()))).status).toBe(401);
    expect((await remove(null)).status).toBe(401);
    expect(keysHeld()).toEqual([]);
  });
});

describe('invalid requests change nothing', () => {
  const bad: [string, () => FormData, number][] = [
    ['a JPEG sent as a PNG', () => form(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])), 400],
    ['a file typed as JPEG', () => form(png(), 'logo.jpg', 'image/jpeg'), 400],
    ['an SVG', () => form(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), 'logo.svg', 'image/svg+xml'), 400],
    ['a PNG that is too small', () => form(png(32, 32)), 400],
    ['a PNG that is too big', () => form(png(2100, 8)), 400],
    ['a file over 2 MB', () => form(new Uint8Array([...png(), ...new Uint8Array(3 * 1024 * 1024)])), 413],
    ['no file', () => new FormData(), 400],
  ];
  it.each(bad)('%s', async (_name, build, status) => {
    const res = await post('dictator', build());
    expect(res.status).toBe(status);
    expect(keysHeld()).toEqual([]);
    expect(await logoUrl()).toBeNull();
  });

  it('an unknown or malformed division', async () => {
    expect((await post('dictator', form(png()), '00000000-0000-4000-8000-00000000dead')).status).toBe(404);
    expect((await post('dictator', form(png()), 'not-an-id')).status).toBe(400);
    expect(keysHeld()).toEqual([]);
  });

  it('a missing logo binding answers 503 and changes nothing', async () => {
    bindBuckets({});
    expect((await post('dictator', form(png()))).status).toBe(503);
    expect(await logoUrl()).toBeNull();
  });
});
