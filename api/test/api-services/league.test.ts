// @vitest-environment node
// The division frame: one answer with the record, its public seasons and the section types; hidden divisions answer as none.
import { afterEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ division: null as unknown, filters: [] as string[] }));

vi.mock('../../src/lib/supabase/clients', () => ({
  publicClient: () => ({
    from: (table: string) => {
      const q = {
        select: () => q,
        eq: (c: string, v: unknown) => { state.filters.push(`${table}.${c}=${v}`); return q; },
        is: (c: string) => { state.filters.push(`${table}.${c} is null`); return q; },
        order: () => q, limit: () => q,
        maybeSingle: async () => ({ data: state.division, error: null }),
        then: (done: (v: unknown) => unknown) => done({ data: [{ key: 'overview' }], error: null }),
      };
      return q;
    },
  }),
}));

const { GET } = await import('../../src/handlers/league');
const get = async (query: string) => { const r = await GET(new Request(`http://x/api/league${query}`)); return { status: r.status, body: await r.json() as any }; };

afterEach(() => { state.division = null; state.filters = []; });

describe('GET /api/league', () => {
  it('answers the division, its seasons and the section types, reading public rows only', async () => {
    state.division = { id: 'd', slug: 'ridge', seasons: [{ id: 's' }] };
    const { status, body } = await get('?division=ridge');
    expect(status).toBe(200);
    expect(body.data).toEqual({ record: { id: 'd', slug: 'ridge' }, seasons: [{ id: 's' }], sectionTypes: [{ key: 'overview' }] });
    expect(state.filters).toEqual(expect.arrayContaining(['divisions.visibility=public', 'divisions.archived_at is null',
      'divisions.seasons.visibility=public', 'divisions.slug=ridge']));
  });

  it('answers no record for a division nobody may see, and refuses a bad address', async () => {
    expect((await get('?division=secret')).body.data).toEqual({ record: null, seasons: [], sectionTypes: [{ key: 'overview' }] });
    expect((await get('?division=../x')).status).toBe(400);
  });
});
