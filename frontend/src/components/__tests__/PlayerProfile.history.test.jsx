// @vitest-environment jsdom
// Group: frontend-components. A player has one reusable card; goals and assists belong to a season. The player page
// asks for the season being browsed, shows one history line per season (team, number, position, goals, assists)
// and a labelled career line that adds them up, and handles a player with no seasons.
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../context/LeagueContext', () => ({
  useLeague: () => ({ setView: vi.fn(), division: 'wsl', seasonScope: { season: { id: 's-2027' } } }),
}));

vi.mock('../../lib/supabase', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'test-session' } } }) } },
}));

import PlayerProfile, { SeasonHistory } from '../PlayerProfile';
import PlayerStage from '../players/PlayerStage';

const player = {
  id: 'p1', name: 'Ada Striker', first_name: 'Ada', last_name: 'Striker', overall_rating: 72, attributes: {},
  position: 'CF', jersey_number: 10, team: 'Gamma', goals: 1, assists: 0,
  seasons: [
    { season: { id: 's-2027', slug: '2027', name: '2027' }, division: { slug: 'freshers', name: 'Freshers' }, team: { id: 't3', name: 'Gamma' }, jersey_number: 10, position: 'CF', goals: 1, assists: 0 },
    { season: { id: 's-2026', slug: '2026', name: '2026' }, division: { slug: 'wsl', name: 'WSL' }, team: { id: 't1', name: 'Alpha' }, jersey_number: 9, position: 'ST', goals: 2, assists: 1 },
  ],
  career: { seasons: 2, goals: 3, assists: 1 },
};

beforeEach(() => {
  globalThis.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ success: true, data: player }) }));
});
afterEach(cleanup);
const show = (ui) => render(<MemoryRouter>{ui}</MemoryRouter>);

describe('the opened player', () => {
  const one = { ...player, attributes: { stats: { Pace: { total: 81 } }, bio: { preferredFoot: 'Left' } }, seasons: [player.seasons[0]], career: { seasons: 1, goals: 1, assists: 0 } };
  const answer = (data) => { globalThis.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ success: true, data }) })); };

  it('shows the preferred foot, all six attributes and the career, even after one season', async () => {
    answer(one);
    show(<PlayerProfile playerId="p1" />);
    const history = await screen.findByRole('region', { name: 'Season history' });
    expect(history.textContent).toContain('Career (1 season)');
    expect(screen.getByText('Preferred foot').nextSibling.textContent).toBe('Left');
    const stats = within(screen.getByRole('list', { name: 'Attributes' })).getAllByRole('listitem').map((li) => li.textContent);
    expect(stats).toEqual(['Pace81', 'Shooting—', 'Passing—', 'Dribbling—', 'Defending—', 'Physicality—']);
  });

  it('says what is not set rather than leaving it out', async () => {
    answer({ ...one, attributes: {} });
    show(<PlayerProfile playerId="p1" />);
    await screen.findByRole('region', { name: 'Season history' });
    expect(screen.getByText('Preferred foot').nextSibling.textContent).toBe('Not set');
    expect(screen.getByRole('heading', { name: 'Play style' }).nextSibling.textContent).toBe('Not set');
  });

  it('sets the details out under headed sections, like a player page', async () => {
    answer(one);
    show(<PlayerProfile playerId="p1" />);
    await screen.findByRole('region', { name: 'Season history' });
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Core attributes', 'Play style', 'Season history']);
    expect(screen.getByText('Position').nextSibling.textContent).toBe('CF');
  });

  it('shows the card large when the stage is for one player in full', () => {
    const view = render(<PlayerStage wide player={player} label="Close Ada" onClose={() => {}}><p>more</p></PlayerStage>);
    expect(view.container.querySelector('button [data-card]').className).toContain('laptop:w-[280px]');
    // One compact block, not the width of the page: the card beside the player on every screen.
    expect(view.container.firstChild.className).toContain('max-w-[960px]');
    expect(view.container.firstChild.className).toContain('grid-cols-[auto_minmax(0,1fr)]');
  });

  it('keeps every history column on a phone', () => {
    const view = show(<SeasonHistory player={player} />);
    expect(view.container.querySelector('th.hidden, td.hidden')).toBeNull();
  });
});

describe('player season history', () => {
  it('asks for the season being browsed', async () => {
    show(<PlayerProfile playerId="p1" />);
    await screen.findByRole('region', { name: 'Season history' });
    expect(globalThis.fetch.mock.calls[0][0]).toMatch(/\/players\/p1\?season_id=s-2027$/);
    expect(globalThis.fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer test-session');
  });

  it('shows one line per season and a career line that adds them up', () => {
    show(<SeasonHistory player={player} />);
    const table = within(screen.getByRole('region', { name: 'Season history' }));
    const rows = table.getAllByRole('row').map((r) => r.textContent);
    expect(rows[1]).toBe('Freshers 2027Gamma10CF10');
    expect(rows[2]).toBe('WSL 2026Alpha9ST21');
    expect(rows[3]).toBe('Career (2 seasons)31');
    expect(table.getByRole('link', { name: 'Alpha' }).getAttribute('href')).toBe('/wsl/2026/teams/t1');
    expect(table.getByRole('link', { name: 'Gamma' }).getAttribute('href')).toBe('/freshers/2027/teams/t3');
  });

  it('says so when the player has not played a season', () => {
    show(<SeasonHistory player={{ ...player, seasons: [], career: { seasons: 0, goals: 0, assists: 0 } }} />);
    expect(screen.getByText(/no seasons played yet/i)).toBeTruthy();
  });
});
