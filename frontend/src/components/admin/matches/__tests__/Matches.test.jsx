// @vitest-environment jsdom
/* eslint-disable react/prop-types */
// Group: frontend-components. The dictator's Matches page follows the one division and season in the bar (it has no
// division picker of its own): Fixtures lists the season's matches by day, a row opens a sheet to reschedule or fix the
// teams, Add a fixture opens it empty, Delete asks first; Live lists what can be scored and opens the scorer's own
// match workspace; Grading grades or regrades a finished match after the confirm card.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfirmProvider } from '../../kit';
import { answerConfirm, pick } from '../../../ui/__tests__/pick';

const db = vi.hoisted(() => ({ matches: [], entries: [], api: [], graded: [], calls: [] }));
const scope = vi.hoisted(() => ({ value: null }));
vi.mock('../../kit/scope', () => ({ useDashboardScope: () => scope.value }));
vi.mock('../../../scorer/ScorerMatch', () => ({ ScorerMatch: ({ matchId, back }) => <div><p>scoring {matchId}</p><button type="button" onClick={back.onClick}>{back.label}</button></div> }));
vi.mock('../../../../hooks/useApi', () => ({
  fetchApi: async (path, options) => { db.calls.push([options?.method ?? 'GET', path, options?.body && JSON.parse(options.body)]); return path.startsWith('/admin/matches') ? { data: db.graded } : { message: 'Graded 3 predictions.' }; },
}));
vi.mock('../../../../lib/supabase', () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: { access_token: 'tok' } } }) },
    from: () => ({ select: () => ({ eq: () => ({ order: () => Promise.resolve({ data: db.matches, error: null }), then: (r) => r({ data: db.entries, error: null }) }) }) }),
  },
}));

import MatchesPage from '../MatchesPage';

const team = (id, name) => ({ id, name });
const where = { club: false, division: 'harbor', season: '2026', page: 'matches', sub: null };
function Where() { return <output data-testid="at">{useLocation().pathname}</output>; }
function open(sub = null) {
  scope.value = {
    where: { ...where, sub }, division: { id: 'd1', slug: 'harbor', name: 'Harbor League' }, season: { id: 's1', slug: '2026', name: '2026' },
    seasonPath: (page, part) => `/dictator/harbor/2026/${page}${part ? `/${part}` : ''}`,
  };
  return render(<MemoryRouter><ConfirmProvider><MatchesPage /><Where /></ConfirmProvider></MemoryRouter>);
}

beforeEach(() => {
  db.matches = [
    { id: 'm1', date: '2026-12-20T10:00:00Z', venue: 'Main turf', status: 'scheduled', home_score: 0, away_score: 0, home_team_id: 't1', away_team_id: 't2', home: team('t1', 'Alpha'), away: team('t2', 'Beta') },
    { id: 'm2', date: '2026-12-21T10:00:00Z', venue: null, status: 'live', home_score: 1, away_score: 0, home_team_id: 't2', away_team_id: 't3', home: team('t2', 'Beta'), away: team('t3', 'Gamma') },
  ];
  db.entries = [{ team: team('t1', 'Alpha') }, { team: team('t2', 'Beta') }, { team: team('t3', 'Gamma') }];
  db.graded = [{ id: 'm9', home_team_name: 'Alpha', away_team_name: 'Beta', home_score: 2, away_score: 1, is_graded: false, needs_regrade: false },
    { id: 'm8', home_team_name: 'Gamma', away_team_name: 'Beta', home_score: 0, away_score: 0, is_graded: true, needs_regrade: true }];
  db.calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, init) => { db.api.push([init.method, url, init.body && JSON.parse(init.body)]); return { ok: true, status: 200, json: async () => ({ success: true }) }; }));
  db.api = [];
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Matches', () => {
  it('has no division picker of its own: it follows the bar', async () => {
    open();
    await screen.findByRole('list', { name: /Sunday|Saturday|Friday|Monday|Tuesday|Wednesday|Thursday/ }, { timeout: 100 }).catch(() => {});
    expect(screen.queryByRole('group', { name: 'Division' })).toBeNull();
    expect(screen.getByRole('radio', { name: 'Fixtures' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('radio', { name: 'Live' }));
    expect(screen.getByTestId('at').textContent).toBe('/dictator/harbor/2026/matches/live');
  });

  it('lists the season\'s fixtures by day and reschedules one in a sheet', async () => {
    open('fixtures');
    fireEvent.click(await screen.findByRole('button', { name: /Alpha vs Beta/ }));
    const sheet = await screen.findByRole('dialog', { name: /Alpha vs Beta/ });
    fireEvent.change(within(sheet).getByLabelText('Venue'), { target: { value: 'Pitch 2' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(db.api).toHaveLength(1));
    expect(db.api[0][0]).toBe('PUT');
    expect(db.api[0][2]).toMatchObject({ id: 'm1', home_team_id: 't1', away_team_id: 't2', venue: 'Pitch 2' });
    expect(await screen.findByText('Fixture saved.')).toBeTruthy();
  });

  it('adds a fixture in the bar\'s division and season, and refuses a team against itself', async () => {
    open('fixtures');
    fireEvent.click(await screen.findByRole('button', { name: 'Add a fixture' }));
    const sheet = await screen.findByRole('dialog', { name: 'Add a fixture' });
    pick('Home team', 'Alpha');
    pick('Away team', 'Alpha');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Add fixture' }));
    expect((await within(sheet).findByRole('alert')).textContent).toMatch(/cannot play itself/);
    expect(db.api).toHaveLength(0);
    pick('Away team', 'Gamma');
    fireEvent.change(within(sheet).getByLabelText('Kickoff'), { target: { value: '2026-12-22T10:00' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Add fixture' }));
    await waitFor(() => expect(db.api).toHaveLength(1));
    expect(db.api[0][0]).toBe('POST');
    expect(db.api[0][2]).toMatchObject({ home_team_id: 't1', away_team_id: 't3', division: 'harbor', season: 's1' });
    expect(db.api[0][2].is_walkover).toBeUndefined();
  });

  it('awards a walkover only with a reason', async () => {
    open('fixtures');
    fireEvent.click(await screen.findByRole('button', { name: 'Add a fixture' }));
    const sheet = await screen.findByRole('dialog', { name: 'Add a fixture' });
    pick('Home team', 'Alpha');
    pick('Away team', 'Beta');
    fireEvent.click(within(sheet).getByRole('switch', { name: /Award the result/ }));
    fireEvent.click(within(sheet).getByRole('button', { name: 'Add fixture' }));
    expect((await within(sheet).findByRole('alert')).textContent).toMatch(/Say why/);
    fireEvent.change(within(sheet).getByLabelText('Why'), { target: { value: 'Beta did not turn up' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Add fixture' }));
    await waitFor(() => expect(db.api).toHaveLength(1));
    expect(db.api[0][2]).toMatchObject({ is_walkover: true, walkover_winner: 'home', walkover_reason: 'Beta did not turn up' });
  });

  it('deletes a fixture only after asking', async () => {
    open('fixtures');
    fireEvent.click(await screen.findByRole('button', { name: /Alpha vs Beta/ }));
    const sheet = await screen.findByRole('dialog', { name: /Alpha vs Beta/ });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Delete' }));
    await answerConfirm('Cancel');
    expect(db.api).toHaveLength(0);
    fireEvent.click(within(sheet).getByRole('button', { name: 'Delete' }));
    await answerConfirm('Delete');
    await waitFor(() => expect(db.api).toHaveLength(1));
    expect(db.api[0].slice(0, 2)).toEqual(['DELETE', expect.stringContaining('/admin/matches?id=m1')]);
  });

  it('Live lists what can be scored and opens the scorer\'s own match workspace', async () => {
    open('live');
    fireEvent.click(await screen.findByRole('button', { name: /Score Beta v Gamma/ }));
    expect(await screen.findByText('scoring m2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'All matches' }));
    expect(await screen.findByRole('button', { name: /Score Alpha v Beta/ })).toBeTruthy();
  });

  it('Grading grades a match after confirming, and says what happened', async () => {
    open('grading');
    fireEvent.click(await screen.findByRole('button', { name: 'Grade' }));
    await answerConfirm('Grade');
    expect(await screen.findByText('Graded 3 predictions.')).toBeTruthy();
    expect(db.calls.find(([method]) => method === 'POST')).toEqual(['POST', '/admin/predictions/grade', { match_id: 'm9' }]);
    expect(screen.getByText('Needs regrade')).toBeTruthy();
  });
});
