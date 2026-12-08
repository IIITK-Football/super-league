// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useLiveRead } from '../useLiveRead';

beforeEach(() => { vi.useFakeTimers(); vi.spyOn(document, 'hidden', 'get').mockReturnValue(false); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });
const tick = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));
const event = (target, name) => act(async () => { target.dispatchEvent(new Event(name)); });

it('keeps a snapshot while a failed read backs off, then clears stale status after recovery', async () => {
  const read = vi.fn().mockResolvedValueOnce({ score: 0 })
    .mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue({ score: 1 });
  const { result } = renderHook(() => useLiveRead('season', read));
  await tick(0);
  expect(result.current.data).toEqual({ score: 0 });
  await tick(15_000);
  expect(result.current).toMatchObject({ data: { score: 0 }, staleSince: '15s ago', loading: false });
  await tick(15_000);
  expect(read).toHaveBeenCalledTimes(3);
  await tick(29_999);
  expect(read).toHaveBeenCalledTimes(3);
  await tick(1);
  expect(read).toHaveBeenCalledTimes(4);
  await tick(59_999);
  expect(read).toHaveBeenCalledTimes(4);
  await tick(1);
  expect(result.current).toMatchObject({ data: { score: 1 }, staleSince: null, failure: null });
  await tick(15_000);
  expect(read).toHaveBeenCalledTimes(6);
});

it('pauses polling while hidden and rereads immediately on return, focus and reconnect', async () => {
  const read = vi.fn().mockResolvedValue({ score: 0 });
  const hidden = vi.mocked(Object.getOwnPropertyDescriptor(document, 'hidden').get);
  renderHook(() => useLiveRead('season', read));
  await tick(0);
  hidden.mockReturnValue(true);
  await event(document, 'visibilitychange');
  await tick(60_000);
  await event(window, 'focus');
  expect(read).toHaveBeenCalledTimes(1);
  hidden.mockReturnValue(false);
  await event(document, 'visibilitychange');
  expect(read).toHaveBeenCalledTimes(2);
  await event(window, 'focus');
  await event(window, 'online');
  expect(read).toHaveBeenCalledTimes(4);
});

it('retains visible data during a read and ignores an old response after the scope changes', async () => {
  let finishOld;
  const read = vi.fn().mockResolvedValueOnce({ score: 0 })
    .mockImplementationOnce(() => new Promise((resolve) => { finishOld = resolve; }))
    .mockResolvedValue({ score: 5 });
  const { result, rerender } = renderHook(({ key }) => useLiveRead(key, read), { initialProps: { key: 'old' } });
  await tick(0);
  await tick(15_000);
  expect(result.current).toMatchObject({ data: { score: 0 }, refreshing: true });
  rerender({ key: 'new' });
  await tick(0);
  await act(async () => { finishOld({ score: 1 }); });
  expect(result.current).toMatchObject({ data: { score: 5 }, refreshing: false });
  expect(read.mock.calls[1][0].aborted).toBe(true);
});
