import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app';
import { bindBuckets } from '../../src/lib/storage';
import { memoryBucket, memoryVideoBucket } from './memory-bucket';

beforeAll(() => {
  Object.assign(process.env, { SUPABASE_URL: 'http://127.0.0.1:54321', SUPABASE_PUBLISHABLE_KEY: 'test', SL_ENVIRONMENT: 'local' });
});

// The home video is read from the bound bucket alone: any request to a public host fails the test.
const fetched = vi.fn(() => Promise.reject(new Error('the home video must not be fetched from a public host')));
vi.stubGlobal('fetch', fetched);
afterEach(() => { bindBuckets({}); fetched.mockClear(); });

const master = '#EXTM3U\n#EXT-X-MEDIA:TYPE=SUBTITLES,URI="subs/en.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=1\nv0/index.m3u8\nhttps://elsewhere.example/v1/index.m3u8\n../wsl1/v0/index.m3u8\n';
const held = {
  'home-v1/master.m3u8': master,
  'home-v1/v0/chunk_000.ts': '0123456789',
  'home-v3/v0/chunk_000.ts': 'x',
};
// The files sit in the bucket the video came from; a ported copy under video/ is read first (see the last test).
const bound = () => bindBuckets({ R2_OLD_VIDEO: memoryVideoBucket(held) });
const get = (path: string, init: RequestInit = {}, device = 'viewer') =>
  createApp().request(`http://localhost/api/media/${path}`, { ...init, headers: { 'user-agent': device, ...(init.headers as Record<string, string>) } });

it('serves raster portraits with missing or generic storage metadata', async () => {
  const store = memoryBucket();
  const base = 'https://portraits.example.test';
  process.env.MEDIA_BASE_PLAYERS = base;
  bindBuckets({ R2_PLAYERS: store.bucket });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jKioAAAAASUVORK5CYII=', 'base64');
  store.objects.set('players/untyped.png', { body: png });
  store.objects.set('players/generic.png', { body: png, contentType: 'application/octet-stream' });
  store.objects.set('players/bad.png', { body: new TextEncoder().encode('<html>'), contentType: 'application/octet-stream' });
  const asset = (key: string) => get(`poster-asset?src=${encodeURIComponent(`${base}/players/${key}`)}`);
  for (const key of ['untyped.png', 'generic.png']) {
    const response = await asset(key);
    expect([response.status, response.headers.get('content-type')]).toEqual([200, 'image/png']);
    expect(Buffer.from(await response.arrayBuffer())).toEqual(png);
  }
  for (const key of ['bad.png', 'missing.png', 'pending/untyped.png']) expect((await asset(key)).status).toBe(404);
});

describe('home video from the bound bucket', () => {
  it('serves a held object whole, with its content type and caching', async () => {
    bound();
    const res = await get('home-v1/v0/chunk_000.ts');
    expect([res.status, res.headers.get('content-type'), await res.text()]).toEqual([200, 'video/mp2t', '0123456789']);
    expect(res.headers.get('cache-control')).toContain('immutable');
    expect(res.headers.get('accept-ranges')).toBe('bytes');
  });

  it('answers a valid range with 206 and Content-Range', async () => {
    bound();
    const res = await get('home-v1/v0/chunk_000.ts', { headers: { range: 'bytes=2-5' } });
    expect([res.status, res.headers.get('content-range'), await res.text()]).toEqual([206, 'bytes 2-5/10', '2345']);
    const open = await get('home-v1/v0/chunk_000.ts', { headers: { range: 'bytes=7-' } });
    expect([open.status, open.headers.get('content-range'), await open.text()]).toEqual([206, 'bytes 7-9/10', '789']);
  });

  it('answers an unsatisfiable range with 416 and ignores a malformed one', async () => {
    bound();
    const past = await get('home-v1/v0/chunk_000.ts', { headers: { range: 'bytes=20-' } });
    expect([past.status, past.headers.get('content-range')]).toEqual([416, 'bytes */10']);
    const junk = await get('home-v1/v0/chunk_000.ts', { headers: { range: 'pages=1-2' } });
    expect([junk.status, await junk.text()]).toEqual([200, '0123456789']);
  });

  it('answers HEAD with the headers and no body', async () => {
    bound();
    const res = await createApp().request('http://localhost/api/media/home-v1/v0/chunk_000.ts', { method: 'HEAD', headers: { 'user-agent': 'head' } });
    expect([res.status, res.headers.get('content-length'), await res.text()]).toEqual([200, '10', '']);
  });

  it('answers 404 for a file it does not hold and for the retired legacy stream names', async () => {
    bound();
    for (const old of ['superLeague1', 'wsl1', 'freshers1']) expect((await get(`${old}/v0/chunk_000.ts`)).status, old).toBe(404);
    expect((await get('home-v1/v9/chunk_000.ts')).status).toBe(404);
  });

  it('answers 503 when the video binding is missing', async () => {
    bindBuckets({});
    const res = await get('home-v1/master.m3u8');
    expect(res.status).toBe(503);
    expect((await res.json()).error).toMatch(/not configured/);
  });

  it('rewrites a playlist to same-origin files inside its stream and drops everything else', async () => {
    bound();
    const res = await get('home-v1/master.m3u8');
    expect([res.status, res.headers.get('content-type')]).toEqual([200, 'application/vnd.apple.mpegurl']);
    const lines = (await res.text()).split('\n');
    expect(lines).toContain('#EXT-X-MEDIA:TYPE=SUBTITLES,URI="/api/media/home-v1/subs/en.m3u8"');
    expect(lines).toContain('/api/media/home-v1/v0/index.m3u8');
    expect(lines.join('\n')).not.toMatch(/elsewhere\.example|wsl1/);
  });

  it('serves a published home folder by its fixed name and refuses any other folder', async () => {
    bound();
    expect((await get('home-v3/v0/chunk_000.ts', {}, 'names')).status).toBe(200);
    for (const path of ['home-v0/master.m3u8', 'backup/dump.sql', 'home-v3x/master.m3u8']) {
      expect((await get(path, {}, 'names')).status, path).toBe(404);
    }
  });

  it('never contacts a public host', async () => {
    bound();
    await get('home-v1/master.m3u8');
    await get('home-v1/v9/missing.ts');
    expect(fetched).not.toHaveBeenCalled();
  });

  it('does not let video files use up the allowance for pages and data', async () => {
    bound();
    for (let i = 0; i < 150; i += 1) expect((await get('home-v1/v0/chunk_000.ts')).status).toBe(200);
    expect((await get('not-a-stream/x.ts')).status).toBe(404);
    expect((await createApp().request('http://localhost/api/nothing-here', { headers: { 'user-agent': 'viewer' } })).status).toBe(404);
  });

  it('still limits video files and, separately, other reads', async () => {
    bound();
    const app = createApp();
    const statuses = async (path: string, count: number) => {
      let last = 0;
      for (let i = 0; i < count; i += 1) last = (await app.request(`http://localhost/api${path}`, { headers: { 'user-agent': 'heavy' } })).status;
      return last;
    };
    expect(await statuses('/nothing-here', 61)).toBe(429);
    expect(await statuses('/media/home-v1/v0/chunk_000.ts', 600)).toBe(200);
    expect(await statuses('/media/home-v1/v0/chunk_000.ts', 1)).toBe(429);
  });
  it('reads a ported stream from video/ in the new bucket, and the old bucket only for a stream not copied yet', async () => {
    bindBuckets({ R2_VIDEO: memoryVideoBucket({ 'video/home-v1/v0/chunk_000.ts': 'NEW-COPY' }), R2_OLD_VIDEO: memoryVideoBucket(held) });
    expect(await (await get('home-v1/v0/chunk_000.ts')).text()).toBe('NEW-COPY');
    expect(await (await get('home-v3/v0/chunk_000.ts')).text()).toBe('x');
    expect((await get('home-v9/v0/chunk_000.ts')).status).toBe(404);
  });
});
