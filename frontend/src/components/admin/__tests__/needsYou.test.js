// Group: frontend-components. What waits for the dictator in a season: each item is counted from its own table, shown
// only when something waits, and leads to the part that deals with it.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ tables: {}, rpcs: {} }));
vi.mock('../../../lib/supabase', () => {
  const query = (table) => {
    const filters = [];
    const builder = {
      select: () => builder,
      eq: (column, value) => { filters.push((row) => row[column] === value); return builder; },
      in: (column, values) => { filters.push((row) => values.includes(row[column])); return builder; },
      gte: (column, value) => { filters.push((row) => row[column] >= value); return builder; },
      lte: (column, value) => { filters.push((row) => row[column] <= value); return builder; },
      maybeSingle: () => ({ then: (resolve) => resolve({ data: (db.tables[table] ?? []).filter((r) => filters.every((f) => f(r)))[0] ?? null, error: null }) }),
      then: (resolve) => resolve({ data: (db.tables[table] ?? []).filter((r) => filters.every((f) => f(r))), error: null }),
    };
    return builder;
  };
  return { supabase: { from: query, rpc: async (name) => ({ data: db.rpcs[name] ?? [], error: null }) } };
});

import { loadNeedsYou } from '../needsYou';

const paths = { season: (page) => `/dictator/hl/2026/${page}`, club: (page) => `/dictator/club/${page}` };
const inHours = (h) => new Date(Date.now() + h * 3600 * 1000).toISOString();

beforeEach(() => {
  db.tables = {
    team_entries: [{ id: 'e1', season_id: 's1' }, { id: 'e2', season_id: 's1' }, { id: 'e3', season_id: 's1' }, { id: 'x', season_id: 'other' }],
    captain_assignments: [{ team_entry_id: 'e1' }],
    roster_memberships: [...Array(7)].map(() => ({ team_entry_id: 'e1' })).concat([{ team_entry_id: 'e2' }]),
    season_registration_settings: [{ season_id: 's1', opens_at: null, closes_at: null, squad_min: 7 }],
    season_sections: [{ season_id: 's1', section_key: 'registration', enabled: true }],
    matches: [
      { id: 'm1', season_id: 's1', status: 'scheduled', date: inHours(5), is_graded: false, poster_needed: true },
      { id: 'm2', season_id: 's1', status: 'scheduled', date: inHours(20), is_graded: false, poster_needed: true },
      { id: 'm3', season_id: 's1', status: 'scheduled', date: inHours(100), is_graded: false },
      { id: 'm4', season_id: 's1', status: 'completed', date: inHours(-30), is_graded: false },
      { id: 'm5', season_id: 's1', status: 'completed', date: inHours(-60), is_graded: true },
    ],
    scorer_assignments: [{ season_id: 's1', match_id: 'm2', expires_at: null }],
  };
  db.rpcs = {
    registration_review_queue: [{ id: 'r1' }, { id: 'r2' }],
    matches_needing_regrade: ['m5'],
    account_link_matches: [{ status: 'ready' }, { status: 'duplicate' }],
  };
});

describe('what needs the dictator', () => {
  it('counts each kind of waiting work and leads to its place', async () => {
    const tasks = await loadNeedsYou({ id: 's1' }, paths);
    expect(tasks.map(({ key, count, label, to }) => [key, count, label, to])).toEqual([
      ['review', 2, 'applicants to review', '/dictator/hl/2026/registration#review'],
      ['window', null, 'Registration has no dates yet', '/dictator/hl/2026/registration#window'],
      ['scorers', 1, 'match in the next two days without a scorer', '/dictator/hl/2026/matches'],
      ['captains', 2, 'teams without a captain', '/dictator/hl/2026/teams'],
      ['squads', 2, 'teams below 7 players', '/dictator/hl/2026/teams'],
      ['posters', 2, 'fixtures need their share poster', '/dictator/hl/2026/matches'],
      ['grading', 2, 'results to grade for fantasy', '/dictator/hl/2026/matches#grading'],
      ['links', 1, 'account ready to link to its player', '/dictator/club/people#links'],
    ]);
  });

  it('is empty when nothing waits: a season-wide scorer covers every match', async () => {
    db.tables.captain_assignments = ['e1', 'e2', 'e3'].map((id) => ({ team_entry_id: id }));
    db.tables.roster_memberships = ['e1', 'e2', 'e3'].flatMap((id) => [...Array(7)].map(() => ({ team_entry_id: id })));
    db.tables.season_registration_settings[0] = { season_id: 's1', opens_at: inHours(1), closes_at: inHours(50), squad_min: 7 };
    db.tables.scorer_assignments = [{ season_id: 's1', match_id: null, expires_at: null }];
    db.tables.matches = db.tables.matches.filter((m) => m.status !== 'completed').map((m) => ({ ...m, poster_needed: false }));
    db.rpcs = {};
    expect(await loadNeedsYou({ id: 's1' }, paths)).toEqual([]);
  });

  it('does not ask for registration dates when the season has no registration', async () => {
    db.tables.season_sections = [];
    const tasks = await loadNeedsYou({ id: 's1' }, paths);
    expect(tasks.some((t) => t.key === 'window')).toBe(false);
  });
});
