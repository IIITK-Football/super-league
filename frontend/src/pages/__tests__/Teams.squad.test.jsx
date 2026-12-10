// @vitest-environment jsdom
// A club page: the squad in playing order as cards, one player's details open at a time under their card, the next and
// last matches, and the season picker.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Teams } from '../Teams';
import { squadOrder } from '../club/squadGroups';

const players = [
  { id: 'f', name: 'Fay', team_id: 't', position: 'Forward', goals: 3, assists: 1 },
  { id: 'g', name: 'Gil', team_id: 't', position: 'Goalkeeper', goals: 0, assists: 0 },
  { id: 'x', name: 'Xan', team_id: 't', position: '', goals: 0, assists: 0 },
  { id: 'd', name: 'Dot', team_id: 't', position: 'CB', goals: 0, assists: 0 },
];
vi.mock('../../hooks/useApi', () => ({
  useApi: (path) => ({ loading: false, failure: null, data: { data: path === '/teams' ? [{ id: 't', name: 'Reds' }] : path === '/players' ? players : path === '/standings' ? { standings: [] } : [] } }),
  useLiveApi: () => ({ loading: false, failure: null, data: { data: [] } }),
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

  it('lists plain rows with the first player open, and opens any other in place, one at a time', () => {
    render(<MemoryRouter initialEntries={['/one/2026/teams']}><Routes>
      <Route path="/:division/:season/teams" element={<Teams />} /><Route path="/:division/:season/teams/:team" element={<Teams />} />
    </Routes></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: /Reds/ }));
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Squad', 'Matches']);
    expect(screen.getByLabelText(/^Season/)).toBeTruthy();
    // The pills sit under the club's name, and no heading changes with them.
    const headings = () => screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent);
    expect(headings()).toEqual(['Reds']);
    expect(screen.getByRole('heading', { level: 1 }).compareDocumentPosition(screen.getByRole('tablist')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const squad = within(screen.getByRole('tabpanel').querySelector('ul'));
    expect(squad.getByText('details g')).toBeTruthy();
    // Only the open player has a card.
    expect(screen.getByRole('tabpanel').querySelector('ul').querySelectorAll('button[aria-expanded="true"]')).toHaveLength(1);
    const fay = squad.getByRole('button', { name: /^Fay/ });
    expect(fay.getAttribute('aria-label')).toBe('Fay, Forward, 3 goals, 1 assists'.replace('Forward', 'Forward'));
    expect(fay.textContent).toContain('FWD');
    fireEvent.click(fay);
    expect(squad.getByText('details f')).toBeTruthy();
    expect(squad.queryByText('details g')).toBeNull();
    expect(squad.getAllByRole('listitem')).toHaveLength(4);
    fireEvent.click(squad.getByRole('button', { name: 'Close Fay' }));
    expect(squad.queryByText(/^details /)).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Matches' }));
    expect(screen.getByText('No matches found.')).toBeTruthy();
    expect(headings()).toEqual(['Reds']);
    fireEvent.click(screen.getByRole('button', { name: 'All clubs' }));
    expect(screen.getByRole('button', { name: /Reds/ })).toBeTruthy();
  });
});
