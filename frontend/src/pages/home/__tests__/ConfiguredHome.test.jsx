// @vitest-environment jsdom
/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LeagueProvider, useLeague } from '../../../context/LeagueContext';
import { ConfiguredHome } from '../ConfiguredHome';

vi.mock('../../../lib/supabase', () => {
  // Any division asked for by slug exists; asked for with no slug, the first one is `first`.
  const make = () => {
    const state = { slug: null };
    const query = {
      select: () => query,
      eq: (column, value) => { if (column === 'slug') state.slug = value; return query; },
      is: () => query, order: () => query, limit: () => query,
      maybeSingle: () => Promise.resolve({ data: state.slug ? { id: state.slug, slug: state.slug, name: state.slug } : { slug: 'first' } }),
      then: (done) => done({ data: [] }),
    };
    return query;
  };
  return { supabase: { from: make } };
});
// The page itself is tested with the design review page; here only what it is given and which division it holds.
vi.mock('../DivisionHome', () => ({
  DivisionHome: ({ footage, stories, currentDivision }) => {
    const { division, setDivision } = useLeague();
    return <button type="button" onClick={() => setDivision('three')}>{[division, footage.src, footage.timestamps.join('/'), stories?.length ?? 'none', currentDivision ?? 'none'].join(' ')}</button>;
  },
}));
const Site = () => <p>site: {useLeague().division}</p>;
const open = (path = '/') => render(<MemoryRouter initialEntries={[path]}><LeagueProvider><Site />
  <Routes><Route path="/" element={<ConfiguredHome />} /><Route path="/:division/:season" element={<ConfiguredHome />} /></Routes>
</LeagueProvider></MemoryRouter>);
const answer = (data) => vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: data !== null, json: () => Promise.resolve({ data }) })));
afterEach(() => { cleanup(); window.sessionStorage.clear(); vi.unstubAllGlobals(); });

describe('configured home', () => {
  it('opens on the current division with the published video and chosen news, leaving the site selection alone', async () => {
    window.sessionStorage.setItem('league:division', 'site-one');
    answer({ currentDivision: 'two', video: { src: '/api/media/home-v1/master.m3u8', timestamps: [5, 9] }, news: [1, 2] });
    open();
    expect(screen.getByRole('status', { name: 'Loading the home page' })).toBeTruthy();
    const page = await screen.findByRole('button');
    expect(page.textContent).toBe('two /api/media/home-v1/master.m3u8 5/9 2 two');
    page.click();
    expect(await screen.findByRole('button', { name: /^three / })).toBeTruthy();
    expect(screen.getByText('site: site-one')).toBeTruthy();
    expect(window.sessionStorage.getItem('league:division')).toBe('site-one');
  });

  it('prefers a division named in the address', async () => {
    answer({ currentDivision: 'two', video: null, news: [] });
    open('/four/2026');
    expect((await screen.findByRole('button')).textContent).toMatch(/^four .*home-v1.* 0\/2\/4 0 two$/);
  });

  it("falls back to the built-in page and the visitor's division when the settings cannot be read", async () => {
    answer(null);
    window.sessionStorage.setItem('league:division', 'site-two');
    open();
    expect((await screen.findByRole('button')).textContent).toMatch(/^site-two .*home-v1.* none none$/);
  });
});
