import { afterEach, describe, expect, it, vi } from 'vitest';
import { forgetPages, keep, recall } from '../pageCache';

afterEach(() => { forgetPages(); vi.useRealTimers(); });

describe('pageCache', () => {
  it('keeps public lists for a minute, and nothing else', () => {
    vi.useFakeTimers();
    keep('/standings?division=a', 1);
    keep('/admin/matches', 2);
    keep('/profile', 3);
    expect([recall('/standings?division=a'), recall('/admin/matches'), recall('/profile'), recall(null)]).toEqual([1, null, null, null]);
    vi.advanceTimersByTime(60_001);
    expect(recall('/standings?division=a')).toBeNull();
  });

  it('is emptied by a write or an account change', () => {
    keep('/teams', 1);
    forgetPages();
    expect(recall('/teams')).toBeNull();
  });
});
