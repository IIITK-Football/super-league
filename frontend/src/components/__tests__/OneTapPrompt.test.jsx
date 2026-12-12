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
const mount = (props = {}) => render(<MemoryRouter initialEntries={['/']}><OneTapPrompt {...props} /><Routes><Route path="*" element={<Where />} /></Routes></MemoryRouter>);

beforeEach(() => {
  // Sign-in access is one plain domain, so the Worker names it as Google's hint.
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true, data: { domain: 'iiitkottayam.ac.in' } }))));
  google = { initialize: vi.fn(), prompt: vi.fn(), cancel: vi.fn(), renderButton: vi.fn() };
  window.google = { accounts: { id: google } };
  Object.assign(auth, { user: null, loading: false });
  auth.signInWithGoogleToken = vi.fn().mockResolvedValue({ error: null });
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); delete window.google; });

it('does nothing without a client id', async () => {
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '');
  mount();
  await new Promise((r) => setTimeout(r, 20));
  expect(google.initialize).not.toHaveBeenCalled();
});

it('waits for the bottom of the page when asked, then asks once', async () => {
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'client.apps.googleusercontent.com');
  const root = document.documentElement;
  Object.defineProperty(root, 'scrollHeight', { configurable: true, value: 3000 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
  Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
  mount({ afterScrollEnd: true });
  await new Promise((r) => setTimeout(r, 20));
  expect(google.initialize).not.toHaveBeenCalled();
  Object.defineProperty(window, 'scrollY', { configurable: true, value: 1500 });
  window.dispatchEvent(new Event('scroll'));
  await new Promise((r) => setTimeout(r, 20));
  expect(google.initialize).not.toHaveBeenCalled();
  Object.defineProperty(window, 'scrollY', { configurable: true, value: 2200 });
  window.dispatchEvent(new Event('scroll'));
  await waitFor(() => expect(google.prompt).toHaveBeenCalledTimes(1));
  Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
  window.dispatchEvent(new Event('scroll'));
  await new Promise((r) => setTimeout(r, 20));
  expect(google.prompt).toHaveBeenCalledTimes(1);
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

// With a * pattern such as *.ac.in the allowlist gives no hint: One Tap then offers the college domain that last signed in
// on this device, or every account on a first visit.
const freshOneTap = async (remembered) => {
  vi.resetModules();
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true, data: { domain: null } }))));
  if (remembered) localStorage.setItem('sl.google.domain', remembered); else localStorage.removeItem('sl.google.domain');
  const { OneTapPrompt: Fresh } = await import('../OneTapPrompt');
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'client.apps.googleusercontent.com');
  render(<MemoryRouter initialEntries={['/']}><Fresh /></MemoryRouter>);
  await waitFor(() => expect(google.prompt).toHaveBeenCalledTimes(1));
  localStorage.removeItem('sl.google.domain');
  return google.initialize.mock.calls[0][0];
};

it('without an allowlist hint, offers the college domain last signed in on this device', async () => {
  expect((await freshOneTap('iitm.ac.in')).hd).toBe('iitm.ac.in');
});

it('without an allowlist hint or a remembered domain, offers every account', async () => {
  expect((await freshOneTap(null)).hd).toBeUndefined();
});

it('sends a refused account to the sign-in page, which says why', async () => {
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'client.apps.googleusercontent.com');
  auth.signInWithGoogleToken = vi.fn().mockResolvedValue({ error: SIGNIN_REFUSED_MESSAGE });
  const view = mount();
  await waitFor(() => expect(google.prompt).toHaveBeenCalled());
  await google.initialize.mock.calls[0][0].callback({ credential: 'id-token' });
  await waitFor(() => expect(view.getByTestId('where').textContent).toBe('/login?error_description=access+denied'));
});
