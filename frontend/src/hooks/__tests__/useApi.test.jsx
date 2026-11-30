// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useApi } from '../useApi';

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
