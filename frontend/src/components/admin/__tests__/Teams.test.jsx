// @vitest-environment jsdom
// Group: frontend-components. The Teams page for the season chosen in the bar, against an in-memory Data API fake: the
// list of teams with squad sizes and captains, a team's page with its captain and roster, and every change in the
// panel. It checks validation before any write and the exact writes sent (one reusable player card, one roster place
// per season). Every new player starts from a verified account (an account that already has a player is offered as that
// player), only linked players join a roster, and a player's email is their account's. A team has one captain, changed
// by replacing explicitly. The real UI -> Data API -> database path is Teams.local.test.jsx.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

vi.mock('../../players/PortraitEditor', () => ({
  default: ({ label = 'Portrait file', onUse }) => (
    <input type="file" aria-label={label} onChange={(event) => onUse(event.target.files[0])} />
  ),
}));

const db = { tables: {}, calls: [], fail: {} };
let nextId = 1;

function seed() {
  db.tables = {
    divisions: [{ id: 'd1', slug: 'wsl', name: 'WSL', sort_order: 1 }, { id: 'd2', slug: 'empty', name: 'Empty', sort_order: 2 }],
    seasons: [{ id: 's1', division_id: 'd1', slug: '2026', name: '2026', is_current: true, sort_order: 1 }],
    team_entries: [{ id: 'e1', team_id: 't1', season_id: 's1' }, { id: 'e2', team_id: 't2', season_id: 's1' }, { id: 'e0', team_id: 't3', season_id: 's0' }],
    teams: [{ id: 't1', name: 'Alpha' }, { id: 't2', name: 'Beta' }, { id: 't3', name: 'Gamma' }],
    roster_memberships: [{ id: 'm1', player_id: 'p1', team_entry_id: 'e1', season_id: 's1', jersey_number: 9, position: 'ST' }],
    captain_assignments: [{ team_entry_id: 'e2', user_id: 'u-cap' }],
    season_registration_settings: [{ season_id: 's1', squad_min: 2, squad_max: 12 }],
    players: [{ id: 'p1', first_name: 'Ada', last_name: 'Striker', image_url: null, overall_rating: 70, attributes: { pace: 80 } },
      { id: 'p2', first_name: 'Adam', last_name: 'Other', image_url: null, overall_rating: 60, attributes: {} }],
  };
  // Linked players and their account's Auth email (player_link_status); p2 is a legacy player without an account.
  db.linked = { p1: 'ada@iiitkottayam.ac.in', p3: 'adam.three@iiitkottayam.ac.in' };
  // Verified accounts (verified_accounts_for_linking).
  db.accounts = [
    { user_id: 'u-bea', email: 'bea@iiitkottayam.ac.in', linked_player_id: null, linked_player_name: null, linked_player_place: null, key_player_id: null },
    { user_id: 'u-ada', email: 'ada@iiitkottayam.ac.in', linked_player_id: 'p1', linked_player_name: 'Ada Striker', linked_player_place: 'Alpha · 2026 (WSL)', key_player_id: null },
    { user_id: 'u-wait', email: 'adam.two@iiitkottayam.ac.in', linked_player_id: null, key_player_id: 'p2', key_player_name: 'Adam Other', key_player_place: null },
  ];
  db.tables.seasons.push({ id: 's0', division_id: 'd1', slug: '2025', name: '2025', is_current: false, sort_order: 0 });
  db.calls = [];
  db.fail = {};
  db.slow = null;
  // What search_players returns: identities with their latest roster place and the season flag.
  db.searchPlayers = [
    { player_id: 'p1', first_name: 'Ada', last_name: 'Striker', overall_rating: 70, in_season: true, last_team: 'Alpha', last_season: '2026', last_division: 'WSL', last_jersey: 9 },
    { player_id: 'p2', first_name: 'Adam', last_name: 'Other', overall_rating: 60, in_season: false, last_team: null, last_season: null, last_division: null, last_jersey: null },
    { player_id: 'p3', first_name: 'Adam', last_name: 'Other', overall_rating: 65, in_season: false, last_team: 'Gamma', last_season: '2025', last_division: 'WSL', last_jersey: 4 },
  ];
}

function from(table) {
  const q = { op: 'select', payload: null, filters: [], ins: [], single: false, opts: {} };
  const ok = (row) => q.filters.every(([c, v]) => row[c] === v) && q.ins.every(([c, vs]) => vs.includes(row[c]));
  const run = () => {
    db.calls.push({ table, op: q.op, payload: q.payload, filters: q.filters, opts: q.opts });
    const failure = db.fail[`${table}.${q.op}`];
    if (failure) return { data: null, error: failure };
    const rows = db.tables[table];
    if (q.op === 'select') {
      const data = rows.filter(ok).map((r) => ({ ...r }));
      return { data: q.single ? data[0] ?? null : data, error: null };
    }
    if (q.op === 'insert') {
      const added = (Array.isArray(q.payload) ? q.payload : [q.payload]).map((r) => ({ id: `new-${nextId++}`, ...r }));
      rows.push(...added);
      return { data: q.single ? added[0] : added, error: null };
    }
    if (q.op === 'update') {
      const changed = rows.filter(ok);
      changed.forEach((r) => Object.assign(r, q.payload));
      return { data: changed.map((r) => ({ id: r.id })), error: null };
    }
    if (q.op === 'delete') {
      const gone = rows.filter(ok);
      db.tables[table] = rows.filter((r) => !ok(r));
      return { data: gone.map((r) => ({ id: r.id })), error: null };
    }
    if (q.op === 'upsert') {
      const i = rows.findIndex((r) => r.player_id === q.payload.player_id);
      if (i >= 0) rows[i] = { ...rows[i], ...q.payload }; else rows.push({ ...q.payload });
      return { data: null, error: null };
    }
    return { data: null, error: null };
  };
  const b = {
    select: () => b,
    insert: (p) => Object.assign(q, { op: 'insert', payload: p }) && b,
    update: (p) => Object.assign(q, { op: 'update', payload: p }) && b,
    delete: () => Object.assign(q, { op: 'delete' }) && b,
    upsert: (p, o) => Object.assign(q, { op: 'upsert', payload: p, opts: o ?? {} }) && b,
    eq: (c, v) => { q.filters.push([c, v]); return b; },
    in: (c, vs) => { q.ins.push([c, vs]); return b; },
    or: (expr) => { q.or = expr; const term = expr.match(/ilike\.%(.*?)%/)?.[1]?.toLowerCase() ?? ''; q.filters.push(['__or', true]); q.matchName = term; return b; },
    order: () => b,
    limit: () => b,
    single: () => { q.single = true; return b; },
    maybeSingle: () => { q.single = true; return b; },
    then: (resolve, reject) => (db.slow && q.filters.some(([c, v]) => c === 'team_entry_id' && v === db.slow)
      ? new Promise((r) => setTimeout(r, 50)) : Promise.resolve()).then(() => {
      if (q.matchName !== undefined) {
        q.filters = q.filters.filter(([c]) => c !== '__or');
        const data = db.tables[table].filter((r) => `${r.first_name} ${r.last_name}`.toLowerCase().includes(q.matchName));
        db.calls.push({ table, op: 'search', payload: q.or });
        return { data, error: null };
      }
      return run();
    }).then(resolve, reject),
  };
  return b;
}

const rpc = vi.fn(async (name, args) => {
  db.calls.push({ rpc: name, args });
  if (db.fail[`rpc.${name}`]) return { data: null, error: db.fail[`rpc.${name}`] };
  if (name === 'create_team_in_season') {
    const team = `t-${nextId++}`;
    db.tables.teams.push({ id: team, name: args.p_name });
    db.tables.team_entries.push({ id: `e-${nextId++}`, team_id: team, season_id: args.p_season_id });
    return { data: team, error: null };
  }
  if (name === 'team_entry_delete_check') {
    const fixtures = (db.fixtures ?? {})[args.p_entry] ?? [];
    return { data: { entry_id: args.p_entry, fixtures, blocked: fixtures.length > 0, removes: { roster_places: db.tables.roster_memberships.filter((m) => m.team_entry_id === args.p_entry).length, captain_assignments: db.tables.captain_assignments.filter((c) => c.team_entry_id === args.p_entry).length, captain_requests: 0, offers: 1, join_links: 0, group_places: 0 } }, error: null };
  }
  if (name === 'delete_team_entry') {
    db.tables.roster_memberships = db.tables.roster_memberships.filter((m) => m.team_entry_id !== args.p_entry);
    db.tables.captain_assignments = db.tables.captain_assignments.filter((c) => c.team_entry_id !== args.p_entry);
    db.tables.team_entries = db.tables.team_entries.filter((e) => e.id !== args.p_entry);
    return { data: { club_deleted: true }, error: null };
  }
  if (name === 'player_link_status') return { data: args.p_player_ids.map((id) => ({ player_id: id, linked: Boolean(db.linked[id]), email: db.linked[id] ?? null, has_key: false })), error: null };
  if (name === 'verified_accounts_for_linking') return { data: db.accounts.filter((a) => a.email.includes(args.p_query.toLowerCase())), error: null };
  if (name === 'account_link_matches') return { data: [], error: null };
  if (name === 'account_directory') {
    const people = [{ user_id: 'u-cap', label: 'Cara Captain (cara@iiitkottayam.ac.in)' }, { user_id: 'u-dan', label: 'Dan Deputy (dan@iiitkottayam.ac.in)' }];
    if (args.p_ids) return { data: people.filter((p) => args.p_ids.includes(p.user_id)), error: null };
    return { data: people.filter((p) => p.label.toLowerCase().includes(args.p_query.toLowerCase())), error: null };
  }
  if (name === 'assign_captain') {
    const existing = db.tables.captain_assignments.find((c) => c.team_entry_id === args.p_entry);
    if (existing && !args.p_replace) return { data: null, error: { code: '23505', message: 'duplicate' } };
    db.tables.captain_assignments = db.tables.captain_assignments.filter((c) => c.team_entry_id !== args.p_entry).concat({ team_entry_id: args.p_entry, user_id: args.p_user });
    return { data: null, error: null };
  }
  if (name === 'revoke_captain') { db.tables.captain_assignments = db.tables.captain_assignments.filter((c) => c.team_entry_id !== args.p_entry); return { data: null, error: null }; }
  if (name === 'link_player_account') { db.linked[args.p_player] = db.accounts.find((a) => a.user_id === args.p_user)?.email; return { data: null, error: null }; }
  if (name === 'add_player_to_roster') {
    if (!db.linked[args.p_player]) return { data: null, error: { code: '23514', message: 'This player is not linked to an account yet. Link them to a verified account before adding them to a roster.' } };
    const entry = db.tables.team_entries.find((e) => e.id === args.p_team_entry_id);
    const id = `m-${nextId++}`;
    db.tables.roster_memberships.push({ id, player_id: args.p_player, team_entry_id: entry.id, season_id: entry.season_id, jersey_number: args.p_jersey_number ?? null, position: args.p_position ?? null });
    return { data: id, error: null };
  }
  if (name === 'search_players') {
    if (db.fail['rpc.search_players']) return { data: null, error: db.fail['rpc.search_players'] };
    const words = args.p_query.toLowerCase().split(/\s+/).filter(Boolean);
    return { data: db.searchPlayers.filter((p) => words.every((w) => `${p.first_name} ${p.last_name}`.toLowerCase().includes(w))), error: null };
  }
  if (name === 'update_rostered_player') {
    const place = db.tables.roster_memberships.find((m) => m.id === args.p_membership_id);
    Object.assign(db.tables.players.find((p) => p.id === place.player_id), { first_name: args.p_first_name, last_name: args.p_last_name, overall_rating: args.p_overall_rating, attributes: args.p_attributes });
    Object.assign(place, { jersey_number: args.p_jersey_number, position: args.p_position });
    return { data: null, error: null };
  }
  if (name === 'delete_unplayed_player') {
    db.tables.roster_memberships = db.tables.roster_memberships.filter((m) => m.player_id !== args.p_player_id);
    db.tables.players = db.tables.players.filter((p) => p.id !== args.p_player_id);
    return { data: null, error: null };
  }
  if (name === 'create_player_for_account') {
    const id = `p-${nextId++}`;
    db.tables.players.push({ id, first_name: args.p_first_name, last_name: args.p_last_name, overall_rating: args.p_overall_rating, attributes: args.p_attributes });
    db.linked[id] = db.accounts.find((a) => a.user_id === args.p_user)?.email;
    const entry = db.tables.team_entries.find((e) => e.id === args.p_team_entry_id);
    db.tables.roster_memberships.push({ id: `m-${nextId++}`, player_id: id, team_entry_id: entry.id, season_id: entry.season_id, jersey_number: args.p_jersey_number, position: args.p_position });
    return { data: id, error: null };
  }
  return { data: null, error: { message: `unexpected call ${name}` } };
});

vi.mock('../../../lib/supabase', () => ({
  supabase: { from: (t) => from(t), rpc: (...a) => rpc(...a), auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) } },
}));
// The bar's choice: division d1, season s1 (2026); the team is the address's last part.
vi.mock('../kit/scope', async () => {
  const { useLocation: location } = await import('react-router-dom');
  return {
    useDashboardScope: () => {
      const parts = location().pathname.split('/');
      return {
        division: { id: 'd1', slug: 'wsl', name: 'WSL' },
        season: { id: 's1', slug: '2026', name: '2026' },
        seasons: [{ id: 's1' }, { id: 's0' }],
        where: { page: 'teams', sub: parts[5] ?? null },
        seasonPath: (page, sub) => `/dictator/wsl/2026/${page}${sub ? `/${sub}` : ''}`,
      };
    },
  };
});

import TeamsWorkspace from '../teams/TeamsWorkspace';
import { ConfirmProvider } from '../kit';
import { ToastProvider } from '../../ui/Toast';
import { answerConfirm, pick as choose } from '../../ui/__tests__/pick';
import { blankPlayer, describeError, validatePlayer } from '../teams/players';

beforeEach(() => { seed(); db.fixtures = {}; rpc.mockClear() });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const READS = new Set(['team_entry_delete_check', 'search_players', 'player_link_status', 'verified_accounts_for_linking', 'account_link_matches', 'account_directory']);
const writes = () => db.calls.filter((c) => (c.rpc && !READS.has(c.rpc)) || ['insert', 'update', 'delete', 'upsert'].includes(c.op));
const pick = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
// The notice of the open panel (the address readout and loading shapes are statuses too).
const status = (re) => waitFor(() => expect(screen.getAllByRole('status').map((el) => el.textContent).join(' | ')).toMatch(re));
const alert = (re) => waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(re));
function Where() { return <output aria-label="address">{useLocation().pathname}</output>; }

function openPage(path = '/dictator/wsl/2026/teams') {
  render(<ToastProvider><ConfirmProvider><MemoryRouter initialEntries={[path]}><Routes><Route path="/dictator/*" element={<><TeamsWorkspace /><Where /></>} /></Routes></MemoryRouter></ConfirmProvider></ToastProvider>);
}
async function openTeam(entry = 'e1') {
  openPage(`/dictator/wsl/2026/teams/${entry}`);
  await screen.findByRole('heading', { level: 1, name: entry === 'e1' ? 'Alpha' : 'Beta' });
  await waitFor(() => expect(screen.queryByRole('status', { name: 'Loading players' })).toBeNull());
}
async function openPlayer(name = 'Ada Striker') {
  fireEvent.click(await screen.findByRole('button', { name: `Open ${name}` }));
  return screen.findByRole('dialog', { name });
}
async function startNewPlayer(text, action = 'Choose') {
  fireEvent.click(screen.getByRole('button', { name: /add player/i }));
  fireEvent.click(await screen.findByRole('button', { name: 'New player' }));
  pick('New player email search', text);
  const list = await screen.findByRole('list', { name: 'New player matches' });
  fireEvent.click(within(list).getByRole('button', { name: new RegExp(`^${action} `) }));
}
const createButton = () => screen.getByRole('button', { name: /create player/i });

describe('validation and messages', () => {
  it('validates a player before any write', () => {
    expect(validatePlayer({ ...blankPlayer(), first_name: ' ' }).error).toMatch(/first name/);
    expect(validatePlayer({ ...blankPlayer(), first_name: 'A', jersey_number: '120' }).error).toMatch(/0 and 99/);
    expect(validatePlayer({ ...blankPlayer(), first_name: 'A', overall_rating: '0' }).error).toMatch(/1 and 99/);
    const badStat = blankPlayer(); badStat.first_name = 'A'; badStat.card.stats.Pace = '120';
    expect(validatePlayer(badStat).error).toMatch(/Pace must be a whole number between 1 and 99/);
    const ok = { ...blankPlayer(), first_name: ' Ada ', last_name: 'S', jersey_number: '0', overall_rating: '80', baseAttributes: { pace: 9, extra: 1 } };
    ok.card = { ...ok.card, stats: { ...ok.card.stats, Pace: '9' } };
    expect(validatePlayer(ok).value)
      .toEqual({ first_name: 'Ada', last_name: 'S', jersey_number: 0, position: null, overall_rating: 80, attributes: { extra: 1, stats: { Pace: { total: 9 } } } });
    expect(validatePlayer({ ...blankPlayer(), first_name: 'A', overall_rating: ' ' }).value.overall_rating).toBeNull();
  });

  it('turns database refusals into actionable messages', () => {
    expect(describeError({ code: '42501' })).toMatch(/only a dictator/i);
    expect(describeError({ code: '23505', message: 'roster_memberships_player_season_key' })).toMatch(/already on a team this season/);
    expect(describeError({ code: '23505', message: 'roster_memberships_entry_jersey_key' })).toMatch(/jersey number is already taken/);
    expect(describeError({ code: '23503', message: 'This player has goals or assists this season, so their place on the roster is kept' })).toMatch(/place on the roster is kept/);
    expect(describeError({ code: '23514', message: 'This player is not linked to an account yet.' })).toMatch(/Link them to a verified account/);
  });
});

describe('the season\'s teams', () => {
  it('lists each team with its squad size and captain, and opens a team at its own address', async () => {
    openPage();
    const list = await screen.findByRole('list', { name: 'Teams' });
    const rows = within(list).getAllByRole('listitem').map((li) => li.textContent);
    expect(rows).toEqual([expect.stringMatching(/Alpha.*No captain.*1 player, below 2/), expect.stringMatching(/Beta.*Captain Cara Captain.*0 players, below 2/)]);
    expect(screen.getByText('2 teams · squads of 2 to 12')).toBeTruthy();
    fireEvent.click(within(list).getByRole('link', { name: /Alpha/ }));
    await screen.findByRole('heading', { level: 1, name: 'Alpha' });
    expect(screen.getByRole('status', { name: 'address' }).textContent).toBe('/dictator/wsl/2026/teams/e1');
    expect(screen.getByRole('link', { name: 'Open captain workspace' }).getAttribute('href')).toBe('/captain/e1/squad');
  });

  it('adds a team from another season of the division, and creates a new one (refusing a too-short name)', async () => {
    openPage();
    await screen.findByRole('list', { name: 'Teams' });
    fireEvent.click(screen.getByRole('button', { name: /add team/i }));
    fireEvent.click(await screen.findByRole('button', { name: /^Existing team/ }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: /^Gamma/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await status(/Gamma added to 2026/);
    expect(writes()).toEqual([expect.objectContaining({ table: 'team_entries', op: 'insert', payload: { team_id: 't3', season_id: 's1' } })]);
    pick('New team name', 'D');
    fireEvent.click(screen.getByRole('button', { name: 'Create team' }));
    await alert(/2 to 60 characters/);
    pick('New team name', 'Delta');
    fireEvent.click(screen.getByRole('button', { name: 'Create team' }));
    await status(/Delta created and added to 2026/);
    expect(rpc).toHaveBeenCalledWith('create_team_in_season', { p_season_id: 's1', p_name: 'Delta' });
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Teams' })).getAllByRole('listitem')).toHaveLength(4));
  });
});

describe('a team\'s roster', () => {
  it('lists its players, marks one without an account, and opens a player with their card and linked email', async () => {
    db.tables.roster_memberships.push({ id: 'm2', player_id: 'p2', team_entry_id: 'e1', season_id: 's1', jersey_number: 3, position: 'GK' });
    await openTeam();
    const roster = screen.getByRole('list', { name: 'Roster of Alpha' });
    expect(within(roster).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      expect.stringMatching(/3Adam Other.*GK · OVR 60 · No account/), expect.stringMatching(/9Ada Striker.*ST · OVR 70$/),
    ]);
    expect(rpc).toHaveBeenCalledWith('player_link_status', { p_player_ids: expect.arrayContaining(['p1']) });
    const panel = await openPlayer();
    expect(within(panel).getByRole('figure', { name: 'FUT card: Ada Striker' })).toBeTruthy();
    expect(within(panel).getByTestId('card-rating').textContent).toBe('70');
    expect(within(within(panel).getByRole('group', { name: 'Player account' })).getByText(/Linked to/).textContent).toMatch(/ada@iiitkottayam/);
  });

  it('saves the card and the roster place in one call, with no email', async () => {
    await openTeam();
    await openPlayer();
    pick('Edit last name', 'Finisher');
    pick('Edit jersey', '10');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await status(/Ada saved/);
    expect(writes()).toEqual([{ rpc: 'update_rostered_player', args: {
      p_membership_id: 'm1', p_first_name: 'Ada', p_last_name: 'Finisher', p_overall_rating: 70, p_attributes: { stats: { Pace: { total: 80 } } },
      p_jersey_number: 10, p_position: 'ST',
    } }]);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Open Ada Finisher' })).toBeTruthy());
  });

  it('saves nothing when the database refuses, and says why', async () => {
    db.fail['rpc.update_rostered_player'] = { code: '23505', message: 'duplicate key value violates unique constraint "roster_memberships_entry_jersey_key"' };
    await openTeam();
    await openPlayer();
    pick('Edit last name', 'Finisher');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await alert(/jersey number is already taken/i);
    expect(db.tables.players.find((p) => p.id === 'p1').last_name).toBe('Striker');
    expect(screen.getByLabelText('Edit last name').value).toBe('Finisher');
  });

  it('edits the card with structured fields, previewing the draft and keeping values the form does not show', async () => {
    db.tables.players[0].attributes = { pace: 80, stats: { Shooting: { total: 66, finishing: 70 } }, bio: { height: 170 }, playStyle: 'Power Shot', custom: 1 };
    await openTeam();
    const panel = await openPlayer();
    expect(screen.getByLabelText('Edit Shooting').value).toBe('66');
    pick('Edit Shooting', '75');
    choose('Foot', 'Right');
    choose('Play style', 'Finesse Shot');
    expect(within(panel).getByRole('figure').textContent).toMatch(/SHO75/);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await status(/Ada saved/);
    expect(rpc.mock.calls.find(([name]) => name === 'update_rostered_player')[1].p_attributes).toEqual({
      custom: 1, stats: { Pace: { total: 80 }, Shooting: { total: 75, finishing: 70 } }, bio: { height: 170, preferredFoot: 'Right' }, playStyle: 'Finesse Shot',
    });
  });

  it('moves a player to another team of the season after asking', async () => {
    await openTeam();
    await openPlayer();
    choose('Move to', 'Beta');
    fireEvent.click(screen.getByRole('button', { name: /^move$/i }));
    expect((await screen.findByRole('alertdialog')).textContent).toMatch(/Move Ada Striker to Beta/);
    await answerConfirm('Move');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(writes()).toEqual([expect.objectContaining({ table: 'roster_memberships', op: 'update', payload: { team_entry_id: 'e2' } })]);
    expect(await screen.findByText(/No players yet/)).toBeTruthy();
  });

  it('keeps a roster place with goals and says why; asking first, saying no changes nothing', async () => {
    await openTeam();
    await openPlayer();
    fireEvent.click(screen.getByRole('button', { name: /take off the roster/i }));
    await answerConfirm('Cancel');
    expect(writes()).toEqual([]);
    db.fail['roster_memberships.delete'] = { code: '23503', message: 'This player has goals or assists this season, so their place on the roster is kept' };
    await waitFor(() => expect(screen.getByRole('button', { name: /take off the roster/i }).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: /take off the roster/i }));
    await answerConfirm('Take off');
    await alert(/goals or assists this season/);
    expect(db.tables.roster_memberships).toHaveLength(1);
  });

  it('deletes a player who never played in one database call, and explains a refusal', async () => {
    db.fail['rpc.delete_unplayed_player'] = { code: '23503', message: 'This player has match history, so the player is kept' };
    await openTeam();
    await openPlayer();
    fireEvent.click(screen.getByRole('button', { name: /delete player/i }));
    await answerConfirm('Delete');
    await alert(/match history, so the player is kept/);
    expect(screen.getByLabelText('Edit first name').value).toBe('Ada');
    delete db.fail['rpc.delete_unplayed_player'];
    fireEvent.click(screen.getByRole('button', { name: /delete player/i }));
    await answerConfirm('Delete');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(writes().filter((w) => w.rpc)).toEqual([
      { rpc: 'delete_unplayed_player', args: { p_player_id: 'p1' } }, { rpc: 'delete_unplayed_player', args: { p_player_id: 'p1' } },
    ]);
    expect(writes().filter((w) => w.table)).toEqual([]); // never a separate roster delete
  });
});

describe('adding a player', () => {
  it('finds players by full name, telling same-name players apart, and adds only a linked one', async () => {
    await openTeam();
    fireEvent.click(screen.getByRole('button', { name: /add player/i }));
    pick('Search players', 'a');
    expect(await screen.findByText('Type at least two letters of the name.')).toBeTruthy();
    pick('Search players', 'adam other');
    const list = await screen.findByRole('list', { name: 'Matching players' });
    const items = within(list).getAllByRole('listitem').map((li) => li.textContent);
    expect(items[0]).toMatch(/Adam Other.*OVR 60.*Not on a roster yet · No account linked yet/);
    expect(items[1]).toMatch(/Adam Other.*OVR 65.*Gamma · 2025 \(WSL\) · #4/);
    expect(db.calls.find((c) => c.rpc === 'search_players').args).toMatchObject({ p_query: 'adam other', p_season_id: 's1' });
    expect(within(list).getAllByRole('button', { name: 'Add Adam Other to Alpha' })).toHaveLength(1);
    fireEvent.click(within(list).getByRole('button', { name: 'Add Adam Other to Alpha' }));
    await status(/Adam Other added to Alpha/);
    expect(writes()).toEqual([{ rpc: 'add_player_to_roster', args: { p_player: 'p3', p_team_entry_id: 'e1' } }]);
  });

  it('marks a player already in this season, explains no matches, and retries a failed search', async () => {
    await openTeam();
    fireEvent.click(screen.getByRole('button', { name: /add player/i }));
    pick('Search players', 'ada striker');
    const list = await screen.findByRole('list', { name: 'Matching players' });
    expect(within(list).getByText(/Already in this season/)).toBeTruthy();
    expect(within(list).queryByRole('button')).toBeNull();
    pick('Search players', 'zz nobody');
    expect(await screen.findByText('No player matches “zz nobody”.')).toBeTruthy();
    db.fail['rpc.search_players'] = { message: 'timeout' };
    pick('Search players', 'adam');
    expect(await screen.findByText(/player search failed \(timeout\)/i)).toBeTruthy();
    delete db.fail['rpc.search_players'];
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByRole('list', { name: 'Matching players' })).toBeTruthy();
  });

  it('creates a player for a chosen verified account, after validating, with no invented rating', async () => {
    await openTeam();
    await startNewPlayer('bea');
    pick('New first name', 'Bea');
    pick('New rating', '150'); // only two digits go in: a rating cannot be typed past 99
    expect(screen.getByLabelText('New rating').value).toBe('15');
    pick('New rating', '0');
    fireEvent.click(createButton());
    await alert(/1 and 99/);
    expect(writes()).toEqual([]);
    pick('New rating', '');
    pick('New last name', 'Keeper');
    pick('New jersey', '1');
    choose('Position', 'GK');
    expect(screen.queryByLabelText('New Pace')).toBeNull();
    pick('New Diving', '71');
    choose('Foot', 'Left');
    fireEvent.click(createButton());
    await status(/Bea Keeper added to Alpha, linked to bea@iiitkottayam.ac.in/);
    expect(rpc).toHaveBeenCalledWith('create_player_for_account', {
      p_user: 'u-bea', p_team_entry_id: 'e1', p_first_name: 'Bea', p_last_name: 'Keeper', p_jersey_number: 1, p_position: 'GK',
      p_overall_rating: null, p_attributes: { stats: { Diving: { total: 71 } }, bio: { preferredFoot: 'Left' } }, p_image_url: null,
    });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Open Bea Keeper' })).toBeTruthy());
  });

  it('offers the existing player of an account that has one, and links a legacy player waiting for it', async () => {
    await openTeam('e2');
    await startNewPlayer('ada@', 'Use their player');
    const offer = screen.getByRole('group', { name: 'Existing player for this account' });
    expect(offer.textContent).toMatch(/already has a player: Ada Striker/);
    expect(screen.queryByLabelText('New first name')).toBeNull();
    fireEvent.click(within(offer).getByRole('button', { name: 'Add Ada Striker to Beta' }));
    await status(/Ada Striker added to Beta/);
    fireEvent.click(screen.getByRole('button', { name: 'New player' })); // back to the search once added
    pick('New player email search', 'adam.two');
    const list = await screen.findByRole('list', { name: 'New player matches' });
    fireEvent.click(within(list).getByRole('button', { name: /^Use their player / }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Existing player for this account' })).getByRole('button', { name: 'Link Adam Other and add to Beta' }));
    await status(/Adam Other is linked to adam.two@iiitkottayam.ac.in and added to Beta/);
    expect(writes()).toEqual([
      { rpc: 'add_player_to_roster', args: { p_player: 'p1', p_team_entry_id: 'e2' } },
      { rpc: 'link_player_account', args: { p_player: 'p2', p_user: 'u-wait' } },
      { rpc: 'add_player_to_roster', args: { p_player: 'p2', p_team_entry_id: 'e2' } },
    ]);
  });

  it('reports a refusal from the database and keeps the form', async () => {
    db.fail['rpc.create_player_for_account'] = { code: '42501', message: 'Only a dictator can create players' };
    await openTeam();
    await startNewPlayer('bea');
    pick('New first name', 'Bea');
    fireEvent.click(createButton());
    await alert(/only a dictator/i);
    expect(screen.getByLabelText('New first name').value).toBe('Bea');
  });
});

describe('portraits', () => {
  let fetchSpy;
  beforeEach(() => {
    let n = 0;
    URL.createObjectURL = vi.fn(() => `blob:local-${++n}`);
    URL.revokeObjectURL = vi.fn();
    fetchSpy = vi.spyOn(globalThis, 'fetch');
  });
  const respond = (status, body) => fetchSpy.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));
  const png = () => new File(['png'], 'face.png', { type: 'image/png' });

  it('shows a new player\'s picture before upload, uploads it once the player exists, and can retry a failure', async () => {
    await openTeam();
    await startNewPlayer('bea');
    pick('New first name', 'Bea');
    fireEvent.change(screen.getByLabelText('New portrait file'), { target: { files: [png()] } });
    const card = within(screen.getByRole('form', { name: 'New player' })).getByRole('figure');
    expect(within(card).getByRole('img', { name: 'Bea portrait' }).getAttribute('src')).toBe('blob:local-1');
    respond(502, { message: 'storage is down' });
    fireEvent.click(createButton());
    await alert(/Bea was added to Alpha, but the portrait did not save: storage is down/);
    expect(db.tables.players.find((p) => p.first_name === 'Bea').image_url).toBeUndefined();
    respond(200, { imageUrl: 'https://media/bea.png' });
    fireEvent.click(within(screen.getByRole('group', { name: 'New player portrait' })).getByRole('button', { name: /retry portrait upload/i }));
    await status(/Bea added to Alpha with their portrait/);
    const created = db.tables.players.find((p) => p.first_name === 'Bea');
    expect(created.image_url).toBe('https://media/bea.png');
    expect(fetchSpy.mock.calls[1][1].body.get('membership_id')).toBe(db.tables.roster_memberships.find((m) => m.player_id === created.id).id);
  });

  it('previews a replacement portrait, reports a failed upload without claiming it saved, and retries', async () => {
    await openTeam();
    const panel = await openPlayer();
    respond(500, { message: 'too large' });
    fireEvent.change(screen.getByLabelText('Portrait file'), { target: { files: [png()] } });
    await alert(/The portrait did not save: too large/);
    expect(within(within(panel).getByRole('figure')).getByRole('img', { name: 'Ada Striker portrait' }).getAttribute('src')).toBe('blob:local-1');
    respond(200, { imageUrl: 'https://media/ada.png' });
    fireEvent.click(screen.getByRole('button', { name: /retry portrait upload/i }));
    await status(/Portrait saved/);
    expect(db.tables.players.find((player) => player.id === 'p1').image_url).toBe('https://media/ada.png');
    expect(within(within(panel).getByRole('figure')).getByRole('img', { name: 'Ada Striker portrait' }).getAttribute('src')).toBe('blob:local-1');
  });
});

describe('deleting a team', () => {
  it('asks for the name, lists what goes, and deletes in one call, back to the list', async () => {
    await openTeam('e2');
    const button = await screen.findByRole('button', { name: 'Delete team' });
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
    const card = await screen.findByRole('alertdialog');
    expect(card.textContent).toMatch(/removes the team from 2026 with 0 roster places, its captain, 1 offer/);
    expect(card.textContent).toMatch(/go back to not on a team/);
    const confirmButton = within(card).getByRole('button', { name: 'Delete team' });
    expect(confirmButton.disabled).toBe(true);
    fireEvent.change(within(card).getByLabelText(/Type "Beta"/), { target: { value: 'Alph' } });
    expect(confirmButton.disabled).toBe(true);
    fireEvent.change(within(card).getByLabelText(/Type "Beta"/), { target: { value: 'beta' } });
    expect(confirmButton.disabled).toBe(false);
    fireEvent.click(confirmButton);
    await waitFor(() => expect(screen.getByLabelText('address').textContent).toBe('/dictator/wsl/2026/teams'));
    expect(writes()).toEqual([{ rpc: 'delete_team_entry', args: { p_entry: 'e2' } }]);
    expect(db.tables.team_entries.map((e) => e.id)).not.toContain('e2');
  });

  it('cancelling the question deletes nothing', async () => {
    await openTeam('e2');
    const button = await screen.findByRole('button', { name: 'Delete team' });
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
    await answerConfirm('Cancel');
    expect(writes()).toEqual([]);
  });

  it('lists the fixtures and disables the button while the team has any', async () => {
    db.fixtures = { e2: [{ id: 'f1', home: 'Beta', away: 'Alpha', status: 'scheduled', date: null }] };
    await openTeam('e2');
    const list = await screen.findByRole('list', { name: 'Fixtures of this team' });
    expect(list.textContent).toMatch(/Beta v Alpha/);
    expect(screen.getByRole('button', { name: 'Delete team' }).disabled).toBe(true);
    expect(screen.getByText(/has fixtures, so it cannot be deleted/)).toBeTruthy();
    expect(writes()).toEqual([]);
  });

  it('says why when the database refuses', async () => {
    db.fail['rpc.delete_team_entry'] = { code: '23503', message: 'This team has fixtures. Remove or reassign them first.' };
    await openTeam('e2');
    const button = await screen.findByRole('button', { name: 'Delete team' });
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
    const card = await screen.findByRole('alertdialog');
    fireEvent.change(within(card).getByLabelText(/Type "Beta"/), { target: { value: 'Beta' } });
    fireEvent.click(within(card).getByRole('button', { name: 'Delete team' }));
    await alert(/has fixtures/);
    expect(screen.getByRole('heading', { level: 1, name: 'Beta' })).toBeTruthy();
  });
});

describe('the captain', () => {
  it('assigns a captain to a team without one, from accounts found by name', async () => {
    await openTeam();
    fireEvent.click(screen.getByRole('button', { name: 'No captain: assign one' }));
    pick('Find captain for Alpha', 'cara');
    fireEvent.click(await screen.findByRole('button', { name: 'Make Cara Captain (cara@iiitkottayam.ac.in) captain' }));
    await status(/Cara Captain .* is now the captain of Alpha/);
    expect(writes()).toEqual([{ rpc: 'assign_captain', args: { p_entry: 'e1', p_user: 'u-cap', p_replace: false } }]);
    await waitFor(() => expect(screen.getByRole('button', { name: /^Captain: Cara Captain/ })).toBeTruthy());
  });

  it('changes a captain by replacing explicitly, and revokes after asking', async () => {
    await openTeam('e2');
    fireEvent.click(screen.getByRole('button', { name: /^Captain: Cara Captain/ }));
    pick('Find captain for Beta', 'iiit');
    const accounts = await screen.findByRole('list', { name: 'Accounts' });
    expect(within(accounts).queryByText(/Cara Captain/)).toBeNull(); // the captain already holds it
    fireEvent.click(within(accounts).getByRole('button', { name: /Make Dan Deputy/ }));
    await status(/Dan Deputy .* is now the captain of Beta/);
    fireEvent.click(screen.getByRole('button', { name: 'Revoke' }));
    expect((await screen.findByRole('alertdialog')).textContent).toMatch(/Revoke Dan Deputy/);
    await answerConfirm('Revoke');
    await status(/Dan Deputy .* is no longer the captain of Beta/);
    expect(writes()).toEqual([
      { rpc: 'assign_captain', args: { p_entry: 'e2', p_user: 'u-dan', p_replace: true } },
      { rpc: 'revoke_captain', args: { p_entry: 'e2' } },
    ]);
  });
});
