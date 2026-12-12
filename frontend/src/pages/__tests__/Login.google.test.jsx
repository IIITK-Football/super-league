// @vitest-environment jsdom
// Group: auth-identity. Google's button and One Tap on the sign-in page: nothing changes without a client id; with one,
// the official button replaces the redirect button, a token signs in with its nonce, a refused account is told why, and
// a Google that cannot start here falls back to the redirect button.
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createAuthApi } from '../../lib/authApi';
import { SIGNIN_REFUSED_MESSAGE } from '../../lib/authRules';

const state = { api: null };
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ ...state.api, user: null, roles: null, loading: false }) }));
import { Login } from '../Login';

let google;
function install() {
  google = { initialize: vi.fn(), renderButton: vi.fn(), prompt: vi.fn(), cancel: vi.fn() };
  window.google = { accounts: { id: google } };
}
function mount(signInWithIdToken = vi.fn().mockResolvedValue({ data: {}, error: null })) {
  const sb = { auth: { signInWithIdToken, signInWithOAuth: vi.fn().mockResolvedValue({ data: {}, error: null }) } };
  state.api = createAuthApi(sb, { origin: 'http://127.0.0.1:5173' });
  render(<MemoryRouter initialEntries={['/login']}><Login /></MemoryRouter>);
  return sb;
}

// Sign-in access is one plain domain, so the Worker names it as Google's hint.
beforeEach(() => { delete window.google; vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true, data: { domain: 'iiitkottayam.ac.in' } })))); });
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); delete window.google; });

it('shows only the redirect button, and loads nothing from Google, when no client id is configured', () => {
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '');
  install();
  mount();
  expect(screen.getByRole('button', { name: /Continue with Google/ })).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Terms' }).getAttribute('href')).toBe('/terms');
  expect(screen.getByRole('link', { name: 'Privacy policy' }).getAttribute('href')).toBe('/privacy');
  expect(google.initialize).not.toHaveBeenCalled();
  expect(document.querySelector('script[src*="accounts.google.com"]')).toBeNull();
});

it('with a client id, starts Google with the college hint and a hashed nonce, and replaces the redirect button', async () => {
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'abc.apps.googleusercontent.com');
  install();
  mount();
  await waitFor(() => expect(google.initialize).toHaveBeenCalled());
  const options = google.initialize.mock.calls[0][0];
  expect(options).toMatchObject({ client_id: 'abc.apps.googleusercontent.com', hd: 'iiitkottayam.ac.in', auto_select: false });
  expect(options.nonce).toMatch(/^[0-9a-f]{64}$/);
  expect(google.renderButton).toHaveBeenCalled();
  expect(google.prompt).toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: /Continue with Google/ })).toBeNull();
});

it('signs in with the token and the plain nonce, and says why a refused account is refused', async () => {
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'abc.apps.googleusercontent.com');
  install();
  const sb = mount(vi.fn().mockResolvedValue({ data: {}, error: { message: 'Database error saving new user' } }));
  await waitFor(() => expect(google.initialize).toHaveBeenCalled());
  google.initialize.mock.calls[0][0].callback({ credential: 'the-token' });
  await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(SIGNIN_REFUSED_MESSAGE));
  const call = sb.auth.signInWithIdToken.mock.calls[0][0];
  expect(call).toMatchObject({ provider: 'google', token: 'the-token' });
  expect(call.nonce).toMatch(/^[0-9a-f]{32}$/);
});

it('falls back to the redirect button when Google cannot start here', async () => {
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'abc.apps.googleusercontent.com');
  install();
  google.initialize.mockImplementation(() => { throw new Error('origin not allowed'); });
  mount();
  expect(await screen.findByRole('button', { name: /Continue with Google/ })).toBeTruthy();
});
