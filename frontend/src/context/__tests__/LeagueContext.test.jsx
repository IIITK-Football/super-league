// @vitest-environment jsdom
// Group: frontend-components. The site's selected division: with nothing stored it is the first public division, and a
// stored division that no longer exists (the data was reset or renamed) falls back to it instead of leaving pages empty.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { startTransition } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LeagueProvider, useLeague } from '../LeagueContext';

const defaultDivision = vi.hoisted(() => ({ pending: null }));

vi.mock('../../lib/supabase', () => {
  const make = (table) => {
    const state = { slug: null };
    const q = {
      select: () => q,
      eq: (column, value) => { if (column === 'slug') state.slug = value; return q; },
      is: () => q, order: () => q, limit: () => q,
      maybeSingle: () => (table === 'divisions' && state.slug === null && defaultDivision.pending) || Promise.resolve({
        data: table !== 'divisions' ? null
          : state.slug === null ? { slug: 'first-division' }
            : ['first-division', 'ridge-cup'].includes(state.slug) ? { id: state.slug, slug: state.slug, name: state.slug } : null,
      }),
      then: (done) => done({ data: [] }),
    };
    return q;
  };
  return { supabase: { from: make } };
});
afterEach(() => { cleanup(); window.sessionStorage.clear(); defaultDivision.pending = null; });

const Site = () => {
  const { division, setDivision } = useLeague();
  return <><p>division: {division || 'none'}</p><button onClick={() => startTransition(() => setDivision('ridge-cup'))}>Select Ridge Cup</button></>;
};
const open = () => render(<MemoryRouter><LeagueProvider><Site /></LeagueProvider></MemoryRouter>);

describe('selected division', () => {
  it('is the first public division when nothing is stored', async () => {
    open();
    expect(await screen.findByText('division: first-division')).toBeTruthy();
  });

  it('keeps an explicit division when the pending default lookup resolves before React commits it', async () => {
    let resolveDefault;
    defaultDivision.pending = new Promise((resolve) => { resolveDefault = resolve; });
    open();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Select Ridge Cup' }));
      resolveDefault({ data: { slug: 'first-division' } });
      await defaultDivision.pending;
    });

    expect(screen.getByText('division: ridge-cup')).toBeTruthy();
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
