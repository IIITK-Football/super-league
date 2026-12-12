// @vitest-environment jsdom
// Group: auth-identity. The "Continue with Google" button never narrows to the domain remembered on this device, so on
// a shared phone or lab computer someone else can still pick their own account; it follows only the allowlist's hint.
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

let google;
beforeEach(() => {
  google = { initialize: vi.fn(), prompt: vi.fn(), cancel: vi.fn(), renderButton: vi.fn() };
  window.google = { accounts: { id: google } };
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'client.apps.googleusercontent.com');
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); delete window.google; localStorage.removeItem('sl.google.domain'); });

const start = async (domain) => {
  vi.resetModules();
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true, data: { domain } }))));
  const { GoogleSignIn } = await import('../GoogleSignIn');
  render(<GoogleSignIn onToken={() => {}} />);
  await waitFor(() => expect(google.initialize).toHaveBeenCalled());
  return google.initialize.mock.calls[0][0];
};

it('ignores the remembered domain when the allowlist gives no hint', async () => {
  localStorage.setItem('sl.google.domain', 'iitm.ac.in');
  expect((await start(null)).hd).toBeUndefined();
});

it('uses the allowlist hint when there is one', async () => {
  localStorage.setItem('sl.google.domain', 'iitm.ac.in');
  expect((await start('iiitkottayam.ac.in')).hd).toBe('iiitkottayam.ac.in');
});
