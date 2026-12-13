// Link previews and short links, from the one resolver (share_meta) the Pages Function also uses.
import { fetchApi } from '../hooks/useApi';
import { matchShareRoute } from '../../functions/share/routes.js';

const query = (scope, params) => `/share/meta?${new URLSearchParams({ scope, params: JSON.stringify(params ?? {}) })}`;

// A page's preview: title, description, image and address.
export async function shareMeta(scope, params) {
  return (await fetchApi(query(scope, params))).data;
}

// Answers asked again while moving around the site (the tab title, a short link) are shared and kept for a minute.
// An invite's address holds a secret, so it is never kept. The share editor uses `shareMeta`, which is always fresh.
const KEEP_MS = 60_000;
const kept = new Map();

export const clearShareMetaCache = () => kept.clear();

export function keptShareMeta(scope, params) {
  if (scope === 'join') return shareMeta(scope, params);
  const key = query(scope, params);
  const hit = kept.get(key);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.promise;
  const entry = { at: Date.now() };
  entry.promise = shareMeta(scope, params).catch((error) => {
    if (kept.get(key) === entry) kept.delete(key);
    throw error;
  });
  kept.set(key, entry);
  return entry.promise;
}

// The short /s/<code> address of a public page (the same code each time for the same page and version).
export async function shortLink(scope, params, version = '') {
  const { data } = await fetchApi('/share/link', { method: 'POST', body: JSON.stringify({ scope, params: params ?? {}, version }) });
  return new URL(data.url, window.location.origin).href;
}

// The short address of a public page. Private, app and already-short addresses keep their existing form.
export async function shortLinkFor(path) {
  const route = matchShareRoute(path);
  const full = new URL(path, window.location.origin).href;
  if (!route || ['site', 'join', 'short'].includes(route.scope)) return full;
  return shortLink(route.scope, route.params);
}

// The clipboard write starts on the click even if the API is still preparing the short URL.
export async function copyLink(url) {
  const text = Promise.resolve(url);
  if (typeof url !== 'string' && navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
    const payload = text.then((value) => new Blob([value], { type: 'text/plain' }));
    // Clipboard permission can fail before the short-link request finishes.
    payload.catch(() => {});
    await navigator.clipboard.write([new ClipboardItem({ 'text/plain': payload })]);
  } else {
    const value = await text;
    await navigator.clipboard.writeText(value);
  }
}

// The browser tab title of the page at `path`, from the same answer as its link preview. Invites are skipped (their
// address holds a secret), and so are the app's own pages, which keep the site name.
export async function tabTitle(path) {
  const route = matchShareRoute(path);
  if (!route || route.scope === 'join') return null;
  try { return (await keptShareMeta(route.scope, route.params))?.title ?? null; } catch { return null; }
}
