// Group: config. The link-preview route table covers every route of the app's router (so no page ships without a
// preview), each public page maps to the scope share_meta resolves, and no share text or image path is written into
// the Pages Functions or index.html (rule R8: share_meta is the one source).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { matchShareRoute, SHARE_ROUTES } from '../../../functions/share/routes.js';
import { LEGACY_REDIRECTS } from '../../routes/legacyRedirects';
import { OLD_PAGES } from '../routes';

const root = resolve(__dirname, '../../..');
const SAMPLE = {
  division: 'harbor-league', season: '2026', id: '26d28f22-b54c-54ac-6fbb-05be34443814', matchId: '26d28f22-b54c-54ac-6fbb-05be34443814',
  entry: '26d28f22-b54c-54ac-6fbb-05be34443814', token: 'Ab3dE5fGh7Jk9Lm1', code: 'Ab3dE5f', team: 'north', player: 'p-1',
};
const fill = (path) => path.replace(/:(\w+)/g, (_, name) => SAMPLE[name] ?? 'x').replace(/\/\*$/, '/x');

describe('the route table', () => {
  const app = readFileSync(join(root, 'src/App.jsx'), 'utf8');
  const routerPaths = [...app.matchAll(/<Route path="([^"]+)"/g)].map((m) => m[1]).filter((p) => p !== '*');

  it('has an entry for every route of the app\'s router', () => {
    const all = [...routerPaths, ...LEGACY_REDIRECTS.map((r) => r.from), ...Object.keys(OLD_PAGES)];
    expect(routerPaths.length).toBeGreaterThan(30);
    const missing = all.filter((path) => !matchShareRoute(fill(path)));
    expect(missing).toEqual([]);
  });

  it('maps each public page to the scope share_meta resolves', () => {
    const cases = {
      '/': ['home', {}],
      '/wc': ['wc', {}],
      '/harbor-league': ['division', { division: 'harbor-league' }],
      '/harbor-league/2026': ['season', { division: 'harbor-league', season: '2026' }],
      '/harbor-league/2026/standings': ['section', { division: 'harbor-league', season: '2026', section: 'standings' }],
      '/harbor-league/2026/teams/north/p-1': ['section', { division: 'harbor-league', season: '2026', section: 'teams' }],
      '/harbor-league/2026/registration': ['registration', { division: 'harbor-league', season: '2026' }],
      [`/matches/${SAMPLE.id}`]: ['match', { id: SAMPLE.id }],
      [`/article/${SAMPLE.id}`]: ['article', { id: SAMPLE.id }],
      '/go/harbor-league/2026': ['go', { division: 'harbor-league', season: '2026' }],
      '/s/Ab3dE5f': ['short', { code: 'Ab3dE5f' }],
      '/j/Ab3dE5fGh7Jk9Lm1': ['join', { token: 'Ab3dE5fGh7Jk9Lm1' }],
      [`/join/${'a'.repeat(64)}`]: ['join', { token: 'a'.repeat(64) }],
      '/dictator/share': ['site', {}],
      '/matches': ['site', {}],
    };
    for (const [path, [scope, params]] of Object.entries(cases)) {
      expect(matchShareRoute(path), path).toMatchObject({ scope, params });
    }
    expect(matchShareRoute('/j/Ab3dE5fGh7Jk9Lm1').private).toBe(true);
    expect(matchShareRoute('/harbor-league/2026/bracket')).toMatchObject({
      scope: 'section', params: { division: 'harbor-league', season: '2026', section: 'bracket' },
    });
    expect(matchShareRoute('/s/ABCDEFGHIJ')).toBeNull();
  });

  it('names a scope for every entry', () => {
    for (const route of SHARE_ROUTES) expect(route.scope, route.path).toMatch(/^[a-z]+$/);
  });
});

// R8: share text and image addresses come only from share_meta.
describe('no hard-coded share text or image path', () => {
  const files = (dir) => readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
  const literals = (source) => {
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
    return [...code.matchAll(/(['"`])((?:\\.|(?!\1)[^\\])*)\1/g)].map((m) => m[2]);
  };
  const IMAGE = /\.(png|jpe?g|webp|svg|gif)\b|\/api\/media\/|screenshot/i;
  const PROSE = /[A-Za-z]+ [A-Za-z]+ [A-Za-z]+/;

  it('leaves the Pages Functions without share text or image paths', () => {
    // functions/api/ is the API proxy: it carries no preview.
    for (const file of files(join(root, 'functions')).filter((path) => !path.includes('/functions/api/'))) {
      for (const text of literals(readFileSync(file, 'utf8'))) {
        expect(IMAGE.test(text), `${file}: ${text}`).toBe(false);
        expect(PROSE.test(text), `${file}: ${text}`).toBe(false);
      }
    }
  });

  it('leaves index.html only the neutral defaults', () => {
    const html = readFileSync(join(root, 'index.html'), 'utf8');
    const shareMeta = [...html.matchAll(/<meta (?:property|name)="((?:og|twitter):[^"]+|description)" content="([^"]*)"/g)].map((m) => [m[1], m[2]]);
    expect(Object.fromEntries(shareMeta)).toEqual({ 'og:type': 'website', 'og:site_name': 'Super League', 'og:title': 'Super League', 'twitter:card': 'summary_large_image' });
    expect(html).toMatch(/<title>Super League<\/title>/);
    expect(IMAGE.test(html.replace(/<link rel="icon"[^>]*>/, ''))).toBe(false);
  });
});
