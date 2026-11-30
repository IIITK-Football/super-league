// @vitest-environment jsdom
// A squad lists its lines in playing order, and one player's card is open at a time, in place.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Teams, squadGroups } from '../Teams';

const players = [
  { id: 'f', name: 'Fay', team_id: 't', position: 'Forward' },
  { id: 'g', name: 'Gil', team_id: 't', position: 'Goalkeeper' },
  { id: 'x', name: 'Xan', team_id: 't', position: '' },
  { id: 'd', name: 'Dot', team_id: 't', position: 'CB' },
];
vi.mock('../../hooks/useApi', () => ({
  useApi: (path) => ({ loading: false, failure: null, data: { data: path === '/teams' ? [{ id: 't', name: 'Reds' }] : path === '/players' ? players : [] } }),
}));
vi.mock('../../context/LeagueContext', () => ({ useLeague: () => ({ seasonScope: { sections: [], seasons: [] } }) }));
vi.mock('../../components/PlayerProfile', () => ({ default: ({ playerId }) => <p>card {playerId}</p> }));
afterEach(() => { cleanup(); sessionStorage.clear(); });

describe('squad', () => {
  it('orders the lines and leaves players without a position last', () => {
    expect(squadGroups(players).map(([label]) => label)).toEqual(['Goalkeepers', 'Defenders', 'Forwards', 'Unassigned']);
  });

  it('opens a club from the list, shows the first card, and keeps one open at a time', () => {
    render(<MemoryRouter><Teams /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: /Reds/ }));
    fireEvent.click(screen.getByRole('tab', { name: 'Squad' }));
    expect(screen.getByText('card g')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('region', { name: 'Forwards' })).getByRole('button', { name: /Fay/ }));
    expect(screen.getByText('card f')).toBeTruthy();
    expect(screen.queryByText('card g')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Fay/ }));
    expect(screen.queryByText(/^card /)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'All clubs' }));
    expect(screen.getByRole('button', { name: /Reds/ })).toBeTruthy();
  });
});
