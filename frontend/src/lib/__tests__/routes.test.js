import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { OLD_PAGES, SECTION_PAGES, clubPath, inSeason, sectionOf, sectionPath, seasonPath } from '../routes';

describe('season addresses', () => {
  it('always carry the division and the season', () => {
    expect(seasonPath('harbor-league', '2026')).toBe('/harbor-league/2026');
    expect(sectionPath('harbor-league', '2026', 'fixtures')).toBe('/harbor-league/2026/fixtures');
    expect(sectionPath('ridge-cup', 'spring-27', 'registration')).toBe('/ridge-cup/spring-27/registration');
  });

  it('falls back to the season home for a section without a page', () => {
    expect(sectionPath('harbor-league', '2026', 'unknown')).toBe('/harbor-league/2026');
  });

  it('builds a club and a player in its squad as path segments', () => {
    expect(clubPath('harbor-league', '2026', 'abc')).toBe('/harbor-league/2026/teams/abc');
    expect(clubPath('harbor-league', '2026', 'abc', 'p1')).toBe('/harbor-league/2026/teams/abc/p1');
  });

  it('encodes what it is given', () => {
    expect(clubPath('harbor-league', '2026', 'a/b')).toBe('/harbor-league/2026/teams/a%2Fb');
  });

  it('keeps the page and drops the club when the season changes', () => {
    expect(inSeason('/harbor-league/2026/teams/abc', 'harbor-league', '2025')).toBe('/harbor-league/2025/teams');
    expect(inSeason('/harbor-league/2026/stats', 'harbor-league', '2025')).toBe('/harbor-league/2025/stats');
    expect(inSeason('/harbor-league/2026', 'harbor-league', '2025')).toBe('/harbor-league/2025');
    expect(inSeason('/matches/1', 'harbor-league', '2025')).toBe('/harbor-league/2025');
  });

  it('names the section an address shows', () => {
    expect(sectionOf('/harbor-league/2026/news')).toBe('news');
    expect(sectionOf('/harbor-league/2026')).toBeNull();
  });

  it('maps every old flat address to a section that has a page', () => {
    for (const section of Object.values(OLD_PAGES)) expect(SECTION_PAGES[section]).toBeTruthy();
  });
});

// No link in the app may carry the division or the season as a query string.
describe('no query-string addresses', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const files = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (name === '__tests__' || name === 'design') continue;
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(jsx?|mjs)$/.test(name)) files.push(path);
    }
  };
  walk(root);

  // The API is scoped with ?division= and ?season=; pages are not.
  const apiScope = /(scopeQuery|useApi|\/admin\/|\/api\/|supabase|new URLSearchParams\(\{ division)/;
  it('writes no page link with ?division= or ?season=', () => {
    const offenders = [];
    for (const file of files) {
      readFileSync(file, 'utf8').split('\n').forEach((line, index) => {
        if (/[`'"]\/[^`'"]*\?(division|season)=/.test(line) && !apiScope.test(line)) offenders.push(`${relative(root, file)}:${index + 1}`);
      });
    }
    expect(offenders).toEqual([]);
  });
});
