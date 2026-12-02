// @vitest-environment jsdom
// Group: frontend-components. The site's selected division: with nothing stored it is the first public division, and a
// stored division that no longer exists (the data was reset or renamed) falls back to it instead of leaving pages empty.
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LeagueProvider, useLeague } from '../LeagueContext';

vi.mock('../../lib/supabase', () => {
  const make = (table) => {
    const state = { slug: null };
    const q = {
      select: () => q,
      eq: (column, value) => { if (column === 'slug') state.slug = value; return q; },
      is: () => q, order: () => q, limit: () => q,
      maybeSingle: () => Promise.resolve({
        data: table !== 'divisions' ? null
          : state.slug === null ? { slug: 'first-division' }
            : state.slug === 'first-division' ? { id: 'd1', slug: 'first-division', name: 'First' } : null,
      }),
      then: (done) => done({ data: [] }),
    };
    return q;
  };
  return { supabase: { from: make } };
});
afterEach(() => { cleanup(); window.sessionStorage.clear(); });

const Site = () => <p>division: {useLeague().division || 'none'}</p>;
const open = () => render(<MemoryRouter><LeagueProvider><Site /></LeagueProvider></MemoryRouter>);

describe('selected division', () => {
  it('is the first public division when nothing is stored', async () => {
    open();
    expect(await screen.findByText('division: first-division')).toBeTruthy();
  });

  it('keeps a stored division that exists', async () => {
    window.sessionStorage.setItem('league:division', 'first-division');
    open();
    expect(await screen.findByText('division: first-division')).toBeTruthy();
    expect(window.sessionStorage.getItem('league:division')).toBe('first-division');
  });

  it('falls back to the first division when the stored one no longer exists', async () => {
    window.sessionStorage.setItem('league:division', 'gone-division');
    open();
    expect(await screen.findByText('division: first-division')).toBeTruthy();
    expect(window.sessionStorage.getItem('league:division')).not.toBe('gone-division');
  });
});
