// @vitest-environment jsdom
// A club page: the squad in playing order as cards, one player's details open at a time under their card, the next and
// last matches, and the season picker.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Teams } from '../Teams';
import { squadOrder } from '../club/squadGroups';
import { openAtRowStart } from '../club/Squad';
import { nextAndLast } from '../club/ClubPage';

const players = [
  { id: 'f', name: 'Fay', team_id: 't', position: 'Forward', goals: 3, assists: 1 },
  { id: 'g', name: 'Gil', team_id: 't', position: 'Goalkeeper', goals: 0, assists: 0 },
  { id: 'x', name: 'Xan', team_id: 't', position: '', goals: 0, assists: 0 },
  { id: 'd', name: 'Dot', team_id: 't', position: 'CB', goals: 0, assists: 0 },
];
vi.mock('../../hooks/useApi', () => ({
  useApi: (path) => ({ loading: false, failure: null, data: { data: path === '/teams' ? [{ id: 't', name: 'Reds' }] : path === '/players' ? players : path === '/standings' ? { standings: [] } : [] } }),
}));
vi.mock('../../context/LeagueContext', () => ({
  useLeague: () => ({ seasonScope: { division: 'one', sections: [], seasons: [{ id: 's', slug: '2026', name: '2026' }], season: { id: 's', slug: '2026' } }, setSeasonSlug: () => {} }),
}));
vi.mock('../../components/PlayerProfile', () => ({ default: ({ playerId }) => <p>details {playerId}</p> }));
afterEach(cleanup);

describe('club', () => {
  it('orders the squad from the goalkeeper to players without a position', () => {
    expect(squadOrder(players).map((p) => p.id)).toEqual(['g', 'd', 'f', 'x']);
  });

  it('opens a card at the start of its own row', () => {
    const squad = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ id }));
    expect(openAtRowStart(squad, 'f', 4).map((p) => p.id).join('')).toBe('abcdfe');
    expect(openAtRowStart(squad, 'b', 2).map((p) => p.id).join('')).toBe('bacdef');
    expect(openAtRowStart(squad, null, 4)).toBe(squad);
  });

  it('picks the live or soonest match and the latest result', () => {
    const matches = [{ id: 'later', status: 'scheduled' }, { id: 'soon', status: 'scheduled' }, { id: 'won', status: 'completed' }, { id: 'old', status: 'completed' }];
    expect(nextAndLast(matches)).toEqual({ next: matches[1], last: matches[2] });
  });

  it('shows cards with short positions and one set of details at a time', () => {
    render(<MemoryRouter><Teams /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: /Reds/ }));
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Squad', 'Matches']);
    expect(screen.getByLabelText('Season')).toBeTruthy();
    // The pills sit under the club's name, and no heading changes with them.
    const headings = () => screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent);
    expect(headings()).toEqual(['Reds']);
    expect(screen.getByRole('heading', { level: 1 }).compareDocumentPosition(screen.getByRole('tablist')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const squad = within(screen.getByRole('tabpanel').querySelector('ul'));
    expect(squad.getByText('details g')).toBeTruthy();
    const fay = squad.getByRole('button', { name: /Fay/ });
    expect(fay.textContent).toContain('3 goals · 1 assist');
    expect(fay.textContent).not.toContain('Forward');
    fireEvent.click(fay);
    // The card itself opens: its details are inside it, not in another item below.
    expect(squad.getByRole('article', { name: 'Fay' }).textContent).toContain('details f');
    expect(squad.getAllByRole('listitem')).toHaveLength(4);
    expect(squad.queryByText('details g')).toBeNull();
    fireEvent.click(squad.getByRole('button', { name: 'Close Fay' }));
    expect(squad.queryByText(/^details /)).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Matches' }));
    expect(screen.getByText('No matches found.')).toBeTruthy();
    expect(headings()).toEqual(['Reds']);
    fireEvent.click(screen.getByRole('button', { name: 'All clubs' }));
    expect(screen.getByRole('button', { name: /Reds/ })).toBeTruthy();
  });
});
