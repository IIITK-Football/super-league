// @vitest-environment jsdom
// Group: frontend-components. The match page reads through the one API call, and reads the database directly only when
// the API cannot answer.
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ tables: [], match: null }));
vi.mock('../../../lib/supabase', () => ({ supabase: { from: (table) => {
  db.tables.push(table);
  const q = { then: (done) => done({ data: [], error: null }) };
  for (const m of ['select', 'eq', 'is', 'in', 'abortSignal']) q[m] = () => q;
  q.single = async () => ({ data: db.match, error: null });
  return q;
} } }));
vi.mock('../../../hooks/useApi', async (original) => ({ ...(await original()), fetchApi: async () => ({ success: true, data: {} }), useApi: () => ({ data: null, failure: null, refetch: () => {} }) }));
const h2h = vi.hoisted(() => ({ read: vi.fn(async () => []) }));
vi.mock('../headToHeadData', async (original) => ({ ...(await original()), readMeetings: h2h.read }));

const { default: MatchTimeline } = await import('../../MatchTimeline');

const match = {
  id: 'm1', season_id: 's1', status: 'completed', home_score: 1, away_score: 0, home_team_id: 'h', away_team_id: 'a', result_kind: 'played',
  home: { name: 'Reds United' }, away: { name: 'Blues City' }, season: { slug: 'now', section_flags: { fixtures: true }, division: { slug: 'harbor' } },
};
const page = {
  match, events: [{ id: 'e1', team_id: 'h', kind: 'goal', player_id: 'p1', minute: 12 }],
  players: [{ id: 'p1', first_name: 'Ada', last_name: 'Lane' }], places: [{ player_id: 'p1', jersey_number: 9 }],
  meetings: [{ id: 'old', home_team_id: 'h', away_team_id: 'a', home_score: 2, away_score: 0 }],
};
const open = () => render(
  <MemoryRouter initialEntries={['/matches/m1']}><Routes><Route path="/matches/:id" element={<MatchTimeline />} /></Routes></MemoryRouter>,
);
const api = (body, ok = true) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok, json: async () => body })));

beforeEach(() => { db.match = match; vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} })); });
afterEach(() => { cleanup(); db.tables = []; h2h.read.mockClear(); vi.unstubAllGlobals(); });

describe('loading the match page', () => {
  it('takes the match, its players and the earlier meetings from one API call', async () => {
    api({ success: true, data: page });
    open();
    expect(await screen.findByRole('tab', { name: 'H2H' })).toBeTruthy();
    expect(screen.getAllByRole('link', { name: 'Ada Lane' }).length).toBeGreaterThan(0);
    expect(fetch).toHaveBeenCalledWith('/api/matches/m1/page', expect.anything());
    expect(db.tables).toEqual([]);
    expect(h2h.read).not.toHaveBeenCalled();
  });

  it('shows the section as unavailable without reading the database', async () => {
    api({ success: true, data: { unavailable: true } });
    open();
    expect(await screen.findByText('This section is not available for this season.')).toBeTruthy();
    expect(db.tables).toEqual([]);
  });

  it('reads the database directly when the API cannot answer', async () => {
    api({ success: false }, false);
    open();
    expect(await screen.findByRole('heading', { level: 2, name: /Reds United/ })).toBeTruthy();
    expect(db.tables).toEqual(['matches', 'match_events']);
    await waitFor(() => expect(h2h.read).toHaveBeenCalled());
  });

  it('refreshes a watched match from the database, without calling the API again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    db.match = { ...match, status: 'live' };
    api({ success: true, data: { ...page, match: db.match } });
    open();
    expect(await screen.findByRole('tab', { name: 'H2H' })).toBeTruthy();
    await vi.advanceTimersByTimeAsync(40000);
    expect(db.tables).toContain('matches');
    expect(fetch.mock.calls.filter(([url]) => url === '/api/matches/m1/page')).toHaveLength(1);
    expect(screen.getByRole('tab', { name: 'H2H' })).toBeTruthy();
    expect(h2h.read).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
});
