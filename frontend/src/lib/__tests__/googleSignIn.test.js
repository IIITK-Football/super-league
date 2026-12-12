// @vitest-environment jsdom
// Group: auth-identity. Google's account hint follows Sign-in access: the one domain the Worker names is passed to Google;
// no domain (a * pattern such as *.ac.in, several domains, a guest) or no answer means no hint at all.
import { afterEach, expect, it, vi } from 'vitest';

const load = async (answer) => {
  vi.resetModules();
  vi.stubGlobal('fetch', vi.fn(answer));
  return import('../googleSignIn');
};
afterEach(() => { vi.unstubAllGlobals(); });

it('passes the one allowed domain to Google, read once', async () => {
  const { googleHintDomain, hintOption } = await load(async () => new Response(JSON.stringify({ success: true, data: { domain: 'iiitkottayam.ac.in' } })));
  expect(await googleHintDomain()).toBe('iiitkottayam.ac.in');
  expect(await googleHintDomain()).toBe('iiitkottayam.ac.in');
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(String(fetch.mock.calls[0][0])).toMatch(/\/signin-hint$/);
  expect(hintOption('iiitkottayam.ac.in')).toEqual({ hd: 'iiitkottayam.ac.in' });
});

it('gives Google no hint when the allowlist has a pattern or several entries', async () => {
  const { googleHintDomain, hintOption } = await load(async () => new Response(JSON.stringify({ success: true, data: { domain: null } })));
  expect(await googleHintDomain()).toBeNull();
  expect(hintOption(null)).toEqual({});
});

it('gives no hint when the Worker cannot be reached', async () => {
  const { googleHintDomain } = await load(async () => { throw new Error('offline'); });
  expect(await googleHintDomain()).toBeNull();
});

it('remembers only the domain of the account that signed in, and nothing malformed', async () => {
  const { rememberDomain, rememberedDomain } = await load(async () => new Response('{}'));
  localStorage.removeItem('sl.google.domain');
  expect(rememberedDomain()).toBeNull();
  rememberDomain('Student@IITM.ac.in');
  expect(localStorage.getItem('sl.google.domain')).toBe('iitm.ac.in');
  expect(rememberedDomain()).toBe('iitm.ac.in');
  rememberDomain('not-an-email');
  rememberDomain(null);
  expect(rememberedDomain()).toBe('iitm.ac.in');
  localStorage.setItem('sl.google.domain', 'bad domain');
  expect(rememberedDomain()).toBeNull();
  localStorage.removeItem('sl.google.domain');
});
