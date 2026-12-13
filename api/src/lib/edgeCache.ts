// Public answers kept for a few seconds in Cloudflare's cache (the Cache API, free), so visitors who ask for the same
// page close together cost one set of database reads. Only the reads listed here, only without a session (a signed-in
// reader, who may see more and may just have changed something, always gets a fresh answer), and never an answer about
// a match in play. The browser is still told not to store it.
import type { Context, Next } from 'hono';

export const EDGE_SECONDS = 15;
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const PUBLIC_READS = new RegExp(`^/api/(league|standings|teams|leaderboard|players|players/${UUID}|matches/${UUID}/page|home/dashboard|home/settings)$`, 'i');

// The match page is polled while a match is waiting to kick off, so that is never kept either.
const WAITING = /\/page$/;

type EdgeStore = { match(key: Request): Promise<Response | undefined>; put(key: Request, response: Response): Promise<void> };
const store = (): EdgeStore | null => (globalThis as { caches?: { default?: EdgeStore } }).caches?.default ?? null;

const answer = (body: BodyInit | null, type: string | null, state: 'HIT' | 'MISS') =>
  new Response(body, { status: 200, headers: { 'Content-Type': type ?? 'application/json', 'Cache-Control': 'no-store', 'X-Edge-Cache': state } });

export async function edgeCache(c: Context, next: Next) {
  const cache = store();
  const url = new URL(c.req.url);
  if (!cache || c.req.method !== 'GET' || c.req.header('authorization') || process.env.SL_ENVIRONMENT === 'local'
    || !PUBLIC_READS.test(url.pathname)) return next();
  const key = new Request(url.toString());
  const hit = await cache.match(key).catch(() => undefined);
  if (hit) return answer(hit.body, hit.headers.get('Content-Type'), 'HIT');
  await next();
  if (c.res.status !== 200) return;
  const body = await c.res.text();
  const type = c.res.headers.get('Content-Type');
  const moving = body.includes('"status":"live"') || (WAITING.test(url.pathname) && body.includes('"status":"scheduled"'));
  if (!moving) {
    const put = cache.put(key, new Response(body, { headers: { 'Content-Type': type ?? 'application/json', 'Cache-Control': `public, s-maxage=${EDGE_SECONDS}` } })).catch(() => {});
    try { c.executionCtx.waitUntil(put); } catch { await put; }
  }
  c.res = undefined;
  c.res = answer(body, type, 'MISS');
}

// The home video and other public media read through this Worker (/api/media): the file is kept at Cloudflare's edge,
// so R2 is read once per location rather than once per viewer. A segment never changes (each video has its own folder);
// a playlist is kept five minutes. A range is answered from the kept file.
export async function mediaCache(c: Context, next: Next) {
  const cache = store();
  const url = new URL(c.req.url);
  if (!cache || c.req.method !== 'GET' || process.env.SL_ENVIRONMENT === 'local'
    || !url.pathname.startsWith('/api/media/') || url.pathname === '/api/media/poster-asset') return next();
  const range = c.req.header('range');
  const hit = await cache.match(new Request(url.toString(), { headers: range ? { range } : {} })).catch(() => undefined);
  const playlist = url.pathname.endsWith('.m3u8');
  const marked = (response: Response, state: 'HIT' | 'MISS') => {
    const headers = new Headers(response.headers);
    headers.set('X-Edge-Cache', state);
    if (playlist) headers.set('Cache-Control', 'public, max-age=30');
    return new Response(response.body, { status: response.status, headers });
  };
  if (hit) return marked(hit, 'HIT');
  await next();
  if (c.res.status !== 200 || range) return;
  const served = c.res;
  const copy = served.clone();
  const headers = new Headers(copy.headers);
  headers.delete('Server-Timing');
  if (playlist) headers.set('Cache-Control', 'public, max-age=300');
  const put = cache.put(new Request(url.toString()), new Response(copy.body, { status: 200, headers })).catch(() => {});
  try { c.executionCtx.waitUntil(put); } catch { await put; }
  c.res = undefined;
  c.res = marked(served, 'MISS');
}
