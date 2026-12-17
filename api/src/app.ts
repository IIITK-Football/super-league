// The Super League API as one Hono application (D-05: one modular Worker on the Pages origin, no gateway).
// It mounts the runtime-neutral handlers from ./handlers and applies the request rules in front of them:
// - reads: a per-device rate limit (video files have their own, larger one);
// - writes (POST, PUT, PATCH, DELETE): a valid Supabase session token, checked before any handler runs, then a
//   per-account rate limit. PATCH is now included (the earlier middleware missed it).
// Same origin only: the browser reaches this through the Pages /api function, so no CORS policy is served.
import { Hono } from 'hono';
import { devRoutes, routes, type RouteModule } from './routes';
import { checkRateLimit } from './lib/rate-limit';
import { edgeCache, mediaCache } from './lib/edgeCache';
import { boundBucket, isMediaPurpose , portBucket } from './lib/storage';
import { bearerToken, publicClient, requestClient, serverTiming, withTiming } from './lib/supabase/clients';

const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] as const;
const MUTATIONS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const fail = (status: number, message: string) =>
  Response.json({ success: false, message }, { status, headers: { 'Cache-Control': 'no-store' } });

async function restrictedSession(request: Request) {
  const { error } = await requestClient(request).rpc('check_signin_restriction');
  if (error?.message === 'Sign-in restricted for this account.') {
    return Response.json({ success: false, code: 'signin_restricted', message: error.message },
      { status: 403, headers: { 'Cache-Control': 'no-store' } });
  }
  return error ? fail(503, 'Could not check sign-in access.') : null;
}

async function sessionUserId(authorization: string | undefined): Promise<string | null> {
  const token = bearerToken(authorization);
  if (!token) return null;
  // An expired or otherwise unverifiable token can throw rather than return an error; either way it is no session.
  try {
    const { data, error } = await publicClient().auth.getClaims(token);
    if (error || !data?.claims?.sub) return null;
    return data.claims.sub;
  } catch {
    return null;
  }
}

// Fail closed on configuration: a non-production Worker (staging, local) never talks to the production database.
// Staging must carry the production project's reference (wrangler.jsonc) so this check cannot be skipped by omission.
export function configProblem(env: Record<string, string | undefined> = process.env): string | null {
  const environment = env.SL_ENVIRONMENT;
  const url = env.SUPABASE_URL ?? '';
  const productionRef = env.SL_PRODUCTION_SUPABASE_REF ?? '';
  if (!url) return 'SUPABASE_URL is not set.';
  if (environment === 'production') return null;
  if (environment === 'staging' && !productionRef) return 'SL_PRODUCTION_SUPABASE_REF is not set for staging.';
  if (productionRef && url.includes(productionRef)) return 'This non-production Worker is configured with the production database.';
  return null;
}

// The deployed release, for /api/health: the Worker version (from the version metadata binding) and the commit the
// deploy command passed as SL_COMMIT. Both are null locally.
let release: { id?: string; tag?: string } | undefined;
export function setRelease(metadata: { id?: string; tag?: string } | undefined) {
  release = metadata;
}

export function createApp() {
  const app = new Hono().basePath('/api');

  // Test routes have their own fail-closed target gate and accept visitors.
  for (const [path, load] of devRoutes) {
    app.all(path, async (c) => (await load())(c.req.raw));
  }

  app.use('*', async (_c, next) => {
    const problem = configProblem();
    if (problem) {
      console.error(`[CONFIG] refusing all requests: ${problem}`);
      return fail(503, 'The API is not configured correctly.');
    }
    return next();
  });

  // Every response carries Server-Timing (D-04): total time, Data API time and its sequential rounds; counts and
  // durations only, never a query, key or token. It is also explicit about caching (SL-031): API answers include live
  // scores and caller-specific data, so a response that does not choose its own policy is never stored by the browser
  // or anything between it and the Worker.
  app.use('*', async (c, next) => {
    const started = performance.now();
    const { result, timing } = withTiming(() => next());
    await result;
    const headers: [string, string][] = [['Server-Timing', serverTiming(timing, performance.now() - started)]];
    if (!c.res.headers.has('Cache-Control')) headers.push(['Cache-Control', 'no-store']);
    try {
      for (const [name, value] of headers) c.res.headers.set(name, value);
    } catch {
      c.res = new Response(c.res.body, c.res);
      for (const [name, value] of headers) c.res.headers.set(name, value);
    }
  });

  // The server's time, for the match clock: a phone measures its offset from this NTP-style (several requests, the
  // fastest round trip kept, half of it added), so every screen shows the same second. Never cached.
  app.get('/time', (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json({ now: Date.now() });
  });

  app.get('/health', (c) => c.json({
    ok: true,
    service: 'super-league-api',
    environment: process.env.SL_ENVIRONMENT ?? 'unknown',
    commit: process.env.SL_COMMIT ?? null,
    version: release?.id ?? null,
  }));

  app.use('*', async (c, next) => {
    const method = c.req.method;
    const authorization = c.req.header('authorization');
    const userId = authorization ? await sessionUserId(authorization) : null;
    const read = async () => {
      if (!userId) return next();
      // Signed reads use the same live restriction in PostgREST. Check in parallel and withhold the response.
      const [refusal] = await Promise.all([restrictedSession(c.req.raw), next()]);
      if (refusal) c.res = refusal;
    };

    if (c.req.path === '/api/partner/v1/feed') {
      if (method !== 'GET' && method !== 'HEAD') {
        c.header('Allow', 'GET, HEAD');
        return fail(405, 'Method Not Allowed');
      }
      return next();
    }
    if (!MUTATIONS.has(method)) {
      const device = `public_${c.req.header('cf-connecting-ip') ?? c.req.header('x-forwarded-for') ?? '127.0.0.1'}_${c.req.header('user-agent') ?? 'unknown-device'}`;
      // Video arrives as many small files (one every few seconds, per quality), so it has its own, larger allowance
      // and never uses up the one for pages and data.
      const media = c.req.path.startsWith('/api/media/');
      if (media) {
        if (!checkRateLimit(`media_${device}`, 600, 60_000).success) return fail(429, 'Too Many Requests');
        return read();
      }
      // A signed-in reader is counted by account: on a campus many phones share one address and the same browser, and
      // a registration rush must not exhaust one shared allowance. Visitors are still counted by address and browser.
      const reader = userId;
      const allowed = reader ? checkRateLimit(`reader_${reader}`, 120, 60_000) : checkRateLimit(device, 60, 60_000);
      if (!allowed.success) return fail(429, 'Too Many Requests');
      return read();
    }
    if (userId) {
      const refusal = await restrictedSession(c.req.raw);
      if (refusal) return refusal;
    }
    // A short link may be asked for by any visitor (its page is public already): counted per device, not signed in.
    if (c.req.path === '/api/share/link' && method === 'POST') {
      const device = `share_link_${c.req.header('cf-connecting-ip') ?? c.req.header('x-forwarded-for') ?? '127.0.0.1'}_${c.req.header('user-agent') ?? 'unknown-device'}`;
      if (!checkRateLimit(device, 20, 60_000).success) return fail(429, 'Too Many Requests');
      return next();
    }
    if (!userId) return fail(401, 'Unauthorized: Middleware blocked request. Token missing or invalid.');
    if (!checkRateLimit(`admin_${userId}`, 100, 60_000).success) return fail(429, 'Too Many Requests (Admin Limit Reached)');
    return next();
  });

  app.use('*', edgeCache);
  app.use('*', mediaCache);

  // Local development only: emulated buckets have no public URL, so wrangler dev serves them here. Disabled
  // everywhere else (staging and production browsers load media straight from the bucket's public URL).
  app.get('/local-media/:purpose/*', async (c) => {
    if (process.env.SL_ENVIRONMENT !== 'local') return fail(404, 'Not Found');
    const purpose = c.req.param('purpose');
    if (!isMediaPurpose(purpose)) return fail(404, 'Not Found');
    const key = new URL(c.req.url).pathname.slice(`/api/local-media/${purpose}/`.length).split('/').map(decodeURIComponent).join('/');
    const object = key ? await boundBucket(purpose)?.get?.(key) : null;
    if (!object) return fail(404, 'Not Found');
    return new Response(object.body, { headers: { 'Content-Type': object.httpMetadata?.contentType ?? 'application/octet-stream' } });
  });

  // Local development only: the buckets the media port copies from, so a local database can hold old-style addresses.
  const OLD_LOCAL: Record<string, string> = { players: 'R2_OLD_PLAYERS', fresher: 'R2_OLD_FRESHER', logos: 'R2_OLD_LOGOS', news: 'R2_OLD_NEWS' };
  app.get('/local-media-old/:name/*', async (c) => {
    if (process.env.SL_ENVIRONMENT !== 'local') return fail(404, 'Not Found');
    const name = c.req.param('name');
    const binding = OLD_LOCAL[name];
    if (!binding) return fail(404, 'Not Found');
    const key = new URL(c.req.url).pathname.slice(`/api/local-media-old/${name}/`.length).split('/').map(decodeURIComponent).join('/');
    const object = key ? await portBucket(binding)?.get(key) : null;
    if (!object) return fail(404, 'Not Found');
    return new Response(await object.arrayBuffer(), { headers: { 'Content-Type': object.httpMetadata?.contentType ?? 'application/octet-stream' } });
  });

  for (const [path, load] of routes) {
    let module: Promise<RouteModule> | null = null;
    app.on([...METHODS], path, async (c) => {
      module ??= load();
      const handler = (await module)[c.req.method as (typeof METHODS)[number]];
      if (!handler) return fail(405, 'Method Not Allowed');
      const params: Record<string, unknown> = { ...c.req.param() };
      if (path.endsWith('/*')) {
        const prefix = `/api${path.slice(0, -1)}`;
        params.path = new URL(c.req.url).pathname.slice(prefix.length).split('/').filter(Boolean).map(decodeURIComponent);
      }
      return handler(c.req.raw, { params: Promise.resolve(params) });
    });
  }

  app.notFound(() => fail(404, 'Not Found'));
  app.onError((error) => {
    console.error('[SERVER ERROR] - unhandled:', error);
    return fail(500, 'An unexpected internal server error occurred.');
  });
  return app;
}
