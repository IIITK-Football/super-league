// @vitest-environment jsdom
// Group: frontend-components. Starting positions on the public match page: a published formation with player cards, the
// waiting and missing states, and the edit link only for someone who may edit the team.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PublicLineups from '../PublicLineups';
import { fetchApi } from '../../../hooks/useApi';

vi.mock('../../../hooks/useApi', () => ({ fetchApi: vi.fn() }));

const formations = [{ key: '1-2-2', label: '5-a-side', size: 5, lines: [2, 2] }];
const slots = ['Asha Rao', 'Ben Cole', 'Chen Wu', 'Dev Rai', 'Eli Fox'].map((name, i) => ({ slot: i + 1, player_id: `p${i}`, name, jersey_number: i + 1, overall_rating: 70, attributes: {} }));
const teams = { home: { name: 'Reds' }, away: { name: 'Blues' } };
const show = () => render(<MemoryRouter><PublicLineups matchId="m1" teams={teams} active="scheduled" /></MemoryRouter>);

beforeEach(() => fetchApi.mockReset());
afterEach(cleanup);

describe('starting positions', () => {
  it('shows a published formation and opens a player card', async () => {
    fetchApi.mockResolvedValueOnce({ data: { formations, teams: [
      { side: 'home', team_entry_id: 'e1', state: 'published', formation: '1-2-2', slots, can_edit: false },
      { side: 'away', team_entry_id: 'e2', state: 'missing', can_edit: false },
    ] } });
    show();
    expect(await screen.findByText('Reds')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Goalkeeper: Asha Rao' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(screen.getByText('No lineup was submitted for this match.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Edit lineup' })).toBeNull();
  });

  it('says a lineup is not shown yet before kickoff', async () => {
    fetchApi.mockResolvedValueOnce({ data: { formations, teams: [{ side: 'home', team_entry_id: 'e1', state: 'waiting', can_edit: false }] } });
    show();
    expect(await screen.findByText(/shown once both teams have submitted, or at kickoff/)).toBeTruthy();
  });

  it('offers the editor to someone who may edit the team', async () => {
    fetchApi.mockResolvedValueOnce({ data: { formations, teams: [{ side: 'home', team_entry_id: 'e1', state: 'waiting', can_edit: true }] } });
    show();
    expect((await screen.findByRole('link', { name: 'Edit lineup' })).getAttribute('href')).toBe('/team-builder/lineup/m1/e1');
  });

  it('retries a failed read', async () => {
    fetchApi.mockRejectedValueOnce(new Error('x'));
    show();
    fetchApi.mockResolvedValueOnce({ data: { formations, teams: [] } });
    fireEvent.click(await screen.findByRole('button', { name: /try again/i }));
    expect(await screen.findByText('Starting positions')).toBeTruthy();
  });
});
