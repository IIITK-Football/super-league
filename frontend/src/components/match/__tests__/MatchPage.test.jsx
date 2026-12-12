// @vitest-environment jsdom
// Group: frontend-components. The match page's tabs (SL-124; owner, 2026-12-12): Timeline, Line-ups, Table and H2H,
// each shown only when it has something in it and no tab bar for one; the tab kept in the address and a hidden one
// falling back; the header naming every scorer and booking as player links; the cards read failing without hiding the
// line-ups, and the line-ups read failing shown as an error with a retry. The reads are stubbed at their boundary.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../lib/supabase', () => ({ supabase: {} }));
const live = vi.hoisted(() => ({ value: null }));
vi.mock('../../../hooks/useLiveRead', () => ({ useLiveRead: () => live.value }));
const api = vi.hoisted(() => ({ fetchApi: vi.fn() }));
vi.mock('../../../hooks/useApi', async (original) => ({ ...(await original()), fetchApi: api.fetchApi, useApi: () => ({ data: null, failure: null, refetch: () => {} }) }));
const h2h = vi.hoisted(() => ({ meetings: [] }));
vi.mock('../headToHeadData', async (original) => ({ ...(await original()), readMeetings: async () => h2h.meetings }));

const { default: MatchTimeline } = await import('../../MatchTimeline');

const match = {
  id: 'm1', season_id: 's1', status: 'completed', date: '2026-12-01T10:00:00Z', home_score: 1, away_score: 0, home_penalties: null, away_penalties: null,
  home_team_id: 'h', away_team_id: 'a', result_kind: 'played', home: { name: 'Reds United', short_name: 'RED' }, away: { name: 'Blues City', short_name: 'BLU' },
  season: { slug: 'now', section_flags: { fixtures: true }, division: { id: 'd', slug: 'harbor' } },
};
const goals = [
  { id: 'e1', team_id: 'h', kind: 'goal', player_id: 'p1', playerName: 'Ada Lane', playerNumber: 9, minute: 12, runningHome: 1, runningAway: 0 },
  { id: 'e2', team_id: 'a', kind: 'yellow', player_id: 'p2', playerName: 'Bo Dee', minute: 30, runningHome: 1, runningAway: 0 },
];
const formations = [{ key: '1-1', lines: [1] }];
const slot = (n, id, name) => ({ slot: n, player_id: id, name, overall_rating: 80, position: 'ST', jersey_number: n, image_url: null, attributes: {} });
const published = { formations, teams: [
  { side: 'home', state: 'published', formation: '1-1', slots: [slot(1, 'g1', 'Gil Keeper'), slot(2, 'p1', 'Ada Lane')] },
  { side: 'away', state: 'published', formation: '1-1', slots: [slot(1, 'g2', 'Hal Keeper'), slot(2, 'p2', 'Bo Dee')] },
] };
const missing = { formations, teams: [{ side: 'home', state: 'missing', slots: [] }, { side: 'away', state: 'missing', slots: [] }] };
const players = { players: [{ id: 'p1', name: 'Ada Lane', team_id: 'h', jersey_number: 9, position: 'ST', overall_rating: 88, image_url: null, attributes: {}, goals: 1, assists: 0 }] };

function Where() {
  const location = useLocation();
  return <output data-testid="where">{location.search}</output>;
}
const open = (path = '/matches/m1') => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes><Route path="/matches/:id" element={<><MatchTimeline /><Where /></>} /></Routes>
  </MemoryRouter>,
);
const answer = (lineups, cards) => api.fetchApi.mockImplementation(async (path) => {
  const value = path.endsWith('/lineups') ? lineups : cards;
  if (value instanceof Error) throw value;
  return { success: true, data: value };
});

beforeEach(() => {
  live.value = { data: { match, goals, kicks: [] }, loading: false, failure: null, refreshing: false, staleSince: null, refetch: () => {} };
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(() => { cleanup(); api.fetchApi.mockReset(); vi.unstubAllGlobals(); h2h.meetings = []; });

describe('the match page tabs', () => {
  it('opens on Timeline, and Line-ups shows both XIs with each chip linking to its player', async () => {
    answer(published, players);
    open();
    await screen.findByRole('tab', { name: 'Line-ups' });
    expect(screen.getByRole('tab', { name: 'Timeline' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByRole('tab', { name: 'Pitch' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Line-ups' }));
    const pitch = screen.getByRole('region', { name: 'Line-ups on the pitch' });
    expect(within(pitch).getByRole('link', { name: /^2, Ada Lane, rated 80, scored 12′$/ }).getAttribute('href')).toBe('/harbor/now/teams/h/p1');
  });

  it('shows only the tabs with something in them, and no tab bar for one', async () => {
    answer(missing, players);
    open();
    await waitFor(() => expect(api.fetchApi).toHaveBeenCalledWith('/matches/m1/lineups', expect.anything()));
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.getByRole('region', { name: 'First half' })).toBeTruthy();
  });

  it('shows H2H only when the teams have met, and keeps the chosen tab in the address', async () => {
    h2h.meetings = [{ id: 'old', home_team_id: 'h', away_team_id: 'a', home_score: 2, away_score: 0, home: { name: 'Reds United' }, away: { name: 'Blues City' }, season: { name: 'Last season' } }];
    answer(published, players);
    open('/matches/m1?tab=lineups');
    expect(await screen.findByRole('region', { name: 'Line-ups on the pitch' })).toBeTruthy();
    fireEvent.click(await screen.findByRole('tab', { name: 'H2H' }));
    expect(screen.getByTestId('where').textContent).toBe('?tab=h2h');
    expect(screen.getByRole('region', { name: 'Head to head' }).textContent).toContain('1Reds United wins');
  });

  it('falls back to the first tab when the address asks for one with nothing in it', async () => {
    answer(published, players);
    open('/matches/m1?tab=h2h');
    await screen.findByRole('tab', { name: 'Line-ups' });
    expect(screen.queryByRole('tab', { name: 'H2H' })).toBeNull();
    expect(screen.getByRole('tab', { name: 'Timeline' }).getAttribute('aria-selected')).toBe('true');
  });

  it('names the scorer and the booked player under their sides in the score, as links', async () => {
    answer(missing, players);
    open();
    const score = screen.getByRole('region', { name: 'Score' });
    expect(within(score).getByRole('link', { name: 'Ada Lane' }).getAttribute('href')).toBe('/harbor/now/teams/h/p1');
    expect(within(score).getByRole('link', { name: 'Bo Dee' }).getAttribute('href')).toBe('/harbor/now/teams/a/p2');
    expect(score.textContent).toContain('30′');
  });

  it('shows the scorer\'s card on their moment from the one cards read', async () => {
    answer(published, players);
    open();
    await waitFor(() => expect(api.fetchApi).toHaveBeenCalledWith('/matches/m1/players', expect.anything()));
    const row = screen.getByTestId('timeline-goal');
    await waitFor(() => expect(within(row).getByTestId('card-chip').textContent).toContain('88'));
  });

  it('still shows the line-ups when the cards read fails', async () => {
    answer(published, new Error('offline'));
    open('/matches/m1?tab=lineups');
    expect(await screen.findByRole('region', { name: 'Line-ups on the pitch' })).toBeTruthy();
  });

  it('shows an error with a retry when the line-ups read fails', async () => {
    answer(new Error('offline'), players);
    open('/matches/m1?tab=lineups');
    const retry = await screen.findByRole('button', { name: /try again/i });
    answer(published, players);
    fireEvent.click(retry);
    expect(await screen.findByRole('region', { name: 'Line-ups on the pitch' })).toBeTruthy();
  });

  it('names each club by its short name on a phone and in full for screen readers', () => {
    answer(missing, players);
    open();
    const heading = screen.getByRole('heading', { level: 2, name: /Reds United/ });
    expect(heading.textContent).toContain('RED');
  });
});
