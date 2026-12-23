// Group: match-operations. Fixture share posters (SL-128): POST /api/admin/matches/:id/poster through the Worker app,
// against the local stack. A dictator and the match's assigned scorer store a poster; a scorer of another match, a
// captain and a normal account get 403 and a signed-out caller 401, and nothing is stored for them. The Worker checks
// the type, the header dimensions and the size; it stores both files under posters/<match>/<hash>, records them as the
// caller, and deletes the files the database releases (only the current and previous versions are kept).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { jpegSize, pngSize } from '../../src/lib/posterImage';
import { bindBuckets } from '../../src/lib/storage';
import { memoryBucket } from '../api-services/memory-bucket';
import { account, cleanup, startFixture, withPlayers, world } from './fixture';

const f = startFixture();
let w: Awaited<ReturnType<typeof world>>;
let ps: Awaited<ReturnType<typeof withPlayers>>;
let app: ReturnType<typeof createApp>;
let store = memoryBucket();
const who: Record<string, Awaited<ReturnType<typeof account>>> = {};
const tag = `po${Date.now().toString(36)}`;
const BASE = 'https://stg-media-logos.example.test';

/** A JPEG header with a frame of the given size (and filler, so files differ by `seed`). */
function jpeg(width: number, height: number, seed = 0, filler = 64): Uint8Array {
  const app0 = [0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00];
  const sof = [0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 255, width >> 8, width & 255, 0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1];
  return new Uint8Array([0xff, 0xd8, ...app0, ...sof, ...new Array(filler).fill(seed & 255), 0xff, 0xd9]);
}
function png(width: number, height: number): Uint8Array {
  const b = new Uint8Array(64);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, width);
  new DataView(b.buffer).setUint32(20, height);
  return b;
}

type Parts = { jpeg?: Uint8Array | null; png?: Uint8Array | null; layout?: string; home?: string; away?: string; jpegType?: string; preference?: Record<string, string> };
async function upload(token: string | null, match: string, parts: Parts = {}) {
  const form = new FormData();
  const j = parts.jpeg === undefined ? jpeg(1200, 630) : parts.jpeg;
  const p = parts.png === undefined ? png(2400, 1260) : parts.png;
  if (j) form.set('jpeg', new File([j.slice()], 'poster.jpg', { type: parts.jpegType ?? 'image/jpeg' }));
  if (p) form.set('png', new File([p.slice()], 'poster.png', { type: 'image/png' }));
  form.set('layout', parts.layout ?? 'logos');
  for (const [key, value] of Object.entries(parts.preference ?? {})) form.set(key, value);
  if (parts.home) form.set('home_player', parts.home);
  if (parts.away) form.set('away_player', parts.away);
  const res = await app.request(`http://localhost/api/admin/matches/${match}/poster`, {
    method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {}, body: form,
  });
  return { status: res.status, body: await res.json() };
}
const stored = async (id: string) => (await f.admin.from('matches')
  .select('share_image_url, poster_master_url, poster_previous_url, poster_version, poster_layout, poster_home_player, poster_away_player, poster_stale').eq('id', id).single()).data!;

beforeAll(async () => {
  Object.assign(process.env, {
    SUPABASE_URL: f.keys.url, SUPABASE_PUBLISHABLE_KEY: f.keys.publishable, SUPABASE_SECRET_KEY: f.keys.secret,
    SL_ENVIRONMENT: 'local', MEDIA_BASE_LOGOS: BASE,
  });
  app = createApp();
  w = await world(f, tag);
  ps = await withPlayers(f, w, tag);
  who.scorer = await account(f, 'scorer', ['scorer']);
  who.elsewhere = await account(f, 'elsewhere', ['scorer']);
  who.captain = await account(f, 'captain', ['captain']);
  who.normal = await account(f, 'normal');
  who.dictator = await account(f, 'dictator', ['dictator']);
  await f.admin.from('scorer_assignments').insert([{ user_id: who.scorer.id, match_id: w.matches[0] }, { user_id: who.elsewhere.id, match_id: w.matches[1] }]);
  await f.admin.from('captain_assignments').insert({ team_entry_id: w.entries.cur[0], user_id: who.captain.id });
}, 120000);
afterAll(async () => { bindBuckets({}); await cleanup(f, ps?.all); }, 60000);
beforeEach(() => {
  store = memoryBucket();
  bindBuckets({ R2_LOGOS: store.bucket });
});

describe('header checks', () => {
  it('reads the frame size of a JPEG and the IHDR size of a PNG', () => {
    expect(jpegSize(jpeg(1200, 630))).toEqual({ width: 1200, height: 630 });
    expect(pngSize(png(2400, 1260))).toEqual({ width: 2400, height: 1260 });
    expect(jpegSize(png(1200, 630))).toBeNull();
    expect(pngSize(jpeg(1200, 630))).toBeNull();
  });
});

describe('who may store a poster', () => {
  it('asks a signed-out caller to sign in', async () => {
    expect((await upload(null, w.matches[0])).status).toBe(401);
  });
  it.each(['elsewhere', 'captain', 'normal'])('refuses a %s and stores nothing', async (role) => {
    const r = await upload(who[role].token, w.matches[0]);
    expect(r.status).toBe(403);
    expect(store.objects.size).toBe(0);
    expect((await stored(w.matches[0])).share_image_url).toBeNull();
  });
});

describe('what the Worker accepts', () => {
  it.each([
    ['a missing JPEG', { jpeg: null }, 400],
    ['a PNG sent as the preview', { jpeg: png(1200, 630) }, 400],
    ['a preview of the wrong size', { jpeg: jpeg(1200, 628) }, 400],
    ['a master of the wrong size', { png: png(1200, 630) }, 400],
    ['a preview over 300 KB', { jpeg: jpeg(1200, 630, 1, 310 * 1024) }, 413],
    ['an unknown layout', { layout: 'collage' }, 400],
  ] as [string, Parts, number][])('refuses %s', async (_label, parts, status) => {
    const r = await upload(who.dictator.token, w.matches[0], parts);
    expect(r.status).toBe(status);
    expect(store.objects.size).toBe(0);
  });
  it('refuses players who are not on their team\'s roster, and keeps no files', async () => {
    const r = await upload(who.dictator.token, w.matches[0], { layout: 'players', home: ps.away[0], away: ps.home[0] });
    expect(r.status).toBe(400);
    expect(store.objects.size).toBe(0);
  });
});

describe('storing and versions', () => {
  it('stores the assigned scorer\'s poster under the match and records it with the players', async () => {
    const r = await upload(who.scorer.token, w.matches[0], { layout: 'players', home: ps.home[0], away: ps.away[1] });
    expect(r.status).toBe(200);
    const keys = [...store.objects.keys()].sort();
    expect(keys).toHaveLength(2);
    expect(keys[0]).toMatch(new RegExp(`^posters/${w.matches[0]}/[0-9a-f]{40}\\.jpg$`));
    expect(keys[1]).toBe(keys[0].replace(/\.jpg$/, '.png'));
    expect(store.objects.get(keys[0])?.contentType).toBe('image/jpeg');
    const m = await stored(w.matches[0]);
    expect(m).toMatchObject({ share_image_url: `${BASE}/${keys[0]}`, poster_master_url: `${BASE}/${keys[1]}`, poster_version: 1,
      poster_layout: 'players', poster_home_player: ps.home[0], poster_away_player: ps.away[1], poster_stale: false });
    expect(r.body.data).toMatchObject({ version: 1, share_image_url: `${BASE}/${keys[0]}` });
  });

  it('keeps the current and previous versions and deletes older files', async () => {
    // One bucket across the three uploads (beforeEach gives each test a fresh one).
    const one = memoryBucket();
    bindBuckets({ R2_LOGOS: one.bucket });
    for (const seed of [21, 22, 23]) expect((await upload(who.dictator.token, w.matches[1], { jpeg: jpeg(1200, 630, seed) })).status).toBe(200);
    const m = await stored(w.matches[1]);
    const kept = [...one.objects.keys()].map((k) => `${BASE}/${k}`).sort();
    expect(kept).toEqual([m.share_image_url, m.poster_master_url, m.poster_previous_url, m.poster_previous_url!.replace(/\.jpg$/, '.png')].sort());
    expect(m.poster_version).toBe(3);
  });

  it('a redraw after a reschedule clears the stale mark', async () => {
    await f.admin.from('matches').update({ venue: 'Second turf' }).eq('id', w.matches[0]);
    expect((await stored(w.matches[0])).poster_stale).toBe(true);
    expect((await upload(who.scorer.token, w.matches[0], { jpeg: jpeg(1200, 630, 99) })).status).toBe(200);
    expect((await stored(w.matches[0])).poster_stale).toBe(false);
  });
});

describe('pictures for the poster canvas', () => {
  const asset = (src: string) => app.request(`http://localhost/api/media/poster-asset?src=${encodeURIComponent(src)}`);

  it('serves an image of this environment\'s own bucket from this origin', async () => {
    expect((await upload(who.scorer.token, w.matches[0], { jpeg: jpeg(1200, 630, 7) })).status).toBe(200);
    const m = await stored(w.matches[0]);
    const res = await asset(m.share_image_url!);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/jpeg');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(jpeg(1200, 630, 7));
  });

  it('refuses other hosts, a missing file, a climbing path and a pending portrait', async () => {
    for (const src of ['', 'https://elsewhere.example/a.png', `${BASE}/nothing.png`, `${BASE}/posters/%2E%2E/secret.png`, `${BASE}/players/pending/x.png`]) {
      expect((await asset(src)).status, src).toBe(404);
    }
  });
});

it('remembers a manual pair when saving crests and refuses an older poster version', async () => {
  const match = w.matches[0];
  const version = String((await stored(match)).poster_version);
  const preference = {
    expected_version: version, preference: 'manual',
    chosen_home_player: ps.home[0], chosen_away_player: ps.away[0],
  };
  const saved = await upload(who.scorer.token, match, { preference, jpeg: jpeg(1200, 630, 98) });
  expect(saved.status).toBe(200);
  expect(await stored(match)).toMatchObject({ poster_layout: 'logos', poster_home_player: null });
  const read = await f.admin.from('match_poster_preferences').select('mode,home_player_id,away_player_id').eq('match_id', match).single();
  expect(read.data).toEqual({ mode: 'manual', home_player_id: ps.home[0], away_player_id: ps.away[0] });
  expect((await upload(who.scorer.token, match, { preference: { expected_version: version, preference: 'crests' } })).status).toBe(409);
}, 30_000);
