// The route table of link previews: every address the app serves, with the scope share_meta resolves it by. The Pages
// Function (functions/_middleware.js) and the app's tab title both use it, and a test runs every route of the app's
// router through it, so a new page cannot ship without a preview. No text lives here: share_meta writes it all.
//
// `private` marks an address that holds a secret (an invite token): never cached, sent with no referrer.

const SLUG = '[a-z0-9]+(?:-[a-z0-9]+)*';
const UUID = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
const PART = '[^/]+';
export const SECTIONS = ['fixtures', 'standings', 'bracket', 'teams', 'stats', 'news', 'rules', 'fantasy'];

// Pages of the app itself (sign-in, legal, workspaces) and old flat addresses the app redirects: the site's preview.
const SITE = [
  '/login', '/reset-password', '/design', '/privacy', '/terms', '/hq-login', '/editor', '/profile',
  '/captain', '/captain/*', '/dictator', '/dictator/*', '/workspaces/scorer', '/workspaces/scorer/:matchId',
  '/workspaces/referee', '/workspaces/referee/:matchId', '/admin', '/team-builder', '/team-builder/squad/:entry',
  '/team-builder/lineup/:matchId/:entry', '/matches', '/standings', '/standings/:division', '/teams', '/leaderboard',
  '/vault', '/rules', '/fantasy', '/clubs', '/statistics', '/legends',
];

export const SHARE_ROUTES = [
  { path: '/', scope: 'home' },
  { path: '/wc', scope: 'wc' },
  { path: '/s/:code', scope: 'short', params: { code: '[0-9A-Za-z]{7}' } },
  { path: '/j/:token', scope: 'join', private: true, params: { token: '[0-9A-Za-z]{16}' } },
  { path: '/join/:token', scope: 'join', private: true, params: { token: '[0-9a-f]{64}|[0-9A-Za-z]{16}' } },
  { path: '/invite/scorer/:token', scope: 'site', private: true, params: { token: PART } },
  ...SITE.map((path) => ({ path, scope: 'site' })),
  { path: '/go/:division', scope: 'go' },
  { path: '/go/:division/:season', scope: 'go' },
  { path: '/matches/:id', scope: 'match', params: { id: UUID } },
  { path: '/article/:id', scope: 'article', params: { id: UUID } },
  { path: '/:division/:season/registration', scope: 'registration' },
  { path: '/:division/:season/teams/:team', scope: 'section', fixed: { section: 'teams' }, params: { team: PART } },
  { path: '/:division/:season/teams/:team/:player', scope: 'section', fixed: { section: 'teams' }, params: { team: PART, player: PART } },
  { path: '/:division/:season/:section', scope: 'section', params: { section: SECTIONS.join('|') } },
  { path: '/:division/:season', scope: 'season' },
  { path: '/:division', scope: 'division' },
];

// Only these parameters reach share_meta (a team or player part of the address only narrows the page).
const SENT = ['division', 'season', 'section', 'id', 'code', 'token'];

const compiled = SHARE_ROUTES.map((route) => {
  const names = [];
  const source = route.path === '/' ? '' : route.path.split('/').slice(1).map((part) => {
    if (part === '*') return '(?:/.*)?';
    if (!part.startsWith(':')) return `/${part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`;
    const name = part.slice(1);
    names.push(name);
    return `/(${route.params?.[name] ?? SLUG})`;
  }).join('');
  return { route, names, pattern: new RegExp(`^${source}/?$`) };
});

// The route of an address: { scope, params, private } or null when the app has no such page.
export function matchShareRoute(pathname) {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  for (const { route, names, pattern } of compiled) {
    const found = pattern.exec(path || '/');
    if (!found) continue;
    const params = { ...route.fixed };
    names.forEach((name, i) => { if (SENT.includes(name)) params[name] = found[i + 1]; });
    return { scope: route.scope, params, private: Boolean(route.private), path: route.path };
  }
  return null;
}
