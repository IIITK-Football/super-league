// Group: config. The Cloudflare Pages Function reads one newsletter row for share previews. It must use only
// the publishable key, send it as `apikey` (new keys are not JWTs, so never as a Bearer token), and skip the
// request when it is not configured.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onRequest } from '../../../functions/_middleware.js';

let fetchMock;
let rewritten;
const ID = '11111111-2222-3333-4444-555555555555';
beforeEach(() => {
  fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => [{ title: 'Match report', summary: 'A summary', image_url: null }] });
  vi.stubGlobal('fetch', fetchMock);
  // Cloudflare's HTMLRewriter is not available in Node: a pass-through stand-in is enough here.
  vi.stubGlobal('HTMLRewriter', class { on(_, handler) { rewritten = handler.tags; return this; } transform(r) { return r; } });
});
afterEach(() => vi.unstubAllGlobals());

const call = (env, path = `/article/${ID}`) =>
  onRequest({
    request: new Request(`https://example.test${path}`),
    next: async () => new Response('<html><head></head></html>', { headers: { 'content-type': 'text/html' } }),
    env,
  });

describe('Pages Function newsletter lookup', () => {
  it('queries the project with only the publishable key as apikey', async () => {
    await call({ SUPABASE_URL: 'https://project.example.test', SUPABASE_PUBLISHABLE_KEY: 'publishable-placeholder' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain(`https://project.example.test/rest/v1/newsletter?id=eq.${ID}`);
    expect(init.headers).toEqual({ apikey: 'publishable-placeholder' });
  });

  it('never sends a key as an Authorization Bearer token', async () => {
    await call({ SUPABASE_URL: 'https://project.example.test', SUPABASE_PUBLISHABLE_KEY: 'publishable-placeholder' });
    const headers = fetchMock.mock.calls[0][1].headers;
    expect(Object.keys(headers).map((h) => h.toLowerCase())).not.toContain('authorization');
  });

  it('does not read the old anon key variable and skips the lookup instead of sending a bad request', async () => {
    const res = await call({ SUPABASE_URL: 'https://project.example.test', SUPABASE_ANON_KEY: 'old-anon' });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(res.status).toBe(200); // default share tags are still served
  });

  it('skips the lookup when the project URL is missing', async () => {
    await call({ SUPABASE_PUBLISHABLE_KEY: 'publishable-placeholder' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('looks up nothing for an article address that is not an id, so nothing odd reaches the filter', async () => {
    await call({ SUPABASE_URL: 'https://project.example.test', SUPABASE_PUBLISHABLE_KEY: 'publishable-placeholder' }, '/article/abc&select=*');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('Pages Function division pages', () => {
  it('shares a division section with its own title and picture', async () => {
    await call({}, '/harbor-league/2026/standings');
    expect(rewritten).toMatchObject({ title: 'Standings | Super League', image: 'https://example.test/api/media/screenshot/standings.png' });
    await call({}, '/harbor-league/2026/fixtures');
    expect(rewritten.image).toBe('https://example.test/api/media/screenshot/matches.png');
  });

  it('keeps the fixed pages and gives a division home the default tags', async () => {
    await call({}, '/wc');
    expect(rewritten.title).toBe('FIFA World Cup 2026 Fantasy | Super League');
    await call({}, '/harbor-league/2026');
    expect(rewritten.image).toBe('https://example.test/api/media/screenshot/home.png');
  });
});
