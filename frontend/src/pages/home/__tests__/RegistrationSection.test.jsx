// @vitest-environment jsdom
// Group: frontend. The home page invites to register only while the season's window is open, and greets an account
// already registered with the way back to its registration instead.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const state = vi.hoisted(() => ({ user: null, window: null, status: null, asked: [] }));
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ user: state.user }) }));
vi.mock('../../../hooks/useApi', () => ({
  useApi: (endpoint) => {
    if (endpoint) state.asked.push(endpoint);
    if (endpoint === '/registration') return { loading: false, data: state.window ? { data: { window: state.window } } : null };
    if (endpoint === '/registration/me') return { loading: false, data: { data: { application: state.status ? { status: state.status } : null } } };
    return { loading: false, data: null };
  },
}));
import { RegistrationSection } from '../sections/RegistrationSection';

const inDays = (days) => new Date(Date.now() + days * 86400000).toISOString();
const show = () => render(<MemoryRouter><RegistrationSection href="/harbor-league/2026/registration" /></MemoryRouter>);

beforeEach(() => { Object.assign(state, { user: null, window: null, status: null, asked: [] }); });
afterEach(cleanup);

it('invites a visitor while registration is open, with the time left and the link', () => {
  state.window = { phase: 'open', opens_at: inDays(-1), closes_at: inDays(3) };
  show();
  expect(screen.getByRole('heading', { name: 'Registration is open' })).toBeTruthy();
  expect(screen.getByRole('status').getAttribute('aria-label')).toMatch(/^Closes in 2 days|^Closes in 3 days/);
  expect(screen.getByRole('link', { name: /Register/ }).getAttribute('href')).toBe('/harbor-league/2026/registration');
  expect(state.asked).not.toContain('/registration/me');
});

it('shows nothing before it opens or after it closes', () => {
  for (const phase of ['upcoming', 'closed', 'unset']) {
    state.window = { phase, opens_at: inDays(2), closes_at: inDays(5) };
    const { container } = show();
    expect(container.textContent).toBe('');
    cleanup();
  }
});

it('greets an account already registered', () => {
  state.window = { phase: 'open', opens_at: inDays(-1), closes_at: inDays(3) };
  state.user = { id: 'u1' };
  state.status = 'confirmed';
  show();
  expect(screen.getByRole('heading', { name: 'You’re registered' })).toBeTruthy();
  expect(screen.getByRole('link', { name: /Your registration/ })).toBeTruthy();
});
