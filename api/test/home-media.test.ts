import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { bindBuckets } from '../../backend/lib/storage';

beforeAll(() => {
  Object.assign(process.env, {
    SUPABASE_URL: 'http://127.0.0.1:54321', SUPABASE_PUBLISHABLE_KEY: 'test', SL_ENVIRONMENT: 'local', MEDIA_BASE_VIDEO: 'https://video.test',
  });
});
afterEach(() => { vi.unstubAllGlobals(); bindBuckets({}); });

const asked: string[] = [];
const stubVideo = () => vi.stubGlobal('fetch', (url: string) => { asked.push(String(url)); return Promise.resolve(new Response('x', { headers: { 'content-type': 'video/mp2t' } })); });
const from = (app: ReturnType<typeof createApp>, path: string, device: string) =>
  app.request(`http://localhost/api${path}`, { headers: { 'user-agent': device } });

describe('home video', () => {
  it('reads a file the bound video bucket holds, in ranges too, and the public host only for what it does not', async () => {
    stubVideo();
    const bytes = new TextEncoder().encode('0123456789');
    const held = (key: string) => (key === 'home-v1/v0/chunk_000.ts' ? { size: bytes.length } : null);
    bindBuckets({ R2_VIDEO: {
      head: async (key: string) => held(key),
      get: async (key: string, options?: { range: { offset: number; length: number } }) => {
        const part = options ? bytes.slice(options.range.offset, options.range.offset + options.range.length) : bytes;
        return held(key) && { size: bytes.length, body: new Response(part).body };
      },
    } });
    const app = createApp();
    const before = asked.length;
    const whole = await from(app, '/media/home-v1/v0/chunk_000.ts', 'bound');
    expect([whole.status, whole.headers.get('content-type'), await whole.text()]).toEqual([200, 'video/mp2t', '0123456789']);
    expect(whole.headers.get('cache-control')).toContain('immutable');
    const part = await app.request('http://localhost/api/media/home-v1/v0/chunk_000.ts', { headers: { range: 'bytes=2-5', 'user-agent': 'bound' } });
    expect([part.status, part.headers.get('content-range'), await part.text()]).toEqual([206, 'bytes 2-5/10', '2345']);
    expect(asked.length).toBe(before);
    expect((await from(app, '/media/wsl1/v0/chunk_000.ts', 'bound')).status).toBe(200);
    expect(asked.at(-1)).toBe('https://video.test/wsl1/v0/chunk_000.ts');
  });

  it('serves a published home folder by its fixed name and refuses any other folder', async () => {
    stubVideo();
    const app = createApp();
    expect((await from(app, '/media/home-v3/v0/chunk_000.ts', 'names')).status).toBe(200);
    expect(asked.at(-1)).toBe('https://video.test/home-v3/v0/chunk_000.ts');
    for (const path of ['/media/home-v0/master.m3u8', '/media/backup/dump.sql', '/media/home-v3x/master.m3u8']) {
      expect((await from(app, path, 'names')).status, path).toBe(404);
    }
  });

  it('does not let video files use up the allowance for pages and data', async () => {
    stubVideo();
    const app = createApp();
    for (let i = 0; i < 150; i += 1) expect((await from(app, '/media/home-v1/v0/chunk_000.ts', 'viewer')).status).toBe(200);
    expect((await from(app, '/media/not-a-stream/x.ts', 'viewer')).status).toBe(404);
    expect((await from(app, '/nothing-here', 'viewer')).status).toBe(404);
  });

  it('still limits video files and, separately, other reads', async () => {
    stubVideo();
    const app = createApp();
    const statuses = async (path: string, count: number) => {
      let last = 0;
      for (let i = 0; i < count; i += 1) last = (await from(app, path, 'heavy')).status;
      return last;
    };
    expect(await statuses('/nothing-here', 61)).toBe(429);
    expect(await statuses('/media/home-v1/v0/chunk_000.ts', 600)).toBe(200);
    expect(await statuses('/media/home-v1/v0/chunk_000.ts', 1)).toBe(429);
  });
});
