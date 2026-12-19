// @vitest-environment jsdom
// Group: frontend-components. The captain's workspace ("Your team", /captain): the team comes from the captain's own
// assignments and lives in the address; Squad shows exactly that team's roster places as cards (never another team's,
// another season's or a stale answer), a card opens a sheet that saves only the allow-listed fields through
// captain_update_roster_player (keeping empty card values empty), a past season is read only, and Team shows the
// team's details. Against an in-memory Data API fake; the real path is CaptainWorkspace.local.test.jsx (rosters group).
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { menuButton, pick } from '../../ui/__tests__/pick';

const db = { tables: {}, rpcError: null, rosterError: null, slowEntry: null };
const auth = { roles: ['captain'] };
const rpc = vi.fn(async () => ({ data: null, error: db.rpcError }));

function seed({ roster = true, pastSeason = false } = {}) {
  db.tables = {
    divisions: [{ id: 'd1', name: 'Freshers', slug: 'freshers', sort_order: 1 }, { id: 'd2', name: 'Empty Division', sort_order: 2 }],
    seasons: [{ id: 's1', division_id: 'd1', name: '2026', slug: '2026', is_current: true, sort_order: 2 }, { id: 's0', division_id: 'd1', name: '2025', slug: '2025', status: 'completed', is_current: false, sort_order: 1 }],
    // A captain's assignments, each with its team entry and season (the team record is what is shown).
    captain_assignments: [
      { id: 'r1', user_id: 'c1', team_entry: { id: 'e1', team_id: 't1', season_id: 's1', season: { id: 's1', name: '2026', is_current: true, status: 'active', archived_at: null, division: { id: 'd1', name: 'Freshers' } } } },
      { id: 'r2', user_id: 'c2', team_entry: { id: 'e2', team_id: 't2', season_id: 's1', season: { id: 's1', name: '2026', is_current: true, status: 'active', archived_at: null, division: { id: 'd1', name: 'Freshers' } } } },
      ...(pastSeason ? [{ id: 'r0', user_id: 'c1', team_entry: { id: 'e0', team_id: 't1', season_id: 's0', season: { id: 's0', name: '2025', is_current: false, status: 'completed', archived_at: null, division: { id: 'd1', name: 'Freshers' } } } }] : []),
    ],
    teams: [{ id: 't1', name: 'Alpha', logo_url: 'https://img/alpha.png', team_color: '#112233' }, { id: 't2', name: 'Beta', logo_url: null, team_color: null }],
    team_entries: [{ id: 'e1', team_id: 't1', season_id: 's1' }, { id: 'e2', team_id: 't2', season_id: 's1' }, { id: 'e0', team_id: 't1', season_id: 's0' }],
    // (e0 is Alpha's earlier season)
    roster_memberships: [
      ...(roster ? [
        { id: 'm1', team_entry_id: 'e1', jersey_number: 9, position: 'ST', player: { id: 'p1', first_name: 'Ada', last_name: 'Striker', image_url: null, overall_rating: 70, attributes: {} } },
        { id: 'm2', team_entry_id: 'e1', jersey_number: 1, position: 'GK', player: { id: 'p2', first_name: 'Bea', last_name: 'Keeper', image_url: null, overall_rating: 65, attributes: { stats: { Pace: { total: 81, sprint: 79 } }, bio: { preferredFoot: 'Left' }, playStyle: 'Power Shot', extra: 1 } } },
      ] : []),
      // Another team's player in the same season, and the same team's player in an earlier season.
      { id: 'm-other-team', team_entry_id: 'e2', jersey_number: 7, position: 'CM', player: { id: 'p3', first_name: 'Wrong', last_name: 'Team', image_url: null, overall_rating: 60, attributes: {} } },
      { id: 'm-old-season', team_entry_id: 'e0', jersey_number: 4, position: 'CB', player: { id: 'p4', first_name: 'Wrong', last_name: 'Season', image_url: null, overall_rating: 60, attributes: {} } },
    ],
  };
  db.rpcError = null;
  db.rosterError = null;
  db.slowEntry = null;
  auth.roles = ['captain'];
}

function from(table) {
  const filters = [];
  const ins = [];
  let single = false;
  let range = null;
  const rows = () => db.tables[table].filter((r) => filters.every(([c, v]) => r[c] === v) && ins.every(([c, vs]) => vs.includes(r[c])));
  const withTeam = (entry) => {
    const season = db.tables.seasons.find((row) => row.id === entry.season_id);
    return { ...entry, season: { ...season, division: db.tables.divisions.find((row) => row.id === season.division_id) },
      team: db.tables.teams.find((row) => row.id === entry.team_id) };
  };
  const b = {
    select: () => b, order: () => b,
    eq: (c, v) => { filters.push([c, v]); return b; },
    in: (c, vs) => { ins.push([c, vs]); return b; },
    maybeSingle: () => { single = true; return b; },
    range: (start, end) => { range = [start, end + 1]; return b; },
    then: (resolve, reject) => {
      const slow = table === 'roster_memberships' && db.slowEntry && filters.some(([c, v]) => c === 'team_entry_id' && v === db.slowEntry);
      return (slow ? new Promise((r) => setTimeout(r, 60)) : Promise.resolve()).then(() => {
        if (table === 'roster_memberships' && db.rosterError) return { data: null, error: db.rosterError };
        // The captain's own assignments only, as row level security returns them.
        let visible = rows();
        if (table === 'captain_assignments') visible = visible.map((assignment) => ({ ...assignment, team_entry: withTeam(assignment.team_entry) }));
        if (table === 'team_entries') visible = visible.map(withTeam);
        if (range) visible = visible.slice(...range);
        return { data: single ? visible[0] ?? null : visible, error: null };
      }).then(resolve, reject);
    },
  };
  return b;
}

vi.mock('../../../lib/supabase', () => ({ supabase: { from: (t) => from(t), rpc: (...a) => rpc(...a), auth: { getSession: async () => ({ data: { session: null } }) } } }));
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'c1' }, roles: auth.roles, hasRole: (r) => auth.roles.includes(r) }) }));


import { CaptainWorkspace } from '../../../pages/CaptainWorkspace';
import { attributesForSave, fromMember } from '../../../lib/captainRoster';

beforeEach(() => { seed(); rpc.mockClear(); });
afterEach(cleanup);

function Where() { return <output data-testid="at">{useLocation().pathname}</output>; }
const open = (path = '/captain') => render(<MemoryRouter initialEntries={[path]}>
  <Routes><Route path="/captain/*" element={<><CaptainWorkspace /><Where /></>} /></Routes></MemoryRouter>);
const card = (name) => screen.findByRole('button', { name: new RegExp(`^${name}`) });

describe('Your team: Squad', () => {
  it('opens on the captain\'s current team and shows only its roster as cards', async () => {
    open();
    await card('Ada Striker');
    expect(screen.getByRole('button', { name: /^Bea Keeper/ })).toBeTruthy();
    expect(screen.queryByText(/Wrong Team|Wrong Season/)).toBeNull();
    expect(screen.getByTestId('at').textContent).toBe('/captain/e1/squad');
    expect(screen.queryByText(/email/i)).toBeNull();
  });

  it('saves allow-listed fields of one player through the captain RPC, and only that one', async () => {
    open();
    fireEvent.click(await card('Ada Striker'));
    const sheet = await screen.findByRole('dialog', { name: /Ada Striker/ });
    fireEvent.change(within(sheet).getByLabelText('Jersey'), { target: { value: '10' } });
    fireEvent.change(within(sheet).getByLabelText('Overall'), { target: { value: '81' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
    const [name, args] = rpc.mock.calls[0];
    expect(name).toBe('captain_update_roster_player');
    expect(args).toMatchObject({ p_membership_id: 'm1', p_position: 'ST', p_jersey_number: 10, p_overall_rating: 81, p_image_url: '', p_attributes: {} });
    expect(Object.keys(args).sort()).toEqual(['p_attributes', 'p_image_url', 'p_jersey_number', 'p_membership_id', 'p_overall_rating', 'p_position']);
    expect(await within(sheet).findByText('Ada Striker is saved.')).toBeTruthy();
  });

  it('shows a stat, a position and a play style chosen from menus in the saved attributes', async () => {
    open();
    fireEvent.click(await card('Ada Striker'));
    const sheet = await screen.findByRole('dialog', { name: /Ada Striker/ });
    pick('Position', 'CAM');
    fireEvent.change(within(sheet).getByLabelText('Pace'), { target: { value: '77' } });
    fireEvent.click(within(sheet).getByRole('radio', { name: 'Left' }));
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_position: 'CAM', p_attributes: { stats: { Pace: { total: 77 } }, bio: { preferredFoot: 'Left' } } });
  });

  it('shows the database\'s refusal instead of claiming success', async () => {
    db.rpcError = { message: 'Player is not part of your assigned roster' };
    open();
    fireEvent.click(await card('Ada Striker'));
    const sheet = await screen.findByRole('dialog', { name: /Ada Striker/ });
    fireEvent.change(within(sheet).getByLabelText('Jersey'), { target: { value: '10' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
    expect((await within(sheet).findByRole('alert')).textContent).toMatch(/not part of your assigned roster/);
    expect(screen.queryByText(/is saved/)).toBeNull();
  });

  it('refuses a rating outside 1 to 99 before asking the database', async () => {
    open();
    fireEvent.click(await card('Ada Striker'));
    const sheet = await screen.findByRole('dialog', { name: /Ada Striker/ });
    fireEvent.change(within(sheet).getByLabelText('Overall'), { target: { value: '0' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
    // The field clamps on leaving; a typed 0 is held until then, and the form refuses it.
    expect(rpc).not.toHaveBeenCalled();
  });

  it('says so when the team has no players this season', async () => {
    seed({ roster: false });
    open();
    expect(await screen.findByText(/The squad is empty/)).toBeTruthy();
  });

  it('shows an error, not someone else\'s players, when the roster cannot be loaded', async () => {
    db.rosterError = { message: 'permission denied for table roster_memberships' };
    open();
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Wrong/ })).toBeNull();
  });

  it('keeps empty card values empty and the values that exist when a card is saved', () => {
    const bea = fromMember({ id: 'm2', first_name: 'Bea', last_name: 'Keeper', overall_rating: 65, attributes: db.tables.roster_memberships[1].player.attributes });
    expect(bea.stats.Pace).toBe('81');
    expect(bea.preferredFoot).toBe('Left');
    expect(attributesForSave(bea).value).toEqual(db.tables.roster_memberships[1].player.attributes);
    expect(attributesForSave({ ...bea, stats: { ...bea.stats, Shooting: '70' } }).value).toEqual({
      stats: { Pace: { total: 81, sprint: 79 }, Shooting: { total: 70 } }, bio: { preferredFoot: 'Left' }, playStyle: 'Power Shot', extra: 1,
    });
  });

  it('lets a captain with several teams switch between them, and opens a past season read only', async () => {
    seed({ pastSeason: true });
    open();
    await card('Ada Striker');
    fireEvent.click(menuButton('Your team'));
    expect((await screen.findAllByRole('menuitemradio')).map((o) => o.textContent.replace('✓', ''))).toEqual(['AlphaFreshers 2026', 'AlphaFreshers 2025 (past)']);
    fireEvent.click(screen.getByRole('menuitemradio', { name: /past/ }));
    expect(await screen.findByText(/past season: you can look at the squad but not change it/i)).toBeTruthy();
    expect(screen.getByTestId('at').textContent).toBe('/captain/e0/squad');
    fireEvent.click(await card('Wrong Season'));
    expect(within(await screen.findByRole('dialog')).queryByRole('button', { name: 'Save' })).toBeNull();
  });
});

describe('Your team: the other pages', () => {
  it('Team shows the team\'s own details and offers the one edit', async () => {
    open('/captain/e1/team');
    expect(await screen.findByRole('heading', { level: 1, name: 'Team' })).toBeTruthy();
    expect(screen.getByText('#112233')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Edit team details' }));
    expect((await screen.findByLabelText('Team name')).value).toBe('Alpha');
    expect(screen.getByLabelText('Short name')).toBeTruthy();
  });

  it('a past season\'s Team page has no edit action', async () => {
    seed({ pastSeason: true });
    open('/captain/e0/team');
    expect(await screen.findByText(/past season: the team details can be read/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Edit team details' })).toBeNull();
  });

  it('names the pages Squad, Signings, Lineups and Team, and never "Team builder"', async () => {
    open();
    await card('Ada Striker');
    for (const name of ['Squad', 'Signings', 'Lineups', 'Team']) expect(screen.getAllByRole('link', { name }).length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toMatch(/team builder/i);
  });

  it('a user with no team is told so; a dictator is pointed to the dashboard', async () => {
    db.tables.captain_assignments = [];
    open();
    expect(await screen.findByText(/not the captain of a team yet/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: /dictator dashboard/i })).toBeNull();
    cleanup();
    auth.roles = ['dictator'];
    open();
    expect((await screen.findByRole('link', { name: /dictator dashboard/i })).getAttribute('href')).toBe('/dictator');
  });

  it('lets a Dictator switch to teams without a captain assignment and keeps the team in the URL', async () => {
    auth.roles = ['dictator'];
    db.tables.captain_assignments = [];
    open('/captain/e2/squad');
    expect(await screen.findByText('Managing Beta as Dictator')).toBeTruthy();
    expect(await card('Wrong Team')).toBeTruthy();
    expect(screen.getByRole('link', { name: /back to dictator dashboard/i }).getAttribute('href')).toBe('/dictator/freshers/2026/teams/e2');
    pick('Choose a team', /^Alpha.*2026/);
    expect(await card('Ada Striker')).toBeTruthy();
    expect(screen.getByTestId('at').textContent).toBe('/captain/e1/squad');
  });

  it('does not open a different team when a Dictator link names a missing entry', async () => {
    auth.roles = ['dictator'];
    open('/captain/missing/squad');
    expect(await screen.findByText('This team entry is unavailable.')).toBeTruthy();
    expect(screen.getByTestId('at').textContent).toBe('/captain/missing/squad');
    expect(screen.queryByRole('button', { name: /^Ada Striker/ })).toBeNull();
  });

  it('keeps unassigned teams outside the captain workspace for a regular captain', async () => {
    open('/captain/e2/squad');
    expect(await card('Ada Striker')).toBeTruthy();
    expect(screen.getByTestId('at').textContent).toBe('/captain/e1/squad');
    expect(screen.queryByRole('button', { name: /^Wrong Team/ })).toBeNull();
  });
});
