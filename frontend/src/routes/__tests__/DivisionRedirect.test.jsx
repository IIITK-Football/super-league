// @vitest-environment jsdom
// Group: frontend-components. Every address names a division and a season: /<division> leads to its current season, and the
// addresses from before the season was in the path lead to the same page at its canonical address.
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LeagueProvider } from '../../context/LeagueContext';
import { OLD_PAGES } from '../../lib/routes';
import { DivisionRedirect, OldSectionRedirect } from '../DivisionRedirect';

// Two divisions exist: `first-division` (current season 2026, older 2025) and `empty-division` (no season). `link-division`
// is reachable only by its registration link: no public read finds it, registration_scope names its season.
vi.mock('../../lib/supabase', () => {
  const make = (table) => {
    const state = { slug: null };
    const query = {
      select: () => query,
      eq: (column, value) => { if (column === 'slug') state.slug = value; return query; },
      is: () => query, order: () => query, limit: () => query,
      maybeSingle: () => Promise.resolve({
        data: ['missing', 'link-division'].includes(state.slug) ? null : { id: state.slug ?? 'first-division', slug: state.slug ?? 'first-division', name: state.slug ?? 'first-division' },
      }),
      then: (done) => done({
        data: table === 'seasons' ? [
          { id: 'a', slug: '2025', name: '2025', is_current: false, sort_order: 0, starts_on: '2025-01-01', season_sections: [] },
          { id: 'b', slug: '2026', name: '2026', is_current: true, sort_order: 0, starts_on: '2026-01-01', season_sections: [] },
        ].filter(() => state.slug !== 'empty-division' && true) : [],
      }),
    };
    return query;
  };
  const rpc = (name, args) => Promise.resolve({ data: name === 'registration_scope' && args.p_division === 'link-division' ? {
    division: { id: 'l', slug: 'link-division', name: 'Link Division' },
    season: { id: 's', slug: '2031', name: '2031', is_current: false, sort_order: 0, season_sections: [{ section_key: 'registration', enabled: true }] },
  } : null });
  return { supabase: { from: make, rpc } };
});
afterEach(() => { cleanup(); window.sessionStorage.clear(); });

const Where = () => { const l = useLocation(); return <p data-testid="where">{l.pathname + l.search}</p>; };
const open = (path) => render(<MemoryRouter initialEntries={[path]}><LeagueProvider>
  <Routes>
    <Route path="/" element={<p data-testid="where">/</p>} />
    <Route path="/:division" element={<DivisionRedirect />} />
    {Object.entries(OLD_PAGES).map(([from, section]) => <Route key={from} path={from} element={<OldSectionRedirect section={section} />} />)}
    <Route path="/standings/:division" element={<OldSectionRedirect section="standings" />} />
    <Route path="/:division/:season" element={<Where />} />
    <Route path="/:division/:season/:page" element={<Where />} />
    <Route path="/:division/:season/:page/:team" element={<Where />} />
    <Route path="/:division/:season/:page/:team/:player" element={<Where />} />
  </Routes>
</LeagueProvider></MemoryRouter>);
const where = async () => (await screen.findByTestId('where')).textContent;

describe('/<division>', () => {
  it("leads to the division's current season", async () => {
    open('/first-division');
    expect(await where()).toBe('/first-division/2026');
  });

  it('says so for a division that does not exist', async () => {
    open('/missing');
    expect(await screen.findByText('That division was not found.')).toBeTruthy();
  });

  it('opens the site home for a division reachable only by its registration link, and never remembers it', async () => {
    open('/link-division');
    expect(await where()).toBe('/');
    expect(window.sessionStorage.getItem('league:division')).toBeNull();
  });
});

describe('the addresses from before the season was in the path', () => {
  it('lead /standings to the standings of the first division until another is chosen', async () => {
    open('/standings');
    expect(await where()).toBe('/first-division/2026/standings');
  });

  it("keep the visitor's stored division", async () => {
    window.sessionStorage.setItem('league:division', 'stored-division');
    open('/standings');
    expect(await where()).toBe('/stored-division/2026/standings');
  });

  it('carry the division and season of a query string into the path', async () => {
    open('/matches?division=other&season=2025');
    expect(await where()).toBe('/other/2025/fixtures');
  });

  it('lead every old page to its section', async () => {
    for (const [from, section] of Object.entries(OLD_PAGES)) {
      open(`${from}?division=other&season=2026`);
      const page = { fixtures: 'fixtures', standings: 'standings', teams: 'teams', stats: 'stats', news: 'news', rules: 'rules', fantasy: 'fantasy' }[section];
      expect(await where()).toBe(`/other/2026/${page}`);
      cleanup();
    }
  });

  it('lead /standings/<division> to that division', async () => {
    open('/standings/other');
    expect(await where()).toBe('/other/2026/standings');
  });

  it('turn ?team= and &player= into the club and player in the path', async () => {
    open('/teams?division=other&season=2026&team=t1&player=p1');
    expect(await where()).toBe('/other/2026/teams/t1/p1');
  });
});
