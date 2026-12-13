import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const { fetchApi } = vi.hoisted(() => ({ fetchApi: vi.fn() }));
vi.mock('../../hooks/useApi', () => ({ fetchApi }));

import { clearShareMetaCache, keptShareMeta, shareMeta, tabTitle } from '../share';

beforeEach(() => {
  clearShareMetaCache();
  fetchApi.mockReset();
  fetchApi.mockImplementation(async () => ({ data: { title: 'A title' } }));
});
afterEach(() => vi.useRealTimers());

test('the tab title is asked once for identical pages, together or within a minute', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  expect(await Promise.all([tabTitle('/harbor/2026'), tabTitle('/harbor/2026')])).toEqual(['A title', 'A title']);
  vi.advanceTimersByTime(59_000);
  await tabTitle('/harbor/2026');
  expect(fetchApi).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(2_000);
  await tabTitle('/harbor/2026');
  expect(fetchApi).toHaveBeenCalledTimes(2);
  await tabTitle('/harbor/2025');
  expect(fetchApi).toHaveBeenCalledTimes(3);
});

test('a failed answer is not kept', async () => {
  fetchApi.mockRejectedValueOnce(new Error('offline'));
  expect(await tabTitle('/harbor/2026')).toBeNull();
  expect(await tabTitle('/harbor/2026')).toBe('A title');
});

test('an invite is never kept', async () => {
  await keptShareMeta('join', { token: 'secret' });
  await keptShareMeta('join', { token: 'secret' });
  expect(fetchApi).toHaveBeenCalledTimes(2);
});

test('the share editor always gets a fresh answer', async () => {
  await tabTitle('/harbor/2026');
  await shareMeta('season', { division: 'harbor', season: '2026' });
  await shareMeta('season', { division: 'harbor', season: '2026' });
  expect(fetchApi).toHaveBeenCalledTimes(3);
});
