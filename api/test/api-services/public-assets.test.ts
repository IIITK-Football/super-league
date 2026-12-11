// Group: api-services. Play-style icons, share images and the older portraits are read-only public assets served by the
// Worker from their bucket bindings (R2_PLAYSTYLES, R2_SCREENSHOT, R2_FRESHER): same-origin URLs, no bucket host anywhere.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app';
import { bindBuckets } from '../../src/lib/storage';
import { memoryBucket } from './memory-bucket';

beforeAll(() => {
  Object.assign(process.env, { SUPABASE_URL: 'http://127.0.0.1:54321', SUPABASE_PUBLISHABLE_KEY: 'test', SL_ENVIRONMENT: 'local' });
});
const fetched = vi.fn(() => Promise.reject(new Error('assets must not be fetched from a public host')));
vi.stubGlobal('fetch', fetched);
afterEach(() => { bindBuckets({}); fetched.mockClear(); });

const get = (path: string, init: RequestInit = {}) =>
  createApp().request(`http://localhost/api/media/${path}`, { ...init, headers: { 'user-agent': 'assets', ...(init.headers as Record<string, string>) } });

async function bound() {
  const playstyles = memoryBucket();
  const screenshot = memoryBucket();
  const fresher = memoryBucket();
  await playstyles.bucket.put('playstyles/aerial fortress.png', new Uint8Array([1, 2, 3]), { httpMetadata: { contentType: 'image/png' } });
  await screenshot.bucket.put('screenshots/home.png', new Uint8Array([4]), { httpMetadata: { contentType: 'image/png' } });
  await fresher.bucket.put('old.png', new Uint8Array([5]));
  bindBuckets({ R2_PLAYSTYLES: playstyles.bucket, R2_SCREENSHOT: screenshot.bucket, R2_OLD_FRESHER: fresher.bucket });
}

describe('public assets from bucket bindings', () => {
  it('reads a file the new bucket does not hold yet from the bucket it came from', async () => {
    const older = memoryBucket();
    await older.bucket.put('legacy.png', new Uint8Array([9]), { httpMetadata: { contentType: 'image/png' } });
    bindBuckets({ R2_PLAYSTYLES: memoryBucket().bucket, R2_OLD_PLAYSTYLES: older.bucket });
    const res = await get('playstyles/legacy.png');
    expect([res.status, [...new Uint8Array(await res.arrayBuffer())]]).toEqual([200, [9]]);
  });

  it.each([
    ['playstyles/aerial%20fortress.png', 'image/png', [1, 2, 3]],
    ['screenshot/home.png', 'image/png', [4]],
    ['fresher-images/old.png', 'image/png', [5]],
  ])('serves %s from its binding with a type and caching', async (path, type, bytes) => {
    await bound();
    const res = await get(path);
    expect([res.status, res.headers.get('content-type')]).toEqual([200, type]);
    expect(res.headers.get('cache-control')).toMatch(/max-age=\d+/);
    expect([...new Uint8Array(await res.arrayBuffer())]).toEqual(bytes);
    expect(fetched).not.toHaveBeenCalled();
  });

  it('answers 404 for a file the bucket does not hold and for a nested or traversing path', async () => {
    await bound();
    expect((await get('playstyles/missing.png')).status).toBe(404);
    for (const path of ['playstyles/a/b.png', 'playstyles/..%2Fsecret.png', 'playstyles/%2e%2e', 'playstyles/']) {
      expect((await get(path)).status, path).toBe(404);
    }
  });

  it('answers 503 when a binding is missing and never reads another bucket', async () => {
    bindBuckets({});
    expect((await get('playstyles/aerial%20fortress.png')).status).toBe(503);
  });

  it('does not expose the buckets the app writes to or the backup bucket', async () => {
    await bound();
    for (const path of ['backup/dump.sql', 'news-images/a.png', 'player-images/a.png']) {
      expect((await get(path)).status, path).toBe(404);
    }
  });

  it('answers HEAD without a body', async () => {
    await bound();
    const res = await createApp().request('http://localhost/api/media/playstyles/aerial%20fortress.png', { method: 'HEAD', headers: { 'user-agent': 'assets' } });
    expect([res.status, await res.text()]).toEqual([200, '']);
  });
});
