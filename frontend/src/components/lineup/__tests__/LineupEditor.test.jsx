// @vitest-environment jsdom
// Group: frontend-components. The captain's lineup editor: window notice from the server's clock, choosing from the
// squad, the draft/submit states, refusals shown in place, and a locked match.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LineupEditor from '../LineupEditor';
import { ConfirmProvider } from '../../admin/kit';
import { fetchApi } from '../../../hooks/useApi';

vi.mock('../../../hooks/useApi', () => ({ fetchApi: vi.fn() }));

const formations = [
  { key: '1-2-2', label: '5-a-side', size: 5, lines: [2, 2] },
  { key: '1-3-3-2', label: '9-a-side', size: 9, lines: [3, 3, 2] },
  { key: '1-4-3-3', label: '11-a-side', size: 11, lines: [4, 3, 3] },
];
const roster = Array.from({ length: 6 }, (_, i) => ({ player_id: `p${i + 1}`, name: `Player ${i + 1}`, jersey_number: i + 1, position: 'MF', overall_rating: 60 + i }));
const T = Date.parse('2026-12-20T10:00:00Z');
const view = ({ now = T, kickoff = T + 3 * 3600_000, status = 'scheduled', mine = null, slots = [], dictator = false } = {}) => ({
  match_id: 'm1', status, server_now: new Date(now).toISOString(), can_override: dictator,
  kickoff: new Date(kickoff).toISOString(), opens_at: new Date(kickoff - 30 * 60_000).toISOString(), formations,
  teams: [{ side: 'home', team_entry_id: 'e1', state: 'waiting', can_edit: true, mine_status: mine, formation: mine ? '1-2-2' : undefined, slots, roster }],
});
const show = () => render(<MemoryRouter><ConfirmProvider><LineupEditor matchId="m1" entryId="e1" /></ConfirmProvider></MemoryRouter>);
const fillAll = () => {
  ['Goalkeeper', 'Defence 1', 'Defence 2', 'Attack 1', 'Attack 2'].forEach((position, i) => {
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${position}: `) }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: new RegExp(`^Player ${i + 1}`) }));
  });
};

beforeEach(() => fetchApi.mockReset());
afterEach(cleanup);

describe('the lineup editor', () => {
  it('before the window: a private draft can be saved but submitting waits for the window', async () => {
    fetchApi.mockResolvedValueOnce({ data: view() });
    show();
    expect(await screen.findByText(/You can submit from .*30 minutes before kickoff/)).toBeTruthy();
    fillAll();
    expect(screen.getByRole('button', { name: 'Submit lineup' }).getAttribute('aria-disabled') ?? screen.getByRole('button', { name: 'Submit lineup' }).disabled).toBeTruthy();
    fetchApi.mockResolvedValueOnce({ data: view({ mine: 'draft' }) });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText(/Draft saved. Only you can see it/)).toBeTruthy();
    expect(fetchApi).toHaveBeenLastCalledWith('/matches/m1/lineups/e1', { method: 'PUT',
      body: JSON.stringify({ formation: '1-2-2', slots: ['p1', 'p2', 'p3', 'p4', 'p5'], submit: false }) });
  });

  it('inside the window a complete lineup is submitted after the confirm card', async () => {
    fetchApi.mockResolvedValueOnce({ data: view({ kickoff: T + 20 * 60_000 }) });
    show();
    expect(await screen.findByText(/Submitting is open until kickoff/)).toBeTruthy();
    fillAll();
    fetchApi.mockResolvedValueOnce({ data: view({ kickoff: T + 20 * 60_000, mine: 'submitted' }) });
    fireEvent.click(screen.getByRole('button', { name: 'Submit lineup' }));
    await screen.findByText(/shown to everyone once both teams have submitted/);
    fireEvent.click(screen.getAllByRole('button', { name: 'Submit lineup' }).at(-1));
    expect(await screen.findByText('Lineup submitted.')).toBeTruthy();
    expect(JSON.parse(fetchApi.mock.calls.at(-1)[1].body).submit).toBe(true);
  });

  it('shows a refusal from the server in place', async () => {
    fetchApi.mockResolvedValueOnce({ data: view({ kickoff: T + 20 * 60_000 }) });
    show();
    await screen.findByText(/Submitting is open/);
    fillAll();
    fetchApi.mockRejectedValueOnce(new Error('Choose players from this team\'s squad'));
    fireEvent.click(screen.getByRole('button', { name: 'Submit lineup' }));
    await screen.findByText(/shown to everyone once both teams have submitted/);
    fireEvent.click(screen.getAllByRole('button', { name: 'Submit lineup' }).at(-1));
    expect((await screen.findByRole('alert')).textContent).toMatch(/squad/);
  });

  it('after kickoff a captain sees the lock and cannot pick', async () => {
    fetchApi.mockResolvedValueOnce({ data: view({ now: T, kickoff: T - 60_000, mine: 'submitted', slots: [{ slot: 1, player_id: 'p1', name: 'Player 1', jersey_number: 1 }] }) });
    show();
    expect(await screen.findByText(/Kickoff has passed/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Goalkeeper: / })).toBeNull();
  });

  it('a dictator may change the lineup at any time', async () => {
    fetchApi.mockResolvedValueOnce({ data: view({ now: T, kickoff: T - 60_000, dictator: true }) });
    show();
    expect(await screen.findByText(/at any time/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Goalkeeper: / })).toBeTruthy();
  });

  it('retries a failed read and refuses someone who cannot edit the team', async () => {
    fetchApi.mockRejectedValueOnce(new Error('Lineups unavailable.'));
    show();
    expect(await screen.findByText(/Lineups unavailable/)).toBeTruthy();
    fetchApi.mockResolvedValueOnce({ data: { ...view(), teams: [] } });
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    await waitFor(() => expect(screen.getByText(/cannot set this team/)).toBeTruthy());
  });
});
