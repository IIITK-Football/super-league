// @vitest-environment jsdom
// Group: auth-identity. One Tap alone on the home page: only for a signed-out visitor, only with a client id; a token signs
// in through the same Supabase route as the sign-in page, and a refused account is sent to /login, which says why.
import { cleanup, render, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SIGNIN_REFUSED_MESSAGE } from '../../lib/authRules';

const auth = { user: null, loading: false, signInWithGoogleToken: vi.fn() };
vi.mock('../../context/AuthContext', () => ({ useAuth: () => auth }));
import { OneTapPrompt } from '../OneTapPrompt';

let google;
const Where = () => <p data-testid="where">{useLocation().pathname + useLocation().search}</p>;
const mount = () => render(<MemoryRouter initialEntries={['/']}><OneTapPrompt /><Routes><Route path="*" element={<Where />} /></Routes></MemoryRouter>);

beforeEach(() => {
  google = { initialize: vi.fn(), prompt: vi.fn(), cancel: vi.fn(), renderButton: vi.fn() };
  window.google = { accounts: { id: google } };
  Object.assign(auth, { user: null, loading: false });
  auth.signInWithGoogleToken = vi.fn().mockResolvedValue({ error: null });
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); delete window.google; });

it('does nothing without a client id', async () => {
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '');
  mount();
  await new Promise((r) => setTimeout(r, 20));
  expect(google.initialize).not.toHaveBeenCalled();
});

it('does nothing for a signed-in visitor', async () => {
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'client.apps.googleusercontent.com');
  auth.user = { id: 'u1' };
  mount();
  await new Promise((r) => setTimeout(r, 20));
  expect(google.initialize).not.toHaveBeenCalled();
});

it('asks Google for One Tap, with the college hint and no button, and signs in with the token and plain nonce', async () => {
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'client.apps.googleusercontent.com');
  mount();
  await waitFor(() => expect(google.prompt).toHaveBeenCalledTimes(1));
  const config = google.initialize.mock.calls[0][0];
  expect(config.hd).toBe('iiitkottayam.ac.in');
  expect(google.renderButton).not.toHaveBeenCalled();
  await config.callback({ credential: 'id-token' });
  expect(auth.signInWithGoogleToken).toHaveBeenCalledWith('id-token', expect.stringMatching(/^[0-9a-f]{32}$/));
});

it('sends a refused account to the sign-in page, which says why', async () => {
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'client.apps.googleusercontent.com');
  auth.signInWithGoogleToken = vi.fn().mockResolvedValue({ error: SIGNIN_REFUSED_MESSAGE });
  const view = mount();
  await waitFor(() => expect(google.prompt).toHaveBeenCalled());
  await google.initialize.mock.calls[0][0].callback({ credential: 'id-token' });
  await waitFor(() => expect(view.getByTestId('where').textContent).toBe('/login?error_description=access+denied'));
});
