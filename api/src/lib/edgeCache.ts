// Public answers kept for a few seconds in Cloudflare's cache (the Cache API, free), so visitors who ask for the same
// page close together cost one set of database reads. Only the reads listed here, only without a session (a signed-in
// reader, who may see more and may just have changed something, always gets a fresh answer), and never an answer about
// a match in play. The browser is still told not to store it.
import type { Context, Next } from 'hono';

export const EDGE_SECONDS = 15;
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const PUBLIC_READS = new RegExp(`^/api/(league|standings|teams|leaderboard|players|players/${UUID}|home/dashboard|home/settings)$`, 'i');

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
  if (!body.includes('"status":"live"')) {
    const put = cache.put(key, new Response(body, { headers: { 'Content-Type': type ?? 'application/json', 'Cache-Control': `public, s-maxage=${EDGE_SECONDS}` } })).catch(() => {});
    try { c.executionCtx.waitUntil(put); } catch { await put; }
  }
  c.res = undefined;
  c.res = answer(body, type, 'MISS');
}
