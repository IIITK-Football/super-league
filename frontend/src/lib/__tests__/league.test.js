import { afterEach, describe, expect, it, vi } from 'vitest';
import { forgetLeague, loadLeague } from '../league';

const frame = { record: { id: 'd', slug: 'ridge' }, seasons: [], sectionTypes: [] };
const answer = (data) => ({ ok: true, json: async () => ({ success: true, data }) });

afterEach(() => { forgetLeague(); vi.unstubAllGlobals(); });

describe('loadLeague', () => {
  it('asks once for everyone who asks together, and the first division also serves its name', async () => {
    const fetch = vi.fn(async () => answer(frame));
    vi.stubGlobal('fetch', fetch);
    const [a, b] = await Promise.all([loadLeague(), loadLeague()]);
    expect(a).toEqual(frame);
    expect(b).toBe(a);
    expect(await loadLeague('ridge')).toBe(a);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('answers null when the API cannot, and asks again next time', async () => {
    const fetch = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ ok: true, json: async () => ({ success: true, data: [] }) })
      .mockResolvedValueOnce(answer(frame));
    vi.stubGlobal('fetch', fetch);
    expect(await loadLeague('ridge')).toBeNull();
    expect(await loadLeague('ridge')).toBeNull();
    expect(await loadLeague('ridge')).toEqual(frame);
  });
});
