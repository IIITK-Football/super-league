// @vitest-environment node
// The edge cache holds public reads for visitors only, for a few seconds, and never a live match.
import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { edgeCache } from '../../src/lib/edgeCache';

const kept = new Map<string, Response>();
let calls = 0;
let body: unknown = { n: 1 };
const app = new Hono().basePath('/api');
app.use('*', edgeCache);
app.all('/standings', (c) => { calls += 1; return c.json(body as object); });
app.get('/scorer/matches', (c) => { calls += 1; return c.json({}); });

beforeEach(() => {
  vi.stubGlobal('caches', { default: {
    match: async (key: Request) => kept.get(key.url)?.clone(),
    put: async (key: Request, response: Response) => { kept.set(key.url, response); },
  } });
});
afterEach(() => { kept.clear(); calls = 0; body = { n: 1 }; vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const get = (path: string, init?: RequestInit) => app.request(`http://site${path}`, init);

describe('edge cache', () => {
  it('answers the second visitor from the cache, without letting the browser store it', async () => {
    const first = await get('/api/standings?division=a');
    const second = await get('/api/standings?division=a');
    expect([first.headers.get('X-Edge-Cache'), second.headers.get('X-Edge-Cache'), calls]).toEqual(['MISS', 'HIT', 1]);
    expect(await second.json()).toEqual({ n: 1 });
    expect(second.headers.get('Cache-Control')).toBe('no-store');
    expect(kept.values().next().value!.headers.get('Cache-Control')).toBe('public, s-maxage=15');
    expect((await get('/api/standings?division=b')).headers.get('X-Edge-Cache')).toBe('MISS');
  });

  it('is skipped for a signed-in reader, a write, an unlisted route and local development', async () => {
    await get('/api/standings', { headers: { Authorization: 'Bearer x' } });
    await get('/api/standings', { method: 'POST' });
    await get('/api/scorer/matches');
    vi.stubEnv('SL_ENVIRONMENT', 'local');
    await get('/api/standings');
    expect([calls, kept.size]).toEqual([4, 0]);
  });

  it('never keeps an answer about a match in play', async () => {
    body = { data: [{ status: 'live' }] };
    await get('/api/standings');
    const again = await get('/api/standings');
    expect([again.headers.get('X-Edge-Cache'), calls, kept.size]).toEqual(['MISS', 2, 0]);
  });
});
