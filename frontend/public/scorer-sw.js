// The scorer workspace's offline shell. A scorer who loses the connection mid-match can reload the page and keep
// recording: the page and its code come from this cache, the match and the queued changes from the phone's storage.
//
// It is registered with the scope /workspaces/scorer/, so it controls scorer pages only and never the rest of the
// site; it keeps those pages and the files they ask for. It is network first, so online nothing changes and the cache
// is only refreshed; the cached copy answers only when the network fails. The API is never cached: match data lives in the page's own store.
const CACHE = 'sl-scorer-shell-v1';
const SHELL = '/__scorer-shell';
// Scorer pages and the referee's (SL-125, registered with its own scope), both the same single-page app.
const SCORER = /^\/workspaces\/(scorer|referee)(\/|$)/;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith('sl-scorer-shell-') && name !== CACHE) await caches.delete(name);
    await self.clients.claim();
  })());
});

const sameOrigin = (url) => url.origin === self.location.origin;
const cacheable = (url) => sameOrigin(url) && !url.pathname.startsWith('/api/') && url.pathname !== '/scorer-sw.js';

async function networkFirst(request, key) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok && response.type === 'basic') await cache.put(key ?? request, response.clone());
    return response;
  } catch (error) {
    // Only same-origin files this worker stored itself are here, so a Vary header (the dev server sends Vary: Origin)
    // must not hide them.
    const kept = await cache.match(key ?? request, { ignoreVary: true });
    if (kept) return kept;
    throw error;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (!cacheable(url)) return;
  if (request.mode === 'navigate') {
    // Every scorer page is the same single-page app, kept once.
    if (SCORER.test(url.pathname)) event.respondWith(networkFirst(request, SHELL));
    return;
  }
  event.respondWith(networkFirst(request));
});

// The files the page loaded before this worker took control, sent by the page, are fetched once into the cache.
self.addEventListener('message', (event) => {
  const { type, urls } = event.data ?? {};
  if (type !== 'warm' || !Array.isArray(urls)) return;
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    for (const raw of urls) {
      try {
        const url = new URL(raw, self.location.origin);
        if (!cacheable(url)) continue;
        const key = SCORER.test(url.pathname) ? SHELL : url.href;
        const response = await fetch(url.href, { credentials: 'same-origin' });
        if (response.ok) await cache.put(key, response);
      } catch { /* offline or gone: the next visit fills it */ }
    }
  })());
});
