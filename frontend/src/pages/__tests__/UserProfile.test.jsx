// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';

const auth = { user: { id: 'u', email: 'ada@example.test' }, profile: { nickname: 'Ada' }, roles: ['scorer'], signOut: vi.fn() };
vi.mock('../../context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../../context/LeagueContext', () => ({ useLeague: () => ({ seasonScope: { division: 'wsl', season: { slug: '2026' }, sections: [{ key: 'fantasy', label: 'Fantasy', enabled: true, navVisible: true, order: 1 }] } }) }));
vi.mock('../../hooks/useApi', () => ({ useApi: () => ({ data: null, loading: false }) }));
vi.mock('../../hooks/useDivisions', () => ({ useDivisions: () => ({ divisions: [] }) }));
const query = { select: () => query, eq: () => Promise.resolve({ data: [] }) };
const openWindows = vi.fn().mockResolvedValue({ data: [
  { division_slug: 'wsl', division_name: 'Women’s League', season_slug: '2027', season_name: 'Winter 2027', closes_at: '2030-01-01T13:00:00Z' },
  { division_slug: 'hl', division_name: 'Harbor League', season_slug: '2028', season_name: 'Summer 2028', closes_at: '2030-01-02T13:00:00Z' },
] });
vi.mock('../../lib/supabase', () => ({ supabase: { from: () => query, rpc: (...args) => openWindows(...args) } }));
vi.mock('../../components/players/MyPlayerCard', () => ({ default: () => <p>card editor</p> }));
vi.mock('../registration/MyRegistrations', () => ({ MyRegistrations: () => <p>registration history</p> }));
vi.mock('../../components/PasswordSettings', () => ({ PasswordSettings: () => <p>password form</p> }));
const { UserProfile } = await import('../UserProfile');

afterEach(cleanup);
const open = (at) => render(<MemoryRouter initialEntries={[at]}><UserProfile /></MemoryRouter>);
const shown = (text) => !screen.getByText(text).closest('[hidden]');

it('opens on the card editor from the account cell, with everything else a pill away', () => {
  open('/profile#player-card');
  expect(screen.getByRole('tab', { name: 'Player card' }).getAttribute('aria-selected')).toBe('true');
  expect(shown('card editor')).toBe(true);
  expect(shown('Your details')).toBe(false);
  fireEvent.click(screen.getByRole('tab', { name: 'Password' }));
  expect(shown('password form')).toBe(true);
  expect(shown('card editor')).toBe(false);
  expect(screen.getByRole('link', { name: 'Fantasy' }).getAttribute('href')).toBe('/wsl/2026/fantasy');
  expect(screen.getByRole('link', { name: 'Scorer workspace' }).getAttribute('href')).toBe('/workspaces/scorer/live');
  expect(screen.getByRole('button', { name: 'Log out' })).toBeTruthy();
});

it('opens on the details otherwise', () => {
  open('/profile');
  expect(screen.getByRole('tab', { name: 'Details' }).getAttribute('aria-selected')).toBe('true');
  expect(shown('Your details')).toBe(true);
});

it('shows registration history and open windows in their own pill', async () => {
  open('/profile#registrations');
  expect(screen.getByRole('tab', { name: 'Registrations' }).getAttribute('aria-selected')).toBe('true');
  expect(shown('registration history')).toBe(true);
  expect((await screen.findByRole('link', { name: /Women’s League.*Winter 2027/ })).getAttribute('href')).toBe('/wsl/2027/registration');
  expect(screen.getByRole('link', { name: /Harbor League.*Summer 2028/ }).getAttribute('href')).toBe('/hl/2028/registration');
  expect(openWindows).toHaveBeenCalledWith('open_registrations');
  fireEvent.click(screen.getByRole('tab', { name: 'Details' }));
  expect(shown('registration history')).toBe(false);
  expect(shown('Your details')).toBe(true);
});

it('explains when no public registrations are open', async () => {
  openWindows.mockResolvedValueOnce({ data: [] });
  open('/profile#registrations');
  expect(await screen.findByText('No registrations are open right now.')).toBeTruthy();
});
