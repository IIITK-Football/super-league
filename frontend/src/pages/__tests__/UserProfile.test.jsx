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
vi.mock('../../lib/supabase', () => ({ supabase: { from: () => query } }));
vi.mock('../../components/players/MyPlayerCard', () => ({ default: () => <p>card editor</p> }));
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
