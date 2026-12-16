// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CompetitionWorkspace from '../competition/CompetitionWorkspace';
import { ConfirmProvider } from '../kit';
import { fetchApi } from '../../../hooks/useApi';

vi.mock('../../../hooks/useApi', () => ({ fetchApi: vi.fn() }));

const endpoint = '/admin/seasons/season-1/competition';
const league = { id: 'league-1', kind: 'league', name: 'League', sort_order: 1, advance_top_n: 2 };
const cup = { id: 'cup-1', kind: 'knockout', name: 'Cup', sort_order: 2, advance_top_n: null };
const semifinal = { id: 'semi-1', stage_id: cup.id, code: 'SF1', round_label: 'Semi-final', round_order: 1, position: 1, home_source: null, away_source: null, match_id: null, manual: false };
const teams = [{ id: 'kite', name: 'Kites' }, { id: 'owl', name: 'Owls' }, { id: 'hawk', name: 'Hawks' }];
const fixtures = [
  { id: 'm1', home_team_id: 'kite', away_team_id: 'owl', status: 'scheduled', stage_id: null },
  { id: 'm2', home_team_id: 'owl', away_team_id: 'hawk', status: 'scheduled', stage_id: null },
];
const conflict = { slotId: semifinal.id, code: semifinal.code, actual: { home: 'kite', away: 'owl' }, expected: { home: 'kite', away: 'hawk' } };
const data = ({ stages = [league, cup], matches = fixtures, slots = [semifinal], conflicts = [], proposals = [] } = {}) => ({
  stages, slots, matches, teams,
  competition: {
    implicit: !stages.length,
    stages: (stages.length ? stages : [{ ...league, id: null }]).map((stage) => ({
      ...stage, advanceTopN: stage.advance_top_n, sortOrder: stage.sort_order,
      slots: slots.filter((slot) => slot.stage_id === stage.id).map((slot) => ({
        id: slot.id, home: { label: 'To be decided' }, away: { label: 'To be decided' }, state: 'unscheduled',
      })),
    })),
    conflicts, proposals,
  },
});
const show = () => render(<ConfirmProvider><CompetitionWorkspace season={{ id: 'season-1' }} /></ConfirmProvider>);
const answer = (state) => fetchApi.mockResolvedValueOnce({ data: state });
const edit = (name) => fireEvent.click(screen.getByRole('button', { name, exact: true }));
const change = (parent, label, value) => fireEvent.change(parent.getByLabelText(label, { exact: true }), { target: { value } });
// A drop-down menu: open it by its label, then pick the item whose name starts with `item`.
const choose = (parent, label, item) => {
  fireEvent.click(parent.getByRole('button', { name: new RegExp('^' + label) }));
  fireEvent.click(screen.getByRole('menuitemradio', { name: new RegExp('^' + item) }));
};
const submit = (parent, name) => fireEvent.click(parent.getByRole('button', { name, exact: true }));
const write = (path, method, body) => expect(fetchApi).toHaveBeenLastCalledWith(endpoint + path, { method, body: JSON.stringify(body) });

beforeEach(() => fetchApi.mockReset());
afterEach(cleanup);

describe('the competition workspace', () => {
  it('retries a failed read and saves ordered league and knockout stages from the inherited format', async () => {
    fetchApi.mockRejectedValueOnce(new Error('Competition unavailable.'));
    show();
    expect(screen.getByRole('status', { name: 'Loading stages and brackets' })).toBeTruthy();
    expect(within(await screen.findByRole('alert')).getByText('Competition unavailable.')).toBeTruthy();
    answer(data({ stages: [], slots: [] }));
    edit('Try again');
    await screen.findByText('This season uses the default stages.');

    edit('Edit stages');
    const sheet = within(screen.getByRole('dialog', { name: 'Edit stages' }));
    change(sheet, 'Teams that advance', '4');
    submit(sheet, 'Add stage');
    change(within(sheet.getByRole('group', { name: 'Stage 2' })), 'Name', 'Cup');
    answer(data());
    submit(sheet, 'Save stages');
    await screen.findByText('Stages saved.');
    write('/stages', 'PUT', { stages: [{ kind: 'league', name: 'League', advance_top_n: 4 }, { kind: 'knockout', name: 'Cup', advance_top_n: null }] });
  });

  it('saves a slot fed from an earlier winner and a league seed', async () => {
    answer(data());
    show();
    await screen.findByRole('button', { name: 'Add slot' });
    edit('Add slot');
    const sheet = within(screen.getByRole('dialog', { name: 'Add bracket slot' }));
    change(sheet, 'Slot code', 'f');
    change(sheet, 'Round name', 'Final');
    change(sheet, 'Round order', '2');
    choose(sheet, 'Home source', 'Winner of an earlier slot');
    choose(sheet, 'Home earlier slot', 'SF1');
    choose(sheet, 'Away source', 'Rank in a league stage');
    choose(sheet, 'Away league stage', 'League');
    change(sheet, 'Away rank', '2');
    answer(data());
    submit(sheet, 'Save slot');
    await screen.findByText('Slot saved.');
    write('/stages/cup-1/slots', 'PUT', { slots: [
      { code: 'SF1', round_label: 'Semi-final', round_order: 1, position: 1, home_source: null, away_source: null, manual: false },
      { code: 'F', round_label: 'Final', round_order: 2, position: 1, home_source: { kind: 'winner', slot: 'SF1' }, away_source: { kind: 'seed', stage: league.id, rank: 2 }, manual: false },
    ] });
  });

  it('saves a best-placed QF1 side after choosing its pools stage', async () => {
    const pools = { ...league, id: 'pools-1', kind: 'groups', name: 'Pools', groups: [{ code: 'A', name: 'Pool A', table: [] }, { code: 'B', name: 'Pool B', table: [] }] };
    const state = data({ stages: [pools, cup], slots: [] });
    answer(state);
    show();
    await screen.findByRole('button', { name: 'Add slot' });
    edit('Add slot');
    const sheet = within(screen.getByRole('dialog', { name: 'Add bracket slot' }));
    change(sheet, 'Slot code', 'qf1');
    change(sheet, 'Round name', 'Quarter-final');
    choose(sheet, 'Home source', 'Best placed across pools');
    choose(sheet, 'Home pools stage', 'Pools');
    change(sheet, 'Home rank within each pool', '3');
    change(sheet, 'Home place across pools', '1');
    answer(state);
    submit(sheet, 'Save slot');
    await screen.findByText('Slot saved.');
    const [, request] = fetchApi.mock.lastCall;
    expect(JSON.parse(request.body).slots[0].home_source).toEqual({ kind: 'best', stage: pools.id, rank: 3, place: 1 });
  });

  it('remaps a slot and assigns an unlinked fixture to a stage', async () => {
    const mapped = { ...semifinal, match_id: 'm1' };
    answer(data({ slots: [mapped] }));
    show();
    await screen.findByRole('button', { name: 'Open slot SF1' });
    edit('Open slot SF1');
    edit('Assign fixture');
    const map = within(screen.getByRole('dialog', { name: 'Assign fixture to SF1' }));
    expect(map.getByRole('button', { name: /^Fixture: Kites vs Owls/ })).toBeTruthy();
    choose(map, 'Fixture', 'Owls vs Hawks');
    answer(data({ slots: [{ ...mapped, match_id: 'm2' }] }));
    submit(map, 'Save assignment');
    await screen.findByText('Fixture assignment saved.');
    write('/slots/semi-1/match', 'PUT', { match_id: 'm2' });

    fireEvent.click(screen.getByRole('button', { name: /Kites vs Owls/ }));
    const place = within(screen.getByRole('dialog', { name: 'Kites vs Owls' }));
    choose(place, 'Stage', 'League');
    answer(data({ matches: [{ ...fixtures[0], stage_id: league.id }, fixtures[1]] }));
    submit(place, 'Save assignment');
    await screen.findByText('Stage assignment saved.');
    write('/matches/m1/stage', 'PUT', { stage_id: league.id });
  });

  it('shows actual and expected teams, preserves the conflict after a failed action, and confirms replacing it', async () => {
    answer(data({ conflicts: [conflict] }));
    show();
    await screen.findByRole('button', { name: 'Review SF1' });
    edit('Review SF1');
    const review = within(screen.getByRole('dialog', { name: 'Review SF1' }));
    expect(review.getByText('Kites vs Owls')).toBeTruthy();
    expect(review.getByText('Kites vs Hawks')).toBeTruthy();
    fetchApi.mockRejectedValueOnce(new Error('Could not save the decision.'));
    submit(review, 'Keep played fixture');
    expect((await review.findByRole('alert')).textContent).toBe('Could not save the decision.');
    write('/slots/semi-1/decision', 'POST', { decision: 'keep' });
    submit(review, 'Replace fixture');
    const confirm = within(await screen.findByRole('alertdialog'));
    expect(confirm.getByText('The played match keeps its result and history. A new fixture takes its bracket slot.')).toBeTruthy();
    answer(data());
    submit(confirm, 'Replace fixture');
    await screen.findByText('New fixture scheduled. The played result was kept.');
    write('/slots/semi-1/decision', 'POST', { decision: 'replace' });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Review SF1' })).toBeNull());
  });
});
