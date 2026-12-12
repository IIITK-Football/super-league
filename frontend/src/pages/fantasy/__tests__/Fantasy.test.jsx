// @vitest-environment jsdom
// The prediction game: your persona and club, predicting an open match with its rules, history and the leaderboard.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pick } from '../../../components/ui/__tests__/pick';
import { Fantasy } from '../Fantasy';
import { hasStarted } from '../PredictionForm';

const state = vi.hoisted(() => ({ api: {}, calls: [], writes: [], predicted: false, history: [], fail: null, season: undefined }));
const setProfile = vi.fn();
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me' }, profile: { nickname: 'Ace' }, setProfile }) }));
vi.mock('../../../context/LeagueContext', () => ({
  scopeQuery: () => 'division=one',
  useLeague: () => ({ seasonScope: { ready: true, division: 'one', divisionRecord: { id: 'd', name: 'Division one' }, season: state.season, sections: [{ key: 'fantasy', label: 'Predictions' }] } }),
}));
vi.mock('../../../hooks/useApi', () => ({
  useApi: (path) => ({ loading: false, failure: null, refetch: () => {}, data: { data: state.api[path?.split('?')[0]] } }),
  fetchApi: async (path, options) => {
    state.calls.push([path, options?.method ?? 'GET', options?.body && JSON.parse(options.body)]);
    if (path.startsWith('/predictions/history')) return { data: state.history };
    if (options?.method === 'POST') { if (state.fail) throw state.fail; return { success: true }; }
    return { has_predicted: state.predicted, data: { predicted_home_score: 2, predicted_away_score: 0 } };
  },
}));
vi.mock('../../../components/site/PageHead', () => ({ PageHead: ({ title, season }) => <><h1>{title}</h1>{season && <select aria-label="Season" />}</> }));
vi.mock('../../../lib/supabase', () => ({
  supabase: { from: (table) => {
    const query = {
      select: () => query, eq: () => query, maybeSingle: async () => ({ data: { team_name: 'Reds' } }),
      update: (values) => { state.writes.push([table, 'update', values]); return query; },
      upsert: async (rows) => { state.writes.push([table, 'upsert', rows]); return { error: null }; },
      delete: () => { state.writes.push([table, 'delete']); return query; },
      then: (done) => done({ error: null }),
    };
    return query;
  } },
}));

const later = '2099-01-01T12:00:00Z';
beforeEach(() => {
  Object.assign(state, { calls: [], writes: [], predicted: false, history: [], fail: null, season: undefined });
  setProfile.mockReset();
  state.api = {
    '/schedule': [{ id: 'm', date: later, status: 'scheduled', home_team: 'Reds', away_team: 'Blues', home_team_id: 'h', away_team_id: 'a' }],
    '/players': [{ id: 'p1', name: 'Ada', team_id: 'h' }, { id: 'p2', name: 'Bo', team_id: 'h' }, { id: 'p3', name: 'Cy', team_id: 'a' }],
    '/teams': [{ id: 'h', name: 'Reds' }, { id: 'a', name: 'Blues' }],
    '/predictions/leaderboard': { overall: [{ user_id: 'x', username: 'Top', total_points: 900 }, { user_id: 'me', username: 'Ace', total_points: 400, flair: 'Reds' }] },
  };
});
afterEach(cleanup);
const open = () => render(<MemoryRouter><Fantasy /></MemoryRouter>);
const posts = () => state.calls.filter(([, method]) => method === 'POST');

describe('fantasy', () => {
  it('opens an earlier season as an archive: leaderboard and your predictions, nothing to predict', async () => {
    state.season = { id: 's0', slug: '2025', is_current: false };
    state.history = [{
      id: 'archived-pick', status: 'graded', predicted_home_score: 2, predicted_away_score: 0, points_awarded: 300,
      matches: { date: later, home_team_name: 'Reds', away_team_name: 'Blues', home_score: 2, away_score: 0 },
    }];
    const page = open();
    expect(screen.queryByRole('region', { name: 'Predict' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Your persona' })).toBeNull();
    expect(screen.getByText(/Ace \(you\)/, { selector: 'b' })).toBeTruthy();
    expect(await screen.findByText(/Your call 2 - 0/)).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Pending' }));
    expect(screen.getByText('No pending predictions for this season.')).toBeTruthy();
    state.season = { id: 's1', slug: '2026', is_current: true };
    state.history = [];
    page.rerender(<MemoryRouter><Fantasy /></MemoryRouter>);
    expect(screen.getByRole('region', { name: 'Predict' })).toBeTruthy();
    expect(screen.queryByText(/Your call 2 - 0/)).toBeNull();
    await screen.findByText(/No prediction is waiting/);
  });

  it('shows who you are, your rank, and marks your row on the leaderboard', async () => {
    open();
    expect(screen.getByRole('heading', { level: 1, name: 'Predictions' })).toBeTruthy();
    const persona = within(screen.getByRole('region', { name: 'Your persona' }));
    expect(await persona.findByRole('button', { name: 'Your club in Division one: Reds' })).toBeTruthy();
    expect(persona.getByText('Rank').nextSibling.textContent).toBe('2');
    expect(persona.getByText('Points').nextSibling.textContent).toBe('400');
    expect(screen.getByText(/Ace \(you\)/, { selector: 'b' }).closest('[aria-current="true"]')).toBeTruthy();
  });

  it('saves the nickname and this division\'s club, and refuses a short nickname', async () => {
    open();
    const persona = within(screen.getByRole('region', { name: 'Your persona' }));
    await persona.findByRole('button', { name: 'Your club in Division one: Reds' });
    fireEvent.change(persona.getByLabelText('Nickname'), { target: { value: 'Al' } });
    fireEvent.click(persona.getByRole('button', { name: 'Save' }));
    expect(persona.getByRole('alert').textContent).toContain('three characters');
    expect(state.writes).toEqual([]);
    fireEvent.change(persona.getByLabelText('Nickname'), { target: { value: 'Alpha' } });
    pick('Your club in Division one', 'Blues');
    fireEvent.click(persona.getByRole('button', { name: 'Save' }));
    expect((await persona.findByRole('status')).textContent).toBe('Saved.');
    expect(state.writes).toEqual([['user_profiles', 'update', { nickname: 'Alpha' }], ['division_flairs', 'upsert', [{ user_id: 'me', division_id: 'd', team_name: 'Blues' }]]]);
    expect(setProfile).toHaveBeenCalledWith({ nickname: 'Alpha' });
  });

  it('opens a fixture, asks for every scorer and assist, and sends the prediction', async () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: /Reds.*Blues/ }));
    fireEvent.change(await screen.findByLabelText('Reds goals'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lock in prediction' }));
    expect(screen.getByRole('alert').textContent).toBe('Enter both scores.');
    fireEvent.change(screen.getByLabelText('Blues goals'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lock in prediction' }));
    expect(screen.getByRole('alert').textContent).toContain('scorer and an assist');
    expect(posts()).toEqual([]);
    const scorer = within(screen.getByRole('radiogroup', { name: 'Scorer' }));
    fireEvent.click(scorer.getByRole('radio', { name: 'Ada' }));
    const assist = within(screen.getByRole('radiogroup', { name: 'Assist' }));
    expect(assist.getAllByRole('radio').map((r) => r.textContent)).toEqual(['Unassisted', 'Bo']);
    fireEvent.click(assist.getByRole('radio', { name: 'Unassisted' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lock in prediction' }));
    await screen.findByText(/Prediction locked in/);
    expect(posts()).toEqual([['/predictions/m', 'POST', { predicted_home_score: 1, predicted_away_score: 0, predicted_scorers: ['p1'], predicted_assists: [] }]]);
  });

  it('shows the call already made, and why a save was refused', async () => {
    state.predicted = true;
    open();
    fireEvent.click(screen.getByRole('button', { name: /Reds.*Blues/ }));
    expect(await screen.findByText(/You have predicted this match: 2 - 0/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Change prediction' }));
    expect((await screen.findByLabelText('Reds goals')).value).toBe('2');
    cleanup();
    state.predicted = false;
    state.fail = new Error('Nice try! You have already predicted this match.');
    open();
    fireEvent.click(screen.getByRole('button', { name: /Reds.*Blues/ }));
    fireEvent.change(await screen.findByLabelText('Reds goals'), { target: { value: '0' } });
    fireEvent.change(screen.getByLabelText('Blues goals'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lock in prediction' }));
    expect((await screen.findByRole('alert')).textContent).toContain('already predicted');
  });

  it('closes a match once it has started', () => {
    expect(hasStarted({ status: 'scheduled', date: later })).toBe(false);
    expect(hasStarted({ status: 'live', date: later })).toBe(true);
    expect(hasStarted({ status: 'scheduled', date: '2000-01-01T00:00:00Z' })).toBe(true);
  });

  it('separates pending from graded predictions with their points', async () => {
    const matches = { date: later, home_team_name: 'Reds', away_team_name: 'Blues', home_score: 2, away_score: 1 };
    state.history = [
      { id: '1', status: 'pending', predicted_home_score: 1, predicted_away_score: 1, matches },
      { id: '2', match_id: 'm2', status: 'graded', predicted_home_score: 2, predicted_away_score: 1, points_awarded: 300, matches, breakdown: [{ label: 'Exact score', points: 300, detail: 'Spot on' }] },
    ];
    open();
    const panel = within(screen.getByRole('region', { name: 'Your history' }));
    expect(await panel.findByText(/Your call 1 - 1/)).toBeTruthy();
    expect(panel.queryByText(/Result 2 - 1/)).toBeNull();
    fireEvent.click(panel.getByRole('tab', { name: 'Graded' }));
    await waitFor(() => expect(panel.getByText(/Result 2 - 1/)).toBeTruthy());
    expect(panel.getByText('Spot on')).toBeTruthy();
    expect(panel.getByRole('link', { name: 'Reds v Blues' }).getAttribute('href')).toBe('/matches/m2');
    expect(panel.getByText('300 points')).toBeTruthy();
  });

  it('asks for a home win, a draw or an away win when the season predicts results only', async () => {
    state.api['/predictions/leaderboard'] = { ...state.api['/predictions/leaderboard'], fantasy: { enabled: true, settings: { scoreline_enabled: false, outcome_enabled: true, outcome_points: 150 } } };
    open();
    fireEvent.click(screen.getByRole('button', { name: /Reds.*Blues/ }));
    const lock = await screen.findByRole('button', { name: 'Lock in prediction' });
    expect(screen.queryByLabelText('Reds goals')).toBeNull();
    fireEvent.click(lock);
    expect(screen.getByRole('alert').textContent).toContain('home win, a draw or an away win');
    fireEvent.click(screen.getByRole('radio', { name: 'Draw' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lock in prediction' }));
    await screen.findByText(/Prediction locked in/);
    expect(posts()).toEqual([['/predictions/m', 'POST', { predicted_outcome: 'draw' }]]);
    expect(screen.getByText('150')).toBeTruthy();
  });

  it('opens read-only, with its standings and your picks, when predictions are switched off', async () => {
    state.api['/predictions/leaderboard'] = { ...state.api['/predictions/leaderboard'], fantasy: { enabled: false, settings: {} } };
    open();
    expect(screen.getByText(/switched off for this season/)).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Predict' })).toBeNull();
    expect(screen.getByText(/Ace \(you\)/, { selector: 'b' })).toBeTruthy();
  });
});
