// @vitest-environment jsdom
// Group: frontend-components. The dictator's dashboard by address and by role. A dictator lands on the current
// season's Overview, every job is a link with its own address that survives a reload, an unknown page leads back to
// Overview, and the division and season come from the address. A scorer, a captain, an editor,
// a normal user and the retired legacy admin value get no dashboard at all (row level security refuses their writes
// anyway). The old "Players" tab is gone.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

const state = vi.hoisted(() => ({ roles: ['dictator'], mounts: 0 }));
const DIVISIONS = [
  { id: 'd1', slug: 'harbor-league', name: 'Harbor League', short_name: 'HL', visibility: 'public', archived_at: null, sort_order: 1 },
  { id: 'd2', slug: 'ridge-cup', name: 'Ridge Cup', short_name: 'RC', visibility: 'public', archived_at: null, sort_order: 2 },
];
const SEASONS = {
  d1: [{ id: 's1', slug: '2026', name: '2026', is_current: true, division_id: 'd1' }, { id: 's0', slug: '2025', name: '2025', is_current: false, division_id: 'd1' }],
  d2: [{ id: 's2', slug: '2026', name: '2026', is_current: true, division_id: 'd2' }],
};
vi.mock('../../lib/supabase', () => {
  // A query that answers with the divisions, or the seasons of the division it was filtered to.
  const query = (table) => {
    const filters = {};
    const builder = {
      select: () => builder, is: () => builder, order: () => builder,
      eq: (column, value) => { filters[column] = value; return builder; },
      then: (resolve) => resolve({ data: table === 'divisions' ? DIVISIONS : SEASONS[filters.division_id] ?? [], error: null }),
    };
    return builder;
  };
  return { supabase: { from: query, rpc: async () => ({ data: [], error: null }) } };
});
vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u1' }, roles: state.roles, hasRole: (r) => Boolean(state.roles?.includes(r)), signOut: vi.fn() }),
}));
vi.mock('../../components/admin/matches/MatchesPage', () => ({ default: () => <p>matches page</p> }));
vi.mock('../../components/admin/ManageNews', () => ({ default: () => null }));

vi.mock('../../components/admin/ManageScorers', () => ({ default: ({ kind = 'scorer' }) => <p>{kind === 'referee' ? 'referees panel' : 'scorers panel'}</p> })); // eslint-disable-line react/prop-types
vi.mock('../../components/admin/ManageRoles', () => ({ default: () => null }));
vi.mock('../../components/admin/ManageDivisions', async (importOriginal) => ({ ...(await importOriginal()), default: () => <p>divisions panel</p> }));
vi.mock('../../components/admin/teams/TeamsWorkspace', () => ({ default: () => <p>teams panel</p> }));
vi.mock('../../components/admin/teams/CaptainApplications', () => ({ CaptainApplications: ({ season }) => <p>captains of {season.id}</p> }));
vi.mock('../../components/admin/teams/TeamingWorkspace', () => ({ TeamingWorkspace: ({ season }) => <p>teaming of {season.id}</p> }));
vi.mock('../../components/admin/competition/CompetitionWorkspace', () => ({ default: ({ season }) => <p>stages of {season.id}</p> }));
vi.mock('../../components/admin/ManageRules', () => ({ default: ({ season }) => <p>rules of {season.id}</p> }));
vi.mock('../../components/admin/AuditHistory', () => ({ default: () => <p>audit panel</p> }));
vi.mock('../../components/admin/AccountMatches', () => ({ default: () => <p>account matches</p> }));
vi.mock('../../components/admin/ManualLink', () => ({ default: () => null }));
vi.mock('../../components/admin/ManageHome', () => ({ default: () => null }));
vi.mock('../../components/admin/SeasonOverview', async () => {
  const { useEffect } = await import('react');
  const { PageHeader } = await import('../../components/admin/kit');
  // Counts its mounts: another season must swap the page's content in place, not mount it again.
  return { default: function Overview() { useEffect(() => { state.mounts += 1; }, []); return <><PageHeader title="Overview" /><p>overview panel</p></>; } };
});
vi.mock('../../components/admin/registration/RegistrationWorkspace', async () => {
  const { useEffect } = await import('react');
  const { PageHeader } = await import('../../components/admin/kit');
  // Counts its mounts: another season must swap the page's content in place, not mount it again.
  return { default: function Registration({ season }) { useEffect(() => { state.mounts += 1; }, []); return <><PageHeader title="Registration" /><p>registration of {season.id}</p></>; } };
});

import { AdminDashboard } from '../AdminDashboard';

afterEach(cleanup);

function Where() { return <output aria-label="address">{useLocation().pathname}</output>; }
const open = (path) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes><Route path="/dictator/*" element={<><AdminDashboard /><Where /></>} /></Routes>
  </MemoryRouter>,
);
const address = () => screen.getByRole('status', { name: 'address' }).textContent;
const menu = () => screen.getAllByRole('navigation', { name: 'Sections' })[0];
const linkNames = () => within(menu()).queryAllByRole('link').map((l) => l.textContent.trim().toLowerCase());

describe('the dictator dashboard', () => {
  it('opens on the current season\'s Overview of the first division', async () => {
    state.roles = ['dictator'];
    open('/dictator');
    expect(await screen.findByText('overview panel')).toBeTruthy();
    await waitFor(() => expect(address()).toBe('/dictator/harbor-league/2026/overview'));
    expect(screen.getByRole('button', { name: 'Division: Harbor League' })).toBeTruthy();
    // The Overview is always the current season: it has no season menu, and no workspace name stands in the bar.
    expect(screen.queryByRole('button', { name: /^Season:/ })).toBeNull();
    expect(screen.queryByText('Dictator', { selector: 'p:not(.sr-only)' })).toBeNull();
  });

  it('lists every job as a link with its own address', async () => {
    state.roles = ['dictator'];
    open('/dictator/harbor-league/2026/overview');
    await screen.findByText('overview panel');
    expect(linkNames()).toEqual(['overview', 'registration', 'captains', 'teaming', 'teams', 'matches', 'stages and brackets', 'rules', 'fantasy', 'share', 'divisions', 'people', 'site', 'sign-in access', 'media', 'partner feed', 'audit']);
    expect(within(menu()).getByRole('link', { name: 'Teams' }).getAttribute('href')).toBe('/dictator/harbor-league/2026/teams');
    expect(within(menu()).getByRole('link', { name: 'Partner feed' }).getAttribute('href')).toBe('/dictator/club/partner-feed');
    expect(within(menu()).getByRole('link', { name: 'Audit' }).getAttribute('href')).toBe('/dictator/club/audit');
  });

  it('opens captain applications and teaming for the chosen season', async () => {
    state.roles = ['dictator'];
    open('/dictator/harbor-league/2025/captains');
    expect(await screen.findByText('captains of s0')).toBeTruthy();
    fireEvent.click(within(menu()).getByRole('link', { name: 'Teaming' }));
    expect(await screen.findByText('teaming of s0')).toBeTruthy();
    expect(address()).toBe('/dictator/harbor-league/2025/teaming');
  });

  it('opens the stages and brackets for the season named in the address', async () => {
    state.roles = ['dictator'];
    open('/dictator/harbor-league/2025/competition');
    expect(await screen.findByText('stages of s0')).toBeTruthy();
    expect(within(menu()).getByRole('link', { name: 'Stages and brackets' }).getAttribute('href')).toBe(address());
  });

  it('follows the menu, and an address opens its page directly with its season', async () => {
    state.roles = ['dictator'];
    open('/dictator/harbor-league/2025/teams');
    expect(await screen.findByText('teams panel')).toBeTruthy();
    // Rules are always the current season's: an address naming another season leads there.
    fireEvent.click(within(menu()).getByRole('link', { name: 'Rules' }));
    expect(await screen.findByText('rules of s1')).toBeTruthy();
    await waitFor(() => expect(address()).toBe('/dictator/harbor-league/2026/rules'));
    expect(screen.queryByRole('button', { name: /^Season:/ })).toBeNull();
    cleanup();
    open('/dictator/harbor-league/2025/rules');
    await waitFor(() => expect(address()).toBe('/dictator/harbor-league/2026/rules'));
    cleanup();
    open('/dictator/harbor-league/2025/overview');
    await waitFor(() => expect(address()).toBe('/dictator/harbor-league/2026/overview'));
    cleanup();
    open('/dictator/harbor-league/2025/rules');
    await screen.findByText('rules of s1');
    fireEvent.click(within(menu()).getByRole('link', { name: 'Teams' }));
    expect(await screen.findByText('teams panel')).toBeTruthy();
    expect(address()).toBe('/dictator/harbor-league/2026/teams');
    fireEvent.click(within(menu()).getByRole('link', { name: 'People' }));
    expect(await screen.findByText('scorers panel')).toBeTruthy();
    expect(screen.getByText('referees panel')).toBeTruthy();
    expect(screen.getByText('account matches')).toBeTruthy();
    fireEvent.click(within(menu()).getByRole('link', { name: 'Divisions' }));
    expect(await screen.findByText('divisions panel')).toBeTruthy();
    cleanup();
    open('/dictator/ridge-cup/2026/registration/review');
    expect(await screen.findByText('registration of s2')).toBeTruthy();
  });

  it('leads each old address to the page that now holds its job', async () => {
    state.roles = ['dictator'];
    for (const [from, to] of [
      ['/dictator/harbor-league/2025/fixtures', '/dictator/harbor-league/2025/matches/fixtures'],
      ['/dictator/harbor-league/2026/live', '/dictator/harbor-league/2026/matches/live'],
      ['/dictator/club/scorers', '/dictator/club/people'],
      ['/dictator/club/access', '/dictator/club/people'],
      ['/dictator/club/news', '/dictator/club/site'],
    ]) {
      open(from);
      await waitFor(() => expect(address(), from).toBe(to));
      cleanup();
    }
  });

  it('leads an unknown page or season back to a real one', async () => {
    state.roles = ['dictator'];
    open('/dictator/harbor-league/2026/nonsense');
    await screen.findByText('overview panel');
    await waitFor(() => expect(address()).toBe('/dictator/harbor-league/2026/overview'));
    cleanup();
    open('/dictator/harbor-league/1999/teams');
    await screen.findByText('teams panel');
    await waitFor(() => expect(address()).toBe('/dictator/harbor-league/2026/teams'));
  });

  it('chooses from the division menu in the bar and keeps the page, on the division\'s current season', async () => {
    state.roles = ['dictator'];
    open('/dictator/harbor-league/2025/teams');
    await screen.findByText('teams panel');
    fireEvent.click(screen.getByRole('button', { name: 'Division: Harbor League' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('menuitemradio', { name: /^Ridge Cup/ }));
    await waitFor(() => expect(address()).toBe('/dictator/ridge-cup/2026/teams'));
  });

  it('chooses from the season menu beside the title of a page that changes by season, swapping it in place', async () => {
    state.roles = ['dictator'];
    state.mounts = 0;
    open('/dictator/harbor-league/2026/registration');
    await screen.findByText('registration of s1');
    fireEvent.click(screen.getByRole('button', { name: 'Season: 2026' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: /^2025/ }));
    await waitFor(() => expect(address()).toBe('/dictator/harbor-league/2025/registration'));
    expect(await screen.findByText('registration of s0')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Season: 2025' })).toBeTruthy();
    expect(state.mounts).toBe(1);
  });
});

describe('the dashboard by role', () => {
  it('gives a captain, an editor, a normal user and a scorer no dictator dashboard at all', async () => {
    for (const roles of [['scorer'], ['captain'], ['editor'], [], ['scorer', 'captain', 'editor']]) {
      state.roles = roles;
      open('/dictator/harbor-league/2026/overview');
      expect(await screen.findByText(/403 forbidden/i), roles.join()).toBeTruthy();
      expect(screen.queryByText('overview panel')).toBeNull();
      expect(screen.queryByRole('navigation', { name: 'Sections' })).toBeNull();
      cleanup();
    }
  });

  it('treats the retired legacy admin value as nothing: it is not a role', async () => {
    state.roles = ['admin'];
    open('/dictator/club/divisions');
    expect(await screen.findByText(/403 forbidden/i)).toBeTruthy();
    expect(screen.queryByText('divisions panel')).toBeNull();
  });

  it('shows a waiting state until the grants are known, never the forbidden page first', () => {
    state.roles = null;
    open('/dictator');
    expect(screen.getByRole('status', { name: 'Verifying clearance' })).toBeTruthy();
    expect(screen.queryByText(/403 forbidden/i)).toBeNull();
  });
});
