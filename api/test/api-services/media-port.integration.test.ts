// Group: api-services. The media port through the real routes and THIS repository's local Supabase stack: only a dictator
// can run it, every copy is verified before any address changes, the old buckets are only read, and undo restores every
// address exactly.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bindBuckets, type PortBucket } from '../../src/lib/storage';
import { account, startFixture, type Roles } from '../roles/fixture';

type Held = { body: Uint8Array; contentType?: string };
function portBucket(initial: Record<string, Held> = {}) {
  const objects = new Map<string, Held>(Object.entries(initial));
  const corrupt = new Set<string>();
  const bucket = {
    list: async () => ({ objects: [...objects].map(([key, o]) => ({ key, size: o.body.length, httpMetadata: { contentType: o.contentType } })), truncated: false }),
    get: async (key: string) => {
      const o = objects.get(key);
      if (!o) return null;
      const body = corrupt.has(key) ? new Uint8Array([...o.body, 0]) : o.body;
      return { size: body.length, arrayBuffer: async () => body.slice().buffer as ArrayBuffer, httpMetadata: { contentType: o.contentType } };
    },
    put: async (key: string, value: ArrayBuffer, options?: { httpMetadata?: { contentType?: string } }) => {
      objects.set(key, { body: new Uint8Array(value.slice(0)), contentType: options?.httpMetadata?.contentType });
    },
    // Writes the new bucket's object, bound so the test can also write plain objects through the Bucket shape.
    delete: async (key: string) => { objects.delete(key); },
  } satisfies PortBucket & { delete: (key: string) => Promise<void> };
  return { bucket, objects, corrupt };
}
const png = (n: number) => ({ body: new Uint8Array([0x89, 0x50, 0x4e, 0x47, n, n, n]), contentType: 'image/png' });

let f: Roles;
let dictator: string;
const tag = `port-${Date.now().toString(36)}`;
const made = { teams: [] as string[] };
const OLD = 'http://127.0.0.1:5173/api/local-media-old';
const NEW = 'http://127.0.0.1:5173/api/local-media';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const must = (r: { data: any; error: { message: string } | null }): any => {
  if (r.error) throw new Error(r.error.message);
  return r.data;
};
async function call(name: string, token: string | null, body: unknown = {}) {
  const mod = (await import('../../src/mediaPort')) as unknown as Record<string, Record<string, (r: Request) => Promise<Response>>>;
  const method = name === 'mediaPortStatus' ? 'GET' : 'POST';
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await mod[name][method](new Request(`http://localhost/api/admin/media/port`, { method, headers, body: method === 'GET' ? undefined : JSON.stringify(body) }));
  return { status: res.status, body: await res.json() };
}
const playerUrl = async (id: string) => must(await f.admin.from('players').select('image_url').eq('id', id).single()).image_url as string;
const teamUrl = async (id: string) => must(await f.admin.from('teams').select('logo_url').eq('id', id).single()).logo_url as string;

const oldPlayers = portBucket({ 'a b.png': png(1), 'unused.png': png(2) });
const oldLogos = portBucket({ 'crest.png': png(3) });
const newPlayers = portBucket();
const newLogos = portBucket();
let p1 = '';
let p2 = '';
let t1 = '';
let originals: { id: string; image_url: string | null }[] = [];

beforeAll(async () => {
  f = startFixture();
  Object.assign(process.env, {
    SUPABASE_URL: f.keys.url, SUPABASE_PUBLISHABLE_KEY: f.keys.publishable, SUPABASE_SECRET_KEY: f.keys.secret,
    SL_ENVIRONMENT: 'local', MEDIA_BASE_PLAYERS: `${NEW}/players`, MEDIA_BASE_LOGOS: `${NEW}/logos`, MEDIA_BASE_NEWS: `${NEW}/news`,
  });
  bindBuckets({
    R2_OLD_PLAYERS: oldPlayers.bucket, R2_OLD_LOGOS: oldLogos.bucket, R2_PLAYERS: newPlayers.bucket, R2_LOGOS: newLogos.bucket,
  });
  dictator = (await account(f, 'port-dictator', ['dictator'])).token;
  // A player needs a verified account, so two existing local players borrow an address and get theirs back afterwards.
  originals = must(await f.admin.from('players').select('id, image_url').limit(2)) as typeof originals;
  [p1, p2] = originals.map((row) => row.id);
  must(await f.admin.from('players').update({ image_url: `${OLD}/players/a%20b.png` }).eq('id', p1));
  must(await f.admin.from('players').update({ image_url: `${OLD}/players/gone.png` }).eq('id', p2));
  t1 = must(await f.admin.from('teams').insert({ name: `${tag} Team`, logo_url: `${OLD}/logos/crest.png` }).select('id').single()).id;
  made.teams.push(t1);
}, 60000);

afterAll(async () => {
  if (!f?.admin) return;
  await f.admin.from('media_rewrite_log').delete().gte('id', 0);
  await f.admin.from('media_moves').delete().gte('id', 0);
  for (const row of originals) await f.admin.from('players').update({ image_url: row.image_url }).eq('id', row.id);
  await f.admin.from('teams').delete().in('id', made.teams);
  for (const u of f.users) await f.admin.auth.admin.deleteUser(u);
  bindBuckets({});
}, 60000);

describe('porting stored media into the organised buckets', () => {
  it('is for a dictator only', async () => {
    const normal = (await account(f, 'port-normal')).token;
    for (const name of ['mediaPortStatus', 'mediaPortPlan', 'mediaPortCopy', 'mediaPortApply', 'mediaPortUndo']) {
      expect((await call(name, normal)).status, name).toBe(403);
      expect((await call(name, null)).status, name).toBe(401);
    }
  });

  it('plans the copies, the cells to change and the files that are missing', async () => {
    const plan = await call('mediaPortPlan', dictator);
    expect(plan.status).toBe(200);
    expect(plan.body.data).toMatchObject({ rewrites: 2, missingCount: 1 });
    expect(plan.body.data.missing[0].url).toBe(`${OLD}/players/gone.png`);
    expect(plan.body.data.moves).toBe(3); // two referenced files and the unused portrait (archived)
  });

  it('refuses to change any address before every copy is verified', async () => {
    expect((await call('mediaPortApply', dictator)).status).toBe(409);
    expect(await playerUrl(p1)).toBe(`${OLD}/players/a%20b.png`);
  });

  it('copies and verifies byte for byte, leaving the old buckets as they were', async () => {
    const copied = await call('mediaPortCopy', dictator, { limit: 20 });
    expect(copied.body.data).toMatchObject({ verified: 3, failed: 0, remaining: 0 });
    expect([...newPlayers.objects.keys()].sort()).toEqual([`players/${p1}.png`, 'archive/sl-local-player-images/unused.png'].sort());
    expect([...newLogos.objects.keys()]).toEqual([`teams/${t1}/logo.png`]);
    expect([...newPlayers.objects.get(`players/${p1}.png`)!.body]).toEqual([...png(1).body]);
    expect(newPlayers.objects.get(`players/${p1}.png`)!.contentType).toBe('image/png');
    expect([...oldPlayers.objects.keys()].sort()).toEqual(['a b.png', 'unused.png']);
  });

  it('points the addresses at the new copies, once', async () => {
    expect((await call('mediaPortApply', dictator)).body.data.rewritten).toBe(2);
    expect(await playerUrl(p1)).toBe(`${NEW}/players/players/${p1}.png`);
    expect(await teamUrl(t1)).toBe(`${NEW}/logos/teams/${t1}/logo.png`);
    expect(await playerUrl(p2)).toBe(`${OLD}/players/gone.png`); // a missing file is left as it was
    expect((await call('mediaPortApply', dictator)).body.data.rewritten).toBe(0);
  });

  it('undoes every address exactly', async () => {
    expect((await call('mediaPortUndo', dictator)).body.data.restored).toBe(2);
    expect(await playerUrl(p1)).toBe(`${OLD}/players/a%20b.png`);
    expect(await teamUrl(t1)).toBe(`${OLD}/logos/crest.png`);
    const status = await call('mediaPortStatus', dictator);
    expect(status.body.data.counts.reduce((n: number, row: { applied: number }) => n + Number(row.applied), 0)).toBe(0);
  });

  it('fails a copy that does not read back the same, and then refuses to apply', async () => {
    newPlayers.corrupt.add(`players/${p1}.png`);
    await f.admin.from('media_moves').update({ status: 'planned' }).eq('rewrite_row_id', p1);
    const copied = await call('mediaPortCopy', dictator, { limit: 5 });
    expect(copied.body.data).toMatchObject({ verified: 0, failed: 1, failedTotal: 1 });
    expect((await call('mediaPortApply', dictator)).status).toBe(409);
    expect(await playerUrl(p1)).toBe(`${OLD}/players/a%20b.png`);
  });
});
