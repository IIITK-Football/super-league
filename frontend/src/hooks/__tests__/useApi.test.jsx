// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchApi, useApi } from '../useApi';
import { holdFor } from '../requestTiming';
import { forgetPages } from '../pageCache';

const auth = vi.hoisted(() => ({ session: null, refreshed: null, signOut: null }));
vi.mock('../../lib/supabase', () => ({ supabase: { auth: {
  getSession: async () => ({ data: { session: auth.session } }),
  refreshSession: async () => (auth.refreshed ? { data: { session: auth.refreshed }, error: null } : { data: { session: null }, error: new Error('Invalid Refresh Token') }),
  signOut: (...args) => auth.signOut(...args),
} } }));
vi.mock('../../context/LeagueContext', () => ({ useLeague: () => ({ seasonScope: { ready: true } }), scopeQuery: () => '' }));
vi.mock('../../lib/api', () => ({ API_BASE_URL: '/api' }));

afterEach(() => { cleanup(); forgetPages(); vi.unstubAllGlobals(); vi.restoreAllMocks(); Object.assign(auth, { session: null, refreshed: null, signOut: null }); });

const answer = (ok, body, status = ok ? 200 : 500) => vi.fn(async () => ({ ok, status, json: async () => body }));
const load = async (fetch) => {
  vi.stubGlobal('fetch', fetch);
  const view = renderHook(() => useApi('/schedule'));
  await waitFor(() => expect(view.result.current.loading).toBe(false));
  return view;
};

it('returns the data without a failure', async () => {
  const { result } = await load(answer(true, { success: true, matches: [] }));
  expect(result.current).toMatchObject({ data: { success: true, matches: [] }, failure: null });
});

it.each([
  ['a non-2xx answer', answer(false, { message: 'Not allowed' }, 403), 'Not allowed'],
  ['a body that reports failure', answer(true, { success: false }), 'API Request Failed: 200'],
])('reports %s and still sets the data', async (_, fetch, message) => {
  const { result } = await load(fetch);
  expect(result.current.failure.message).toBe(message);
  expect(result.current.data).toBeTruthy();
});

it('reports a network failure and clears it after a successful retry', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const fetch = vi.fn().mockRejectedValueOnce(new Error('offline')).mockImplementation(answer(true, { success: true }));
  const { result } = await load(fetch);
  expect(result.current.failure.message).toBe('offline');
  await result.current.refetch();
  await waitFor(() => expect(result.current.failure).toBeNull());
});

it('shows the last answer at once on the next visit, then reads it again', async () => {
  await load(answer(true, { success: true, matches: [1] }));
  cleanup();
  const fetch = answer(true, { success: true, matches: [2] });
  vi.stubGlobal('fetch', fetch);
  const view = renderHook(() => useApi('/schedule'));
  expect(view.result.current).toMatchObject({ loading: false, data: { matches: [1] } });
  await waitFor(() => expect(view.result.current.data.matches).toEqual([2]));
});

it('holds an answer only when its loading shape was drawn, until that shape has shown for 400 ms', () => {
  // The shape is drawn at 300 ms: an answer before then is never held, one at 350 ms waits until 700 ms.
  expect(holdFor(120)).toBe(0);
  expect(holdFor(300)).toBe(0);
  expect(holdFor(350)).toBe(350);
  expect(holdFor(690)).toBe(10);
  expect(holdFor(900)).toBe(0);
});

describe('fetchApi', () => {
  it('sends JSON with its content type by default', async () => {
    const fetch = answer(true, { success: true });
    vi.stubGlobal('fetch', fetch);
    await fetchApi('/thing', { method: 'POST', body: JSON.stringify({ a: 1 }) });
    expect(fetch.mock.calls[0][1].headers['Content-Type']).toBe('application/json');
  });

  it('leaves the content type to the browser for a file upload, so the multipart boundary is kept', async () => {
    const fetch = answer(true, { success: true });
    vi.stubGlobal('fetch', fetch);
    const body = new FormData();
    body.set('logo', new File([new Uint8Array([1])], 'logo.png', { type: 'image/png' }));
    await fetchApi('/thing', { method: 'POST', body });
    expect(fetch.mock.calls[0][1].headers['Content-Type']).toBeUndefined();
    expect(fetch.mock.calls[0][1].body).toBe(body);
  });

  it('reports the server\'s message, whether it names it message or error', async () => {
    vi.stubGlobal('fetch', answer(false, { error: 'A division logo must be a PNG image.' }, 400));
    await expect(fetchApi('/thing')).rejects.toThrow('A division logo must be a PNG image.');
    vi.stubGlobal('fetch', answer(false, { message: 'Not allowed' }, 403));
    await expect(fetchApi('/thing')).rejects.toThrow('Not allowed');
  });
});

describe('an API that no longer accepts the session', () => {
  const statusAnswer = (status) => ({ ok: status < 300, status, json: async () => (status < 300 ? { success: true } : { message: 'Unauthorized.' }) });

  it('refreshes the session once and retries with the new token', async () => {
    auth.session = { access_token: 'old' };
    auth.refreshed = { access_token: 'new' };
    auth.signOut = vi.fn();
    const fetch = vi.fn().mockResolvedValueOnce(statusAnswer(401)).mockResolvedValueOnce(statusAnswer(200));
    vi.stubGlobal('fetch', fetch);
    await expect(fetchApi('/admin/home', { method: 'PUT', body: '{}' })).resolves.toEqual({ success: true });
    expect(fetch.mock.calls.map(([, init]) => init.headers.Authorization)).toEqual(['Bearer old', 'Bearer new']);
    expect(fetch.mock.calls[1][1]).toMatchObject({ method: 'PUT', body: '{}' });
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('signs this browser out when the session has ended, and reports the refusal', async () => {
    auth.session = { access_token: 'revoked' };
    auth.signOut = vi.fn(async () => ({}));
    const fetch = vi.fn(async () => statusAnswer(401));
    vi.stubGlobal('fetch', fetch);
    await expect(fetchApi('/admin/home')).rejects.toMatchObject({ status: 401 });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it('does the same for reads through useApi', async () => {
    auth.session = { access_token: 'old' };
    auth.refreshed = { access_token: 'new' };
    const fetch = vi.fn().mockResolvedValueOnce(statusAnswer(401)).mockResolvedValueOnce(statusAnswer(200));
    const { result } = await load(fetch);
    expect(result.current.failure).toBeNull();
    expect(fetch.mock.calls[1][1].headers.Authorization).toBe('Bearer new');
  });

  it('never refreshes for a visitor without a session', async () => {
    auth.signOut = vi.fn();
    const fetch = vi.fn(async () => statusAnswer(401));
    vi.stubGlobal('fetch', fetch);
    await expect(fetchApi('/admin/home')).rejects.toMatchObject({ status: 401 });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(auth.signOut).not.toHaveBeenCalled();
  });
});
