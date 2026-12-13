// Link previews and short links. GET /share/meta answers a page's preview from share_meta (the same answer the Pages
// Function puts in the page's tags, so the browser tab title agrees with the preview); POST /share/link gives a public
// page its short /s/<code> address. Anyone may ask for a short link (the page is public already), so the API's
// sign-in rule for writes does not apply to it; it has its own per-device limit instead (see app.ts).
import { handleError } from './lib/errorHandler';
import { publicClient, requestClient } from './lib/supabase/clients';

const READ_SCOPES = new Set(['site', 'home', 'division', 'season', 'section', 'registration', 'match', 'article', 'go', 'short', 'wc', 'join']);
const LINK_SCOPES = new Set(['home', 'division', 'season', 'section', 'registration', 'match', 'article', 'go', 'wc']);
const PARAM = /^[0-9A-Za-z_-]{1,64}$/;
const VERSION = /^[0-9A-Za-z._-]{0,40}$/;

// The route table's parameters: a small object of short slug-like strings, nothing else.
function params(value: unknown): Record<string, string> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length > 4) return null;
  for (const [key, v] of entries) if (!/^[a-z]{1,10}$/.test(key) || typeof v !== 'string' || !PARAM.test(v)) return null;
  return Object.fromEntries(entries) as Record<string, string>;
}

async function meta(request: Request) {
  try {
    const url = new URL(request.url);
    const scope = url.searchParams.get('scope') ?? '';
    let parsed: unknown = {};
    try { parsed = JSON.parse(url.searchParams.get('params') || '{}'); } catch { throw { status: 400 }; }
    const values = params(parsed);
    if (!READ_SCOPES.has(scope) || !values) throw { status: 400 };
    const { data, error } = await publicClient().rpc('share_meta', { p_scope: scope, p_params: values });
    if (error) throw error;
    if (!data) throw { status: 404, message: 'There is no preview for that page.' };
    // An invite's token is a secret: never cached on the way.
    const cache = scope === 'join' ? 'private, no-store' : 'public, max-age=0, s-maxage=60';
    return Response.json({ success: true, data }, { headers: { 'Cache-Control': cache } });
  } catch (error) {
    return handleError(error, 'share_meta');
  }
}

async function link(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as { scope?: unknown; params?: unknown; version?: unknown } | null;
    const values = params(body?.params);
    const version = body?.version ?? '';
    if (!body || typeof body.scope !== 'string' || !LINK_SCOPES.has(body.scope) || !values || typeof version !== 'string' || !VERSION.test(version)) {
      throw { status: 400, message: 'That page cannot have a short link.' };
    }
    // A signed-in caller is recorded as the link's creator; a visitor's link has none.
    const client = request.headers.get('authorization') ? requestClient(request) : publicClient();
    const { data, error } = await client.rpc('create_short_link', { p_scope: body.scope, p_params: values, p_version: version });
    if (error) throw error;
    const { code, path } = data as { code: string; path: string };
    return Response.json({ success: true, data: { code, path, url: `/s/${code}` } });
  } catch (error) {
    return handleError(error, 'share_link');
  }
}

export const shareMeta = { GET: meta };
export const shareLink = { POST: link };
