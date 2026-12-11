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

describe('Pages Function registration and team invite previews', () => {
  const env = { SUPABASE_URL: 'https://project.example.test', SUPABASE_PUBLISHABLE_KEY: 'publishable-placeholder' };
  const token = '7'.repeat(64);

  it('shares an active invite with team details and the crest without including the join token in its tags', async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({
      state: 'active', team: 'Harbour', division: 'League', season: '2026', logo_url: '/api/media/harbour.png',
    }) });
    const response = await call(env, `/join/${token}`);
    expect(rewritten).toMatchObject({ title: 'Join Harbour · League 2026', image: 'https://example.test/api/media/harbour.png' });
    expect(JSON.stringify(rewritten)).not.toContain(token);
    expect(response.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(fetchMock).toHaveBeenCalledWith('https://project.example.test/rest/v1/rpc/join_link_preview',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ p_token: token }) }));
  });

  it('uses a neutral preview for retired or malformed links', async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ state: 'unavailable' }) });
    await call(env, `/join/${token}`);
    expect(rewritten.title).toBe('Team invite | Super League');
    fetchMock.mockClear();
    await call(env, '/join/malformed');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(rewritten.title).toBe('Team invite | Super League');
  });

  it('includes the close date while registration is open', async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({
      phase: 'open', closes_at: '2026-12-20T06:30:00Z', division: 'League', season: '2026',
    }) });
    await call(env, '/league/2026/registration');
    expect(rewritten.title).toBe('Registration open · closes 20 Dec 2026');
    expect(rewritten.description).toBe('League · 2026');
    expect(fetchMock).toHaveBeenCalledWith('https://project.example.test/rest/v1/rpc/registration_share',
      expect.objectContaining({ body: JSON.stringify({ p_division: 'league', p_season: '2026' }) }));
  });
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

  it('shares fantasy with the home picture: fantasy needs sign-in, so no screenshot is taken of it', async () => {
    await call({}, '/harbor-league/2026/fantasy');
    expect(rewritten).toMatchObject({ title: 'Fantasy | Super League', image: 'https://example.test/api/media/screenshot/home.png' });
  });

  it('keeps the fixed pages and gives a division home the default tags', async () => {
    await call({}, '/wc');
    expect(rewritten.title).toBe('FIFA World Cup 2026 Fantasy | Super League');
    await call({}, '/harbor-league/2026');
    expect(rewritten.image).toBe('https://example.test/api/media/screenshot/home.png');
  });
});

describe('Pages Function share link previews', () => {
  const env = { SUPABASE_URL: 'https://project.example.test', SUPABASE_PUBLISHABLE_KEY: 'publishable-placeholder' };
  const found = {
    division: 'harbor', division_name: 'Harbor League', season: '2026', season_name: '2026',
    match: { id: 'm1', status: 'live', date: '2026-12-20T10:00:00Z', home: 'Ash', away: 'Birch' },
    destination: '/matches/m1', title: null, description: null, message: null, image_url: null,
  };

  it('previews the live or upcoming match the link opens, from the database answer', async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => found });
    const response = await call(env, '/go/harbor/2026');
    expect(fetchMock).toHaveBeenCalledWith('https://project.example.test/rest/v1/rpc/share_target',
      expect.objectContaining({ body: JSON.stringify({ p_division: 'harbor', p_season: '2026' }) }));
    expect(rewritten).toMatchObject({ title: 'Ash vs Birch', description: 'Harbor League · 2026 · Live now' });
    expect(response.headers.get('Cache-Control')).toContain('s-maxage=30');
  });

  it('uses the dictator\'s title, description and picture, with the picture on this site\'s address when it is relative', async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ ...found, title: 'Derby day', description: 'Ash v Birch', image_url: '/api/media/logos/share/a.png' }) });
    await call(env, '/go/harbor');
    expect(rewritten).toMatchObject({ title: 'Derby day', description: 'Ash v Birch', image: 'https://example.test/api/media/logos/share/a.png' });
  });

  it('keeps the default tags when the division is unknown or hidden, and for the old hard-coded match addresses', async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => null });
    await call(env, '/go/nowhere');
    expect(rewritten.title).toBe('Super League - IIIT Kottayam');
    fetchMock.mockClear();
    await call(env, '/qf1');
    expect(rewritten.title).toBe('Super League - IIIT Kottayam');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('holds no media host or match text in the Pages Function source', async () => {
    const { readFileSync } = await import('node:fs');
    const source = readFileSync(new URL('../../../functions/_middleware.js', import.meta.url), 'utf8');
    expect(source).not.toMatch(/r2\.dev|Quarter Final|Semifinal|MATCH_METADATA/);
  });
});
