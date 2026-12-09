// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { TeamOffers } from '../TeamOffers';
import { JoinTeam } from '../JoinTeam';
import Signings from '../../../components/captain/Signings';
import LineupsPage from '../../../components/captain/LineupsPage';
import { TeamingWorkspace } from '../../../components/admin/teams/TeamingWorkspace';
import { ConfirmProvider } from '../../../components/admin/kit';

const { fetchApi } = vi.hoisted(() => ({ fetchApi: vi.fn() }));
// No Supabase client in these tests (CI has no Supabase environment values).
vi.mock('../../../lib/supabase', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) }, from: () => ({ select: () => ({ eq: () => ({ data: [], error: null }) }) }) } }));
vi.mock('../../../hooks/useApi', () => ({ fetchApi }));
vi.mock('../../../components/captain/scope', () => ({
  useCaptainScope: () => ({ current: { entry: 'entry', season: { name: '2026', division: { name: 'Freshers' } } }, where: {}, path: (page, sub) => `/captain/entry/${page}${sub ? `/${sub}` : ''}` }),
  teamNote: () => 'Freshers 2026',
}));
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'player' }, loading: false }) }));
afterEach(() => { cleanup(); fetchApi.mockReset(); });

it('shows a pending invite, accepts it and shows the persisted team on reload', async () => {
  const endpoint = '/registration/offers?division=league&season=2026';
  const initial = { window: { teaming_open: true }, place: null, teams: [], squad_max: 12,
    offers: [{ id: 'invite', team: 'Harbour', direction: 'invite', status: 'pending' }] };
  fetchApi.mockResolvedValueOnce({ data: initial })
    .mockResolvedValueOnce({ data: { membership_id: 'place' } })
    .mockResolvedValueOnce({ data: { ...initial, place: { team: 'Harbour' }, offers: [] } });
  render(<TeamOffers endpoint={endpoint} />);
  fireEvent.click(await screen.findByRole('button', { name: /^Your team.*invited you/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Accept Harbour' }));
  expect(await screen.findByText('You joined the team.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /^Your team/ }));
  expect(within(await screen.findByRole('list', { name: 'Your team' })).getByText('Harbour')).toBeTruthy();
  expect(fetchApi).toHaveBeenCalledWith('/registration/offers/invite', { method: 'POST', body: '{"action":"accept"}' });
});

it('joins through a live link and uses a neutral state for an unavailable one', async () => {
  const team = { state: 'active', team: 'Harbour', division: 'League', season: '2026', division_slug: 'league', season_slug: '2026', teaming_open: true };
  fetchApi.mockResolvedValueOnce({ data: team }).mockResolvedValueOnce({ data: { membership_id: 'place' } });
  const page = (path) => render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/join/:token" element={<JoinTeam />} /></Routes></MemoryRouter>);
  const active = page('/join/example');
  fireEvent.click(await screen.findByRole('button', { name: 'Join Harbour' }));
  expect(await screen.findByText('You joined Harbour.')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'View registration' }).getAttribute('href')).toBe('/league/2026/registration');
  expect(fetchApi).toHaveBeenCalledWith('/join/example', { method: 'POST' });
  active.unmount();
  fetchApi.mockResolvedValueOnce({ data: { state: 'unavailable' } });
  page('/join/unavailable');
  expect(await screen.findByText('This join link is unavailable.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Join Harbour' })).toBeNull();
});

it('shows public free agents and invites the selected player for the captain’s squad', async () => {
  const endpoint = '/captain/squads/entry';
  let invited = false;
  const player = { player_id: 'player', name: 'Ada', position: 'CM', positions: ['CM', 'ST'], looking_for: 'A wing team', career: [{ team: 'Owls', season: '2025' }], goals: 3, assists: 1, phone: 'private-phone' };
  fetchApi.mockImplementation(async (path) => {
    if (path === `${endpoint}/rules`) return { data: [{ id: 'r1', kind: 'roll_prefix_min', label: 'At least 2 players with a roll number starting 2026', have: 1, target: 2, ok: false }] };
    if (path === '/captain/entries/entry/lineup-fixtures') return { data: [{ match_id: 'm1', date: '2026-12-20T10:00:00Z', opponent: 'Owls', home: true, lineup_status: 'draft' }] };
    if (path === `${endpoint}/pool`) return { data: [player] };
    if (path === `${endpoint}/invites`) { invited = true; return { data: { id: 'invite' } }; }
    const offers = invited ? [{ id: 'invite', direction: 'invite', status: 'pending', player }] : [];
    return { data: { entry: { name: 'Harbour' }, window: { teaming_open: true }, squad: [], offers, links: [], squad_min: 7, squad_max: 12 } };
  });
  const lineups = render(<MemoryRouter><ConfirmProvider><LineupsPage /></ConfirmProvider></MemoryRouter>);
  expect((await screen.findByRole('link', { name: /vs Owls/ })).getAttribute('href')).toBe('/captain/entry/lineups/m1');
  lineups.unmount();
  render(<MemoryRouter initialEntries={['/captain/entry/signings']}>
    <Routes><Route path="/captain/entry/signings" element={<ConfirmProvider><Signings /></ConfirmProvider>} /></Routes>
  </MemoryRouter>);
  expect(await screen.findByText('1 of 2 so far')).toBeTruthy();
  expect(screen.getByText('Not yet')).toBeTruthy();
  fireEvent.click(await screen.findByRole('button', { name: /^Ada/ }));
  const dialog = screen.getByRole('dialog', { name: 'Ada' });
  expect(within(dialog).queryByText('private-phone')).toBeNull();
  expect(within(dialog).getByText('CM, ST')).toBeTruthy();
  expect(within(dialog).getByText('Owls, 2025')).toBeTruthy();
  expect(within(dialog).getByText('A wing team')).toBeTruthy();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Invite player' }));
  expect(within(await screen.findByRole('list', { name: 'Invitations sent' })).getByText('Ada')).toBeTruthy();
  expect(fetchApi).toHaveBeenCalledWith(`${endpoint}/invites`, { method: 'POST', body: '{"player_id":"player"}' });
});

it('places selected unplaced players only after the dictator chooses and confirms the team', async () => {
  const endpoint = '/admin/seasons/season/registration/unplaced';
  const initial = { squad_min: 7, squad_max: 12, teams: [{ team_entry_id: 'entry', name: 'Harbour', squad_count: 6 }],
    players: [{ player_id: 'player', name: 'Ada', card: { first_name: 'Ada' } }] };
  fetchApi.mockResolvedValueOnce({ data: initial })
    .mockResolvedValueOnce({ data: [{ player_id: 'player', status: 'placed' }] })
    .mockResolvedValueOnce({ data: { ...initial, players: [] } });
  render(<MemoryRouter><ConfirmProvider><TeamingWorkspace season={{ id: 'season' }} /></ConfirmProvider></MemoryRouter>);
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Select Ada' }));
  fireEvent.click(screen.getByRole('button', { name: /^Place on team/ }));
  fireEvent.click(screen.getByRole('menuitemradio', { name: /^Harbour/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Place 1 selected' }));
  expect(fetchApi).toHaveBeenCalledTimes(1);
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Place on team' }));
  expect(await screen.findByText('Everyone registered for this season has a team.')).toBeTruthy();
  expect(fetchApi).toHaveBeenCalledWith(`${endpoint}/place`, { method: 'POST', body: '{"placements":[{"player_id":"player","team_entry_id":"entry"}]}' });
});

it('lets a free agent leave a note, or ask to be placed instead of listed', async () => {
  const base = '/registration/offers?division=league&season=2026';
  const scouting = '/registration/scouting?division=league&season=2026';
  const initial = { window: { teaming_open: true }, place: null, teams: [], squad_max: 12, offers: [] };
  let saved = { looking_for: null, listed: true };
  fetchApi.mockImplementation(async (path, options = {}) => {
    if (path === scouting && options.method === 'PUT') { saved = JSON.parse(options.body); return { data: saved }; }
    if (path === scouting) return { data: saved };
    return { data: initial };
  });
  render(<TeamOffers endpoint={base} />);
  fireEvent.click(await screen.findByRole('button', { name: /^How captains see you/ }));
  const panel = within(await screen.findByRole('dialog', { name: 'How captains see you' }));
  fireEvent.change(await panel.findByLabelText('What are you looking for?'), { target: { value: ' A wing team ' } });
  fireEvent.click(panel.getByRole('button', { name: 'Save' }));
  expect(await panel.findByText('Saved.')).toBeTruthy();
  expect(saved).toEqual({ looking_for: 'A wing team', listed: true });
  fireEvent.click(panel.getByRole('radio', { name: 'Place me' }));
  expect(panel.queryByLabelText('What are you looking for?')).toBeNull();
  fireEvent.click(panel.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(saved.listed).toBe(false));
});
