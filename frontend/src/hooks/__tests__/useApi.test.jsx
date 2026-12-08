// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchApi, useApi } from '../useApi';
import { holdFor } from '../requestTiming';

vi.mock('../../lib/supabase', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: null } }) } } }));
vi.mock('../../context/LeagueContext', () => ({ useLeague: () => ({ seasonScope: { ready: true } }), scopeQuery: () => '' }));
vi.mock('../../lib/api', () => ({ API_BASE_URL: '/api' }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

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
