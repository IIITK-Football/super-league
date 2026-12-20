// Group: config. The Pages Function's link previews: one share_meta call per page with only the publishable key (as
// `apikey`, never a Bearer token), the full tag set in place of the defaults, current access checks and no-referrer invites, and the neutral defaults when the call fails or is not set up.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onRequest } from '../../../functions/_middleware.js';
import { renderShareTags, shareTags } from '../../../functions/share/tags.js';

const ENV = { SUPABASE_URL: 'https://project.example.test', SUPABASE_PUBLISHABLE_KEY: 'publishable-placeholder' };
const META = {
  title: 'North vs South', description: 'Link Cup One · Live now', site_name: 'Super League', url: '/s/Ab3dE5f', path: '/matches/x',
  image: { url: '/api/media/share/a-1200x630.jpg', width: 1200, height: 630, type: 'image/jpeg', alt: 'North vs South' },
};

let fetchMock;
let rewrite; // what the HTMLRewriter stand-in was asked to do
let store;
beforeEach(() => {
  fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => META });
  vi.stubGlobal('fetch', fetchMock);
  // Cloudflare's HTMLRewriter is not in Node: the stand-in records the handlers and runs them on fake elements.
  vi.stubGlobal('HTMLRewriter', class {
    constructor() { this.handlers = []; }
    on(selector, handler) { this.handlers.push([selector, handler]); return this; }
    transform(response) {
      rewrite = { removed: [], title: null, appended: '' };
      for (const [selector, handler] of this.handlers) {
        handler.element({
          remove: () => rewrite.removed.push(selector),
          setInnerContent: (text) => { rewrite.title = text; },
          append: (html) => { rewrite.appended += html; },
        });
      }
      return response;
    }
  });
  store = new Map();
  vi.stubGlobal('caches', { default: {
    match: async (request) => (store.has(request.url) ? new Response(store.get(request.url)) : undefined),
    put: async (request, response) => { store.set(request.url, await response.text()); },
  } });
  rewrite = null;
});
afterEach(() => vi.unstubAllGlobals());

const call = async (path, env = ENV, type = 'text/html', headers) => {
  const pending = [];
  const response = await onRequest({
    request: new Request(`https://example.test${path}`, { headers }),
    next: async () => new Response('<html><head></head></html>', { headers: { 'content-type': type } }),
    env,
    waitUntil: (promise) => pending.push(promise),
  });
  await Promise.all(pending);
  return response;
};

describe('Google site verification', () => {
  it('answers the exact file with its body, without the static site or the database', async () => {
    const next = vi.fn();
    const response = await onRequest({ request: new Request('https://example.test/googleaa7cd2ee0785d335.html'), next, env: ENV });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/html');
    expect(await response.text()).toBe('google-site-verification: googleaa7cd2ee0785d335.html');
    expect(next).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('leaves every other html address to the site', async () => {
    const response = await call('/index.html');
    expect(await response.text()).toBe('<html><head></head></html>');
  });
});

describe('missing page status', () => {
  it.each(['GET', 'HEAD'])('serves the app shell with 404 for an unmatched %s', async (method) => {
    const response = await onRequest({
      request: new Request('https://example.test/harbor-league/2026/unknown-section', { method }),
      env: ENV,
      next: async () => new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } }),
    });
    expect(response.status).toBe(404);
    expect(response.headers.get('Content-Type')).toBe('text/html');
    expect(await response.text()).toBe(method === 'GET' ? '<html></html>' : '');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(['/harbor-league/2026/fixtures', '/harbor-league/2026/Fixtures', '/team-builder/squad/entry', '/workspaces/scorer'])
    ('keeps the app shell status for %s', async (path) => {
      expect((await call(path)).status).toBe(200);
    });
});

describe('one call per page', () => {
  it('gets the crawler tags through the API binding without any database settings on Pages', async () => {
    const api = vi.fn().mockResolvedValue(Response.json({ success: true, data: META }));
    await call('/s/Ab3dE5f', { API: { fetch: api } }, 'text/html', {
      Authorization: 'Bearer session',
      Cookie: 'CF_Authorization=access-session',
      'CF-Connecting-IP': '192.0.2.1',
      'User-Agent': 'WhatsApp',
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(api).toHaveBeenCalledTimes(1);
    const request = api.mock.calls[0][0];
    const url = new URL(request.url);
    expect(url.pathname).toBe('/api/share/meta');
    expect(Object.fromEntries(url.searchParams)).toEqual({ scope: 'short', params: '{"code":"Ab3dE5f"}' });
    expect(Object.fromEntries(request.headers)).toEqual({ 'cf-connecting-ip': '192.0.2.1', 'user-agent': 'WhatsApp' });
    expect(rewrite.appended).toContain('<meta property="og:url" content="https://example.test/s/Ab3dE5f" />');
  });

  it('asks share_meta for the route\'s scope with only the publishable key', async () => {
    await call('/harbor-league/2026/fixtures');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://project.example.test/rest/v1/rpc/share_meta');
    expect(JSON.parse(init.body)).toEqual({ p_scope: 'section', p_params: { division: 'harbor-league', season: '2026', section: 'fixtures' } });
    expect(Object.keys(init.headers).map((h) => h.toLowerCase())).not.toContain('authorization');
    expect(init.headers.apikey).toBe('publishable-placeholder');
  });

  it('replaces the default tags with the full set and sets the title', async () => {
    await call('/s/Ab3dE5f');
    expect(rewrite.removed).toEqual(['meta[property^="og:"]', 'meta[name^="twitter:"]', 'meta[name="description"]']);
    expect(rewrite.title).toBe('North vs South');
    for (const tag of ['og:title', 'og:description', 'og:url', 'og:site_name', 'og:image', 'og:image:width', 'og:image:height', 'og:image:type',
      'og:image:alt', 'twitter:card', 'twitter:title', 'twitter:description', 'twitter:image', 'twitter:image:alt']) {
      expect(rewrite.appended).toContain(`"${tag}"`);
    }
    expect(rewrite.appended).toContain('<meta property="og:url" content="https://example.test/s/Ab3dE5f" />');
    expect(rewrite.appended).toContain('<meta property="og:image" content="https://example.test/api/media/share/a-1200x630.jpg" />');
  });

  it('leaves files and API answers alone', async () => {
    await call('/assets/app.js', ENV, 'text/javascript');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(rewrite).toBeNull();
  });
});

describe('fresh share metadata', () => {
  it('checks current access for each load of an address', async () => {
    await call('/harbor-league/2026/teams');
    expect(rewrite.title).toBe('North vs South');
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ title: 'Sign in', description: 'Sign in to view this page.' }) });
    const gated = await call('/harbor-league/2026/teams/');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(rewrite.title).toBe('Sign in');
    expect(gated.headers.get('Cache-Control')).toBe('private, no-store');
    expect(store.size).toBe(0);
  });

  it('never caches an invite and sends it with no referrer', async () => {
    const token = 'Ab3dE5fGh7Jk9Lm1';
    const response = await call(`/j/${token}`);
    await call(`/j/${token}`);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(store.size).toBe(0);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ p_scope: 'join', p_params: { token } });
    expect(response.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  });

  it('treats an old 64-hex invite the same way', async () => {
    const response = await call(`/join/${'7'.repeat(64)}`);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).p_scope).toBe('join');
  });
});

describe('the fallback', () => {
  it('keeps the neutral defaults when the call fails', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({}) });
    await call('/');
    expect(rewrite).toBeNull();
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    await call('/wc');
    expect(rewrite).toBeNull();
    expect(store.size).toBe(0);
  });

  it('keeps defaults for a hidden page and looks it up again on the next request', async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => null });
    await call('/hidden-cup/one');
    expect(rewrite).toBeNull();
    await call('/hidden-cup/one');
    expect(rewrite.title).toBe('North vs South');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('makes no call without the project address and the publishable key (the old anon key is not read)', async () => {
    await call('/', { SUPABASE_URL: 'https://project.example.test', SUPABASE_ANON_KEY: 'old-anon' });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(rewrite).toBeNull();
  });
});

describe('the tag set', () => {
  it('leaves out an unknown image size and escapes the text', () => {
    const tags = shareTags({ ...META, title: 'A "quoted" <b>', image: { url: 'https://cdn.example.test/logo.png', alt: 'Crest', type: 'image/png' } }, 'https://example.test');
    expect(tags.map(([, key]) => key)).not.toContain('og:image:width');
    expect(renderShareTags({ ...META, title: 'A "quoted" <b>' }, 'https://example.test')).toContain('content="A &quot;quoted&quot; &lt;b&gt;"');
  });
});

describe('public staging share preview', () => {
  const staging = (path, next = vi.fn()) => onRequest({
    request: new Request(`https://develop.super-league.pages.dev${path}`), next, env: ENV,
  });

  it('serves tags with a protected destination and the replacement fallback', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ ...META, image: { url: '/share/cover.jpg' }, fallback_image: { url: '/share/floodlight-1200x630.jpg' } }) });
    const next = vi.fn();
    const response = await staging('/s/Ab3dE5f', next);
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain('/share/floodlight-1200x630.jpg');
    expect(html).toContain('href="https://develop.super-league.pages.dev/matches/x"');
    expect(html).toContain('og:title');
    expect(next).not.toHaveBeenCalled();
  });

  it('opens the protected invite without caching the token or falling through on invalid paths', async () => {
    const response = await staging('/j/abCDef1234Abc567');
    expect(response.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await response.text()).toContain('/join/abCDef1234Abc567');
    expect(store.size).toBe(0);
    expect((await staging('/j/too-short')).status).toBe(404);
    expect((await staging('/s/Ab3dE5f/extra')).status).toBe(404);
  });
});
