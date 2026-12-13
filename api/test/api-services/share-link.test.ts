// Group: api-services. Link previews and short links through the mounted app against the local database: the preview
// read is cached briefly (never for an invite), a visitor gets one short code per public page without signing in, a
// team invite or a page that is not public gets none, the endpoint has its own per-device limit, and a cover's size is
// read from its header.
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { imageSize } from '../../src/lib/posterImage';
import { clients, localKeys } from '../auth/local-supabase';

let app: ReturnType<typeof createApp>;
let matchId = '';
let hiddenMatchId = '';
const get = (path: string, agent = 'share-link-test') => app.request(`http://localhost/api${path}`, { headers: { 'User-Agent': agent } });
const post = (body: unknown, agent = 'share-link-test') => app.request('http://localhost/api/share/link', {
  method: 'POST', headers: { 'User-Agent': agent, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

beforeAll(async () => {
  const k = localKeys();
  Object.assign(process.env, { SUPABASE_URL: k.url, SUPABASE_PUBLISHABLE_KEY: k.publishable, SUPABASE_SECRET_KEY: k.secret, SL_ENVIRONMENT: 'local' });
  app = createApp();
  const { admin } = clients(k);
  const { data: open } = await admin.from('matches').select('id, season:seasons!inner(visibility, archived_at, division:divisions!inner(visibility, archived_at))')
    .eq('season.visibility', 'public').is('season.archived_at', null).eq('season.division.visibility', 'public').is('season.division.archived_at', null).limit(1);
  matchId = open?.[0]?.id;
  const { data: hidden } = await admin.from('matches').select('id, season:seasons!inner(visibility)').eq('season.visibility', 'hidden').limit(1);
  hiddenMatchId = hidden?.[0]?.id ?? '00000000-0000-4000-8000-000000000000';
  expect(matchId).toMatch(/^[0-9a-f-]{36}$/);
});

describe('GET /api/share/meta', () => {
  it('answers a public page with the full image set, cached for a minute', async () => {
    const res = await get(`/share/meta?scope=match&params=${encodeURIComponent(JSON.stringify({ id: matchId }))}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=0, s-maxage=60');
    const { data } = await res.json() as { data: { title: string; url: string; image: Record<string, unknown> } };
    expect(data.url).toBe(`/matches/${matchId}`);
    expect(Object.keys(data.image).sort()).toEqual(['alt', 'height', 'type', 'url', 'width']);
  });

  it('never caches an invite and refuses unknown scopes and odd parameters', async () => {
    const res = await get(`/share/meta?scope=join&params=${encodeURIComponent(JSON.stringify({ token: 'A'.repeat(16) }))}`);
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect((await get('/share/meta?scope=admin')).status).toBe(400);
    expect((await get(`/share/meta?scope=match&params=${encodeURIComponent('{"id": "x y"}')}`)).status).toBe(400);
    expect((await get('/share/meta?scope=match&params=not-json')).status).toBe(400);
  });
});

describe('POST /api/share/link', () => {
  it('gives a visitor one short code per public page', async () => {
    const first = await post({ scope: 'match', params: { id: matchId } }, 'share-link-visitor');
    expect(first.status).toBe(200);
    const { data } = await first.json() as { data: { code: string; url: string; path: string } };
    expect(data.code).toMatch(/^[0-9A-Za-z]{7}$/);
    expect(data).toMatchObject({ url: `/s/${data.code}`, path: `/matches/${matchId}` });
    const again = await (await post({ scope: 'match', params: { id: matchId } }, 'share-link-visitor')).json() as { data: { code: string } };
    expect(again.data.code).toBe(data.code);
    const resolved = await (await get(`/share/meta?scope=short&params=${encodeURIComponent(JSON.stringify({ code: data.code }))}`)).json() as { data: { url: string; path: string } };
    expect(resolved.data).toMatchObject({ url: `/s/${data.code}`, path: `/matches/${matchId}` });
  });

  it('refuses an invite, a page that is not public and a malformed request', async () => {
    expect((await post({ scope: 'join', params: { token: 'A'.repeat(16) } }, 'share-link-denied')).status).toBe(400);
    expect((await post({ scope: 'match', params: { id: hiddenMatchId } }, 'share-link-denied')).status).toBe(404);
    expect((await post({ scope: 'match', params: { id: matchId }, version: 'bad version!' }, 'share-link-denied')).status).toBe(400);
    expect((await post(null, 'share-link-denied')).status).toBe(400);
  });

  it('limits each device to twenty a minute', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 21; i += 1) statuses.push((await post({ scope: 'home', params: {} }, 'share-link-burst')).status);
    expect(statuses.slice(0, 20).every((s) => s === 200)).toBe(true);
    expect(statuses[20]).toBe(429);
  });
});

describe('imageSize', () => {
  it('reads PNG, JPEG and WebP sizes from the header', () => {
    const png = new Uint8Array(24);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0x04, 0xb0, 0, 0, 0x02, 0x76]);
    expect(imageSize(png)).toEqual({ width: 1200, height: 630 });
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 0x02, 0x76, 0x04, 0xb0, 3, 0, 0]);
    expect(imageSize(jpeg)).toEqual({ width: 1200, height: 630 });
    const webp = new Uint8Array(30);
    webp.set([...'RIFF'].map((c) => c.charCodeAt(0)), 0);
    webp.set([...'WEBPVP8X'].map((c) => c.charCodeAt(0)), 8);
    webp.set([0xaf, 0x04, 0x00, 0x75, 0x02, 0x00], 24);
    expect(imageSize(webp)).toEqual({ width: 1200, height: 630 });
    expect(imageSize(new Uint8Array([1, 2, 3]))).toBeNull();
  });
});
