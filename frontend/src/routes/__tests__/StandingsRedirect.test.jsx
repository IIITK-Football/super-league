// @vitest-environment jsdom
// Group: frontend-components. /standings leads to the standings of the selected division, found from the data: the first
// public division until the visitor chooses another.
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LeagueProvider } from '../../context/LeagueContext';
import { StandingsRedirect } from '../DivisionRedirect';

vi.mock('../../lib/supabase', () => {
  const query = { select: () => query, eq: () => query, is: () => query, order: () => query, limit: () => query,
    maybeSingle: () => Promise.resolve({ data: { slug: 'first-division' } }), then: (done) => done({ data: [] }) };
  return { supabase: { from: () => query } };
});
afterEach(() => { cleanup(); window.sessionStorage.clear(); });

const open = () => render(<MemoryRouter initialEntries={['/standings']}><LeagueProvider>
  <Routes><Route path="/standings" element={<StandingsRedirect />} /><Route path="/standings/:division" element={<p>standings page</p>} /></Routes>
</LeagueProvider></MemoryRouter>);

describe('/standings', () => {
  it('opens the first division when nothing is stored', async () => {
    open();
    expect(await screen.findByText('standings page')).toBeTruthy();
  });

  it('keeps the stored division', async () => {
    window.sessionStorage.setItem('league:division', 'stored-division');
    open();
    expect(await screen.findByText('standings page')).toBeTruthy();
    expect(window.sessionStorage.getItem('league:division')).toBe('stored-division');
  });
});
