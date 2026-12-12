// @vitest-environment jsdom
// Group: match-operations. The referee's phone screen (SL-125) against a stand-in API: it reads the referee's own match
// read and shows only the clock and the bookings (no goal, substitution, shoot-out or result controls; the score is read
// only); a booking is one tap on Yellow or Red and one on the player, sent as one card event at the clock's minute; Undo
// voids it; a booking opens to be corrected among the two cards only; at full time the screen leaves the result to the
// scorer; a booking with no connection is kept on the phone and sent again with the same action id; a refusal says the
// referee is not assigned; and the list reads the referee's matches.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

vi.mock('../../../lib/api', () => ({ API_BASE_URL: 'http://api.test' }));
vi.mock('../../../lib/supabase', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'tok' } } }) } } }));
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ signOut: vi.fn() }) }));
const { RefereeWorkspace } = await import('../../../pages/RefereeWorkspace');

const team = (id, name) => ({ id, name, short_name: null, logo_url: null, team_color: null });
const baseMatch = (over = {}) => ({
  id: 'm1', status: 'live', date: '2026-12-08T10:00:00Z', minute: "20'", period: 'first_half', half_minutes: 45, period_started_at: null, period_elapsed_seconds: 1170,
  home_score: 1, away_score: 0, home_penalties: null, away_penalties: null, result_kind: 'played', result_reason: null,
  home_team_id: 't1', away_team_id: 't2', home: team('t1', 'Reds'), away: team('t2', 'Blues'),
  season: { id: 's1', slug: '2026', name: '2026' }, division: { slug: 'summit', name: 'Summit Trophy' }, ...over,
});
const players = [
  { id: 'p1', name: 'Ada Striker', jersey_number: 9, position: 'ST', team_id: 't1' },
  { id: 'p3', name: 'Cy Keeper', jersey_number: 1, position: 'GK', team_id: 't2' },
];
const goal = { id: 'g1', team_id: 't1', kind: 'goal', player_id: 'p1', assist_player_id: null, minute: 5, added_minute: null, version: 1, created_at: '2026-12-08T10:05:00Z' };
const yellow = { id: 'y1', team_id: 't2', kind: 'yellow', player_id: 'p3', assist_player_id: null, minute: 14, added_minute: null, version: 1, created_at: '2026-12-08T10:14:00Z' };

const api = { list: [], detail: null, detailStatus: 200, posts: [], answers: [], paths: [] };
const json = (status, body) => ({ ok: status < 400, status, json: async () => body });

beforeEach(() => {
  localStorage.clear();
  Object.assign(api, { list: [], detail: { match: baseMatch(), events: [goal, yellow], players }, detailStatus: 200, posts: [], answers: [], paths: [] });
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    if (init.method === 'POST') {
      api.posts.push(JSON.parse(init.body));
      const next = api.answers.shift() ?? { status: 200, body: { success: true, message: 'Saved.' } };
      if (next.throws) throw new TypeError('Failed to fetch');
      return json(next.status, next.body);
    }
    api.paths.push(url.replace('http://api.test', ''));
    if (url.endsWith('/referee/matches')) return json(200, { success: true, data: api.list });
    return api.detailStatus === 200 ? json(200, { success: true, data: api.detail }) : json(api.detailStatus, { success: false, message: 'Forbidden' });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function open(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/workspaces/referee" element={<RefereeWorkspace />} />
        <Route path="/workspaces/referee/:matchId" element={<RefereeWorkspace />} />
      </Routes>
    </MemoryRouter>,
  );
}
const openMatch = async () => { open('/workspaces/referee/m1'); await screen.findByRole('heading', { name: 'Reds v Blues' }); };
const posted = () => api.posts.map((body) => Object.fromEntries(Object.entries(body).filter(([key]) => key !== 'match_id' && key !== 'action_id')));

describe('the referee screen', () => {
  it('reads the referee\'s match and shows only the clock and the bookings', async () => {
    await openMatch();
    expect(api.paths).toContain('/referee/matches/m1');
    expect(screen.getByLabelText('Score 1 to 0')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Half time' })).toBeTruthy();
    for (const name of ['Yellow card for Reds', 'Red card for Reds', 'Yellow card for Blues', 'Red card for Blues']) expect(screen.getByRole('button', { name })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Goal for/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Substitution/ })).toBeNull();
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.queryByText(/Final whistle/)).toBeNull();
    // Only the card is listed under Bookings, not the goal.
    const list = within(screen.getByRole('region', { name: 'Bookings' }));
    expect(list.getAllByRole('button')).toHaveLength(1);
    expect(list.getByText('Cy Keeper')).toBeTruthy();
  });

  it('books a player in two taps at the clock\'s minute, and Undo voids it', async () => {
    await openMatch();
    api.answers.push({ status: 200, body: { success: true, message: 'Card recorded.', event: { id: 'new', kind: 'red', team_id: 't1', player_id: 'p1', minute: 20, version: 1 } } });
    fireEvent.click(screen.getByRole('button', { name: 'Red card for Reds' }));
    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).queryByText('Cy Keeper')).toBeNull();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Book Ada Striker' }));
    await waitFor(() => expect(api.posts).toHaveLength(1));
    expect(posted()[0]).toEqual({ action: 'add_event', event: { id: expect.any(String), kind: 'red', team_id: 't1', player_id: 'p1', minute: 20, added_minute: null } });
    expect(api.posts[0].action_id).toEqual(expect.any(String));
    const area = within(screen.getByRole('region', { name: 'Book a player' }));
    fireEvent.click(await area.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(api.posts).toHaveLength(2));
    expect(posted()[1]).toEqual({ action: 'void_event', event_id: 'new', version: 1, reason: 'Undone straight after it was recorded' });
  });

  it('corrects a booking among the two cards only', async () => {
    await openMatch();
    fireEvent.click(within(screen.getByRole('region', { name: 'Bookings' })).getByRole('button'));
    const sheet = await screen.findByRole('dialog');
    fireEvent.click(within(sheet).getByRole('button', { name: /^Type/ }));
    const options = (await screen.findAllByRole('menuitemradio')).map((o) => o.textContent).join(' ');
    expect(options).toMatch(/Yellow card/);
    expect(options).toMatch(/Red card/);
    expect(options).not.toMatch(/Goal|Substitution|Missed/);
    fireEvent.click(screen.getByRole('menuitemradio', { name: /^Red card/ }));
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save correction' }));
    await waitFor(() => expect(api.posts).toHaveLength(1));
    expect(posted()[0]).toMatchObject({ action: 'edit_event', event_id: 'y1', version: 1, changes: { kind: 'red', team_id: 't2', player_id: 'p3' } });
  });

  it('leaves the result to the scorer at full time', async () => {
    api.detail = { match: baseMatch({ period: 'full_time_pending', period_elapsed_seconds: 2700 }), events: [], players };
    await openMatch();
    expect(screen.getByText('Full time. The scorer confirms the result.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Finish the match/ })).toBeNull();
    cleanup();
    // Level too: extra time, penalties or a draw are the scorer's choice.
    api.detail = { match: baseMatch({ period: 'full_time_pending', period_elapsed_seconds: 2700, home_score: 0 }), events: [], players };
    await openMatch();
    expect(screen.getByText('Full time. The scorer confirms the result.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Level at full time/ })).toBeNull();
  });

  it('keeps a booking on the phone with no connection and sends it again with the same action id', async () => {
    await openMatch();
    api.answers.push({ throws: true });
    fireEvent.click(screen.getByRole('button', { name: 'Yellow card for Blues' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Book Cy Keeper' }));
    expect(await within(screen.getByRole('region', { name: 'Book a player' })).findByText(/Saved on this phone/)).toBeTruthy();
    expect(screen.getByText('One change waiting to send.')).toBeTruthy();
    window.dispatchEvent(new Event('online'));
    await waitFor(() => expect(api.posts).toHaveLength(2));
    expect(api.posts[1].action_id).toBe(api.posts[0].action_id);
  });

  it('says so when the referee is not assigned to the match', async () => {
    api.detailStatus = 403;
    open('/workspaces/referee/m1');
    expect(await screen.findByText(/not assigned to referee this match/)).toBeTruthy();
  });

  it('lists the referee\'s matches, each opening the referee screen', async () => {
    api.list = [baseMatch({ id: 'b', status: 'scheduled' })];
    open('/workspaces/referee');
    const link = await screen.findByRole('link', { name: 'Referee Reds v Blues' });
    expect(link.getAttribute('href')).toBe('/workspaces/referee/b');
    expect(api.paths).toContain('/referee/matches');
  });
});
