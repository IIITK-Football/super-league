// @vitest-environment node
// The match page's one answer: public rows only, nothing for a match nobody may see, voided events left out.
import { afterEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ results: {} as Record<string, { data: unknown; error: unknown }>, calls: [] as string[] }));

vi.mock('../../src/lib/supabase/clients', () => ({
  publicClient: () => ({
    from: (table: string) => {
      let name = table;
      const note = (call: string) => { state.calls.push(`${name} ${call}`); return q; };
      const answer = () => state.results[name] ?? { data: [], error: null };
      const q = {
        select: (columns: string) => note(`select ${columns}`),
        eq: (c: string, v: unknown) => note(`${c}=${v}`),
        neq: (c: string, v: unknown) => note(`${c}!=${v}`),
        is: (c: string) => note(`${c} is null`),
        in: (c: string, v: unknown[]) => note(`${c} in ${v.join(',')}`),
        or: (f: string) => { name = 'meetings'; return note(`or ${f}`); },
        order: () => q, limit: () => q,
        maybeSingle: async () => answer(),
        then: (done: (v: unknown) => unknown) => done(answer()),
      };
      return q;
    },
  }),
}));

const { GET } = await import('../../src/handlers/match-page');
const ID = '11111111-1111-4111-8111-111111111111';
const get = async (id = ID) => {
  const r = await GET(new Request(`http://x/api/matches/${id}/page`), { params: Promise.resolve({ id }) });
  return { status: r.status, body: await r.json() as any };
};
const ok = (data: unknown) => ({ data, error: null });
const match = { id: ID, season_id: 's', status: 'live', home_team_id: 'h', away_team_id: 'a', season: { section_flags: { fixtures: true } } };
const events = [{ id: 'e', kind: 'goal', player_id: 'p1', assist_player_id: 'p2' }];

afterEach(() => { state.results = {}; state.calls = []; });

describe('GET /api/matches/:id/page', () => {
  it('answers the match, its events, their players and the earlier meetings, reading public rows only', async () => {
    state.results = { matches: ok(match), match_events: ok(events), players: ok([{ id: 'p1' }]), roster_memberships: ok([{ player_id: 'p1' }]), meetings: ok([{ id: 'old' }]) };
    const { status, body } = await get();
    expect(status).toBe(200);
    expect(body.data).toEqual({ match, events, players: [{ id: 'p1' }], places: [{ player_id: 'p1' }], meetings: [{ id: 'old' }] });
    // The shape the edge cache's live guard looks for.
    expect(JSON.stringify(body)).toContain('"status":"live"');
    expect(state.calls).toEqual(expect.arrayContaining([
      'matches season.visibility=public', 'matches season.archived_at is null',
      'matches season.division.visibility=public', 'matches season.division.archived_at is null',
      'match_events voided_at is null', 'players select id, first_name, last_name', 'players id in p1,p2',
      'roster_memberships season_id=s', 'meetings status=completed', `meetings id!=${ID}`,
      'meetings season.visibility=public', 'meetings season.division.visibility=public',
    ]));
  });

  it('includes the server deadline and carries the unconfirmed result state', async () => {
    const expired = { ...match, status: 'awaiting_result', live_deadline_at: '2026-12-14T10:00:00Z' };
    state.results = { matches: ok(expired) };
    expect((await get()).body.data.match).toMatchObject(expired);
    expect(state.calls.some((call) => call.startsWith('matches select ') && call.includes('live_deadline_at'))).toBe(true);
  });

  it('answers unavailable, and nothing else, for a hidden match or a season without fixtures', async () => {
    for (const found of [null, { ...match, season: { section_flags: { fixtures: false } } }]) {
      state.results = { matches: ok(found), match_events: ok(events) };
      state.calls = [];
      expect((await get()).body.data).toEqual({ unavailable: true });
      expect(state.calls.some((c) => /^(players|roster_memberships|meetings) /.test(c))).toBe(false);
    }
  });

  it('keeps the match when only the earlier meetings cannot be read', async () => {
    state.results = { matches: ok(match), meetings: { data: null, error: new Error('x') } };
    expect((await get()).body.data).toMatchObject({ events: [], players: [], places: [], meetings: null });
  });

  it('fails when the events cannot be read, and finds no match for a bad address', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    state.results = { matches: ok(match), match_events: { data: null, error: new Error('x') } };
    expect((await get()).status).toBe(500);
    expect((await get('nope')).status).toBe(404);
    vi.restoreAllMocks();
  });
});
