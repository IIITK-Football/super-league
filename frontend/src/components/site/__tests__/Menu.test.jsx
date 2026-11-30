// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';

const auth = { user: null, profile: null, roles: [] };
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../../../context/LeagueContext', () => ({ useLeague: () => ({ seasonScope: { division: 'wsl', sections: [] } }) }));
vi.mock('../../../hooks/useDivisions', () => ({ useDivisions: () => ({ divisions: [] }) }));
vi.mock('../../../lib/supabase', () => ({ supabase: { rpc: async () => ({ data: null }) } }));
vi.mock('../../ui/Sheet', () => ({ Sheet: ({ id, children }) => <div data-testid={id}>{children}</div>, sheetLink: '' }));

const { useSiteHeader } = await import('../useSiteHeader');

function Page() { return useSiteHeader().sheets; }
const menu = () => {
  render(<MemoryRouter><Page /></MemoryRouter>);
  return within(screen.getByTestId('sl-sheet-menu'));
};
const workspaces = (view) => {
  const nav = view.queryByRole('navigation', { name: 'Your workspaces' });
  return nav ? within(nav).getAllByRole('link').map((a) => a.textContent) : [];
};

afterEach(cleanup);

it('lists in the menu the workspaces the account\'s roles open, and no others', () => {
  Object.assign(auth, { user: { id: 'u' }, roles: ['dictator'] });
  expect(workspaces(menu())).toEqual(['Dictator dashboard', 'Team builder', 'Newsroom']);
  cleanup();
  auth.roles = ['scorer'];
  expect(workspaces(menu())).toEqual(['Scorer workspace']);
});

it('offers a signed-in account its player card, and a visitor none', () => {
  Object.assign(auth, { user: { id: 'u' }, roles: [] });
  menu();
  expect(within(screen.getByTestId('sl-sheet-account')).getByRole('link', { name: 'Player card' }).getAttribute('href')).toBe('/profile#player-card');
  cleanup();
  auth.user = null;
  menu();
  expect(screen.queryByRole('link', { name: 'Player card' })).toBeNull();
});

it('lists none for a normal user or a visitor', () => {
  Object.assign(auth, { user: { id: 'u' }, roles: [] });
  expect(workspaces(menu())).toEqual([]);
  cleanup();
  Object.assign(auth, { user: null, roles: ['dictator'] });
  expect(workspaces(menu())).toEqual([]);
});
