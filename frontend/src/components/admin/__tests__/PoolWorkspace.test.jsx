// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CompetitionWorkspace from '../competition/CompetitionWorkspace';
import { ConfirmProvider } from '../kit';
import { fetchApi } from '../../../hooks/useApi';

vi.mock('../../../hooks/useApi', () => ({ fetchApi: vi.fn() }));

const endpoint = '/admin/seasons/season-1/competition';
const teams = ['kite', 'owl', 'hawk', 'wren'].map((id) => ({ id, name: id[0].toUpperCase() + id.slice(1) + 's' }));
const row = (teamId, extra = {}) => ({ teamId, teamName: teams.find((t) => t.id === teamId).name, needsLots: false, ...extra });
const pools = (overrides = {}) => ({
  id: 'pools-1', kind: 'groups', name: 'Pools', sort_order: 1, advance_top_n: null, rules: { advance_per_group: 1 }, best_placed: { rank: 2, count: 1 },
  groups: [{ id: 'g-a', code: 'A', name: 'Pool A', sort_order: 1, team_ids: ['kite', 'owl'] }, { id: 'g-b', code: 'B', name: 'Pool B', sort_order: 2, team_ids: ['hawk', 'wren'] }],
  overrides, ...{},
});
const knockout = { id: 'ko-1', kind: 'knockout', name: 'Knockout', sort_order: 2, advance_top_n: null };
const state = ({ withMatches = false, tied = false, slots = [] } = {}) => ({
  stages: [pools(), knockout], slots, teams,
  matches: withMatches ? [{ id: 'm1', home_team_id: 'kite', away_team_id: 'owl', status: 'scheduled', stage_id: 'pools-1' }] : [],
  competition: {
    implicit: false, conflicts: [], proposals: [],
    stages: [
      { id: 'pools-1', kind: 'groups', name: 'Pools', sortOrder: 1, complete: false, groups: [
        { id: 'g-a', code: 'A', name: 'Pool A', complete: false, table: [row('kite', { needsLots: tied }), row('owl', { needsLots: tied })] },
        { id: 'g-b', code: 'B', name: 'Pool B', complete: false, table: [row('hawk'), row('wren')] },
      ], best: { rank: 2, count: 1, complete: false, needsLots: false, rows: [row('owl', { qualifies: true }), row('wren', { qualifies: false })] } },
      { id: 'ko-1', kind: 'knockout', name: 'Knockout', sortOrder: 2, complete: false, slots: [] },
    ],
  },
});
const show = () => render(<ConfirmProvider><CompetitionWorkspace season={{ id: 'season-1' }} /></ConfirmProvider>);
const answer = (value) => fetchApi.mockResolvedValueOnce({ data: value });
const click = (name) => fireEvent.click(screen.getByRole('button', { name, exact: true }));
const lastCall = () => fetchApi.mock.calls.at(-1);

beforeEach(() => fetchApi.mockReset());
afterEach(cleanup);

describe('pools in the competition workspace', () => {
  it('lists the pools with their teams and flags a tie that needs lots', async () => {
    answer(state({ tied: true }));
    show();
    const list = await screen.findByRole('list', { name: 'Pools pools' });
    expect(within(list).getByText('Pool A')).toBeTruthy();
    expect(within(list).getByText('Kites, Owls')).toBeTruthy();
    expect(within(list).getByText('Needs lots')).toBeTruthy();
    expect(within(list).getByText('Best 2nd-placed teams')).toBeTruthy();
  });

  it('puts teams in pools and saves them', async () => {
    answer(state());
    show();
    await screen.findByRole('list', { name: 'Pools pools' });
    click('Pools and teams');
    const sheet = within(screen.getByRole('dialog', { name: 'Pools in Pools' }));
    expect(sheet.getByText('4 of 4 teams are in a pool.')).toBeTruthy();
    answer(state());
    fireEvent.click(sheet.getByRole('button', { name: 'Save pools', exact: true }));
    await waitFor(() => expect(lastCall()[0]).toBe(endpoint + '/stages/pools-1/groups'));
    expect(JSON.parse(lastCall()[1].body).groups).toEqual([
      { code: 'A', name: 'Pool A', team_ids: ['kite', 'owl'] }, { code: 'B', name: 'Pool B', team_ids: ['hawk', 'wren'] },
    ]);
  });

  it('orders a pool by hand and sends the whole order', async () => {
    answer(state({ tied: true }));
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Order Pool A' }));
    const sheet = within(screen.getByRole('dialog', { name: 'Order of Pool A' }));
    fireEvent.click(sheet.getByRole('radio', { name: 'Hand order' }));
    fireEvent.click(sheet.getByRole('button', { name: 'Move Owls up' }));
    answer(state());
    fireEvent.click(sheet.getByRole('button', { name: 'Save order', exact: true }));
    await waitFor(() => expect(lastCall()[0]).toBe(endpoint + '/stages/pools-1/overrides'));
    expect(JSON.parse(lastCall()[1].body)).toEqual({ scope: 'A', mode: 'manual', team_ids: ['owl', 'kite'], reason: null });
  });

  it('pauses a hand order and restores it from the saved order', async () => {
    const before = state();
    before.stages[0].overrideSettings = { A: { enabled: true, teamIds: ['owl', 'kite'], reason: 'Drawn by lots' } };
    const paused = state();
    paused.stages[0].overrideSettings = { A: { ...before.stages[0].overrideSettings.A, enabled: false } };
    answer(before);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Order Pool A' }));
    const editor = () => within(screen.getByRole('dialog', { name: 'Order of Pool A' }));
    fireEvent.click(editor().getByRole('radio', { name: 'Automatic' }));
    answer(paused);
    fireEvent.click(editor().getByRole('button', { name: 'Save order' }));
    await waitFor(() => expect(JSON.parse(lastCall()[1].body)).toEqual({ scope: 'A', mode: 'automatic' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Order Pool A' }));
    fireEvent.click(editor().getByRole('radio', { name: 'Hand order' }));
    expect(editor().getByText('1. Owls')).toBeTruthy();
    expect(editor().getByDisplayValue('Drawn by lots')).toBeTruthy();
  });

  it('creates the fixtures once the dictator confirms, and not when the stage already has matches', async () => {
    answer(state());
    show();
    await screen.findByRole('list', { name: 'Pools pools' });
    answer(state({ withMatches: true }));
    click('Create fixtures');
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Create fixtures' }));
    await waitFor(() => expect(lastCall()[0]).toBe(endpoint + '/stages/pools-1/fixtures'));
    expect(JSON.parse(lastCall()[1].body)).toEqual({ legs: 1 });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Create fixtures', exact: true }).getAttribute('aria-disabled')).toBe('true'));
  });

  it('builds a seeded bracket from the pools when the field is a power of two', async () => {
    answer(state());
    show();
    await screen.findByRole('list', { name: 'Pools pools' });
    click('Build bracket');
    const sheet = within(screen.getByRole('dialog', { name: 'Build the Knockout bracket' }));
    expect(sheet.getByText(/3 entrants from the pools/)).toBeTruthy();
    expect(sheet.getByText(/needs 2, 4, 8, 16, 32 or 64 entrants/)).toBeTruthy();
    expect(sheet.getByRole('button', { name: 'Build bracket', exact: true }).getAttribute('aria-disabled')).toBe('true');
  });
});
