// @vitest-environment jsdom
// Group: match-operations. The scorer's phone workspace against a stand-in API: the match list (grouped, empty, deep
// links), one match by its address (and a refusal), one-tap goals, later attribution, the -1 chooser, removal with a
// reason, the final whistle with a shootout, an awarded result after full time, and failed, refused and stale saves,
// after each of which the match is read again. Each action sends exactly one request to the live route, with an action
// id. Offline: a change is kept on the phone and sent later with the same action id, a reload offline shows the kept
// copy with what waits, a conflict is settled by the scorer, and a revoked scorer keeps a read-only list.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pick } from '../../ui/__tests__/pick';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

vi.mock('../../../lib/api', () => ({ API_BASE_URL: 'http://api.test' }));
vi.mock('../../../lib/supabase', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'tok' } } }) } } }));
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ signOut: vi.fn() }) }));
const { ScorerWorkspace } = await import('../../../pages/ScorerWorkspace');

const team = (id, name) => ({ id, name, short_name: null, logo_url: null, team_color: null });
const baseMatch = (over = {}) => ({
  id: 'm1', status: 'live', date: '2026-12-08T10:00:00Z', minute: "20'", period: 'first_half', half_minutes: 45, period_started_at: null, period_elapsed_seconds: 1170,
  home_score: 0, away_score: 0, home_penalties: null, away_penalties: null, result_kind: 'played', result_reason: null,
  home_team_id: 't1', away_team_id: 't2', home: team('t1', 'Reds'), away: team('t2', 'Blues'),
  season: { id: 's1', slug: '2026', name: '2026' }, division: { slug: 'summit', name: 'Summit Trophy' }, ...over,
});
const goal = (over = {}) => ({ id: 'e1', team_id: 't1', kind: 'goal', player_id: null, assist_player_id: null, minute: 12, added_minute: null, version: 1, created_at: '2026-12-08T10:12:00Z', ...over });
const players = [
  { id: 'p1', name: 'Ada Striker', jersey_number: 9, team_id: 't1' },
  { id: 'p2', name: 'Bea Winger', jersey_number: 7, team_id: 't1' },
  { id: 'p3', name: 'Cy Keeper', jersey_number: 1, team_id: 't2' },
];

const api = { list: [], detail: null, detailStatus: 200, detailThrows: false, posts: [], answers: [], reads: 0, onPost: null };
const json = (status, body) => ({ ok: status < 400, status, json: async () => body });

beforeEach(() => {
  localStorage.clear();
  Object.assign(api, { list: [], detail: { match: baseMatch(), events: [], players }, detailStatus: 200, detailThrows: false, posts: [], answers: [], reads: 0, onPost: null });
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    if (init.method === 'POST') {
      const body = JSON.parse(init.body);
      api.posts.push(body);
      const next = api.answers.shift() ?? { status: 200, body: { success: true, message: 'Saved.' } };
      if (next.throws) throw new TypeError('Failed to fetch');
      api.onPost?.(body, next);
      return json(next.status, next.body);
    }
    if (url.endsWith('/scorer/matches')) return json(200, { success: true, data: api.list });
    api.reads += 1;
    if (api.detailThrows) throw new TypeError('Failed to fetch');
    return api.detailStatus === 200 ? json(200, { success: true, data: api.detail }) : json(api.detailStatus, { success: false, message: 'Forbidden' });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function open(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/workspaces/scorer/live" element={<ScorerWorkspace />} />
        <Route path="/workspaces/scorer/:matchId" element={<ScorerWorkspace />} />
      </Routes>
    </MemoryRouter>,
  );
}
const openMatch = async () => { open('/workspaces/scorer/m1'); await screen.findByRole('heading', { name: 'Reds v Blues' }); };
const openTab = (name) => fireEvent.click(screen.getByRole('tab', { name: new RegExp(`^${name}`) }));
const posted = () => api.posts.map((body) => Object.fromEntries(Object.entries(body).filter(([key]) => key !== 'match_id' && key !== 'action_id')));

describe('the match list', () => {
  it('explains an empty list: there is no assignment yet', async () => {
    open('/workspaces/scorer/live');
    expect(await screen.findByText(/No match is assigned to you right now/)).toBeTruthy();
  });

  it('groups the assigned matches Live, Upcoming and Recent, each linking to its own address', async () => {
    api.list = [
      baseMatch({ id: 'a', status: 'completed', home_score: 2, away_score: 1 }),
      baseMatch({ id: 'b', status: 'scheduled', home: team('t3', 'Greens'), away: team('t4', 'Golds') }),
      baseMatch({ id: 'c', status: 'live', home_score: 1 }),
    ];
    open('/workspaces/scorer/live');
    const headings = (await screen.findAllByRole('heading', { level: 2 })).map((h) => h.textContent);
    expect(headings).toEqual(['Live', 'Upcoming', 'Recent']);
    expect(screen.getByRole('link', { name: 'Score Greens v Golds' }).getAttribute('href')).toBe('/workspaces/scorer/b');
    const live = screen.getByRole('region', { name: 'Live' });
    expect(within(live).getByRole('link', { name: 'Score Reds v Blues' }).getAttribute('href')).toBe('/workspaces/scorer/c');
    expect(within(live).getByRole('link', { name: 'View public match: Reds v Blues' }).getAttribute('href')).toBe('/matches/c');
    expect(within(live).getByText('1 to 0')).toBeTruthy();
  });

  it('shows an error with Try again when the list cannot load', async () => {
    fetch.mockImplementationOnce(async () => { throw new TypeError('offline'); });
    open('/workspaces/scorer/live');
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/No match is assigned/)).toBeTruthy();
  });
});

describe('one match', () => {
  it('opens by its address with its teams, clock and division', async () => {
    await openMatch();
    expect(fetch.mock.calls[0][0]).toBe('http://api.test/scorer/matches/m1');
    expect(screen.getByText('Summit Trophy · 2026')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Clock' })).getByText('Clock stopped')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Score' })).getByText('1st half')).toBeTruthy();
    openTab('Events');
    expect(screen.getByText(/Nothing recorded yet/)).toBeTruthy();
  });

  it('refuses a match the scorer is not assigned to, with no retry', async () => {
    api.detailStatus = 403;
    open('/workspaces/scorer/m1');
    expect(await screen.findByText(/You are not assigned to score this match/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('records a goal with one tap, then reads the match again and offers the scorer and Undo', async () => {
    await openMatch();
    api.answers.push({ status: 200, body: { success: true, message: 'Goal added.', event: goal({ minute: 20 }) } });
    api.onPost = () => { api.detail = { ...api.detail, match: baseMatch({ home_score: 1 }), events: [goal({ minute: 20 })] }; };
    fireEvent.click(screen.getByRole('button', { name: 'Goal for Reds' }));
    expect(await screen.findByText('Goal for Reds. Scorer not known yet.')).toBeTruthy();
    expect(posted()).toEqual([{ action: 'add_event', event: { id: expect.any(String), kind: 'goal', team_id: 't1', minute: 20 } }]);
    expect(api.posts[0].action_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(screen.getByLabelText('Score 1 to 0')).toBeTruthy();
    expect(screen.getByText(/One goal needs its scorer\./)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(posted()[1]).toEqual({ action: 'void_event', event_id: 'e1', version: 1, reason: 'Undone straight after it was recorded' }));
  });

  it('attributes a goal later from the timeline, sending the version it saw and no new goal', async () => {
    api.detail.events = [goal()];
    api.detail.match = baseMatch({ home_score: 1 });
    await openMatch();
    fireEvent.click(screen.getByRole('button', { name: /Scorer not known yet.*Add the scorer/ }));
    const sheet = await screen.findByRole('dialog', { name: 'Correct the event' });
    pick('Scorer', '9 · Ada Striker');
    pick('Assist', '7 · Bea Winger');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save correction' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(posted()).toEqual([{ action: 'edit_event', event_id: 'e1', version: 1,
      changes: { kind: 'goal', team_id: 't1', player_id: 'p1', assist_player_id: 'p2', detail: null, minute: 12, added_minute: null } }]);
  });

  it('records a substitution from the team\u2019s more button, with the player going off and the one coming on', async () => {
    await openMatch();
    fireEvent.click(screen.getByRole('button', { name: 'Substitution or missed penalty for Reds' }));
    const sheet = await screen.findByRole('dialog', { name: 'Add an event' });
    expect(within(sheet).getByRole('heading', { name: 'Substitution' })).toBeTruthy();
    expect(within(sheet).getByRole('button', { name: 'Record' }).getAttribute('aria-disabled')).toBe('true');
    pick('Going off', '9 · Ada Striker');
    pick('Coming on', '7 · Bea Winger');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Record' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(posted()).toEqual([{ action: 'add_event', event: { id: expect.any(String), kind: 'sub', team_id: 't1', player_id: 'p1', assist_player_id: 'p2', detail: null, minute: 20, added_minute: null } }]);
  });

  it('marks a goal as a penalty when correcting it', async () => {
    api.detail.events = [goal({ player_id: 'p1' })];
    api.detail.match = baseMatch({ home_score: 1 });
    await openMatch();
    fireEvent.click(screen.getByRole('button', { name: /Ada Striker.*Correct/ }));
    await screen.findByRole('dialog', { name: 'Correct the event' });
    pick('How', 'Penalty');
    fireEvent.click(screen.getByRole('button', { name: 'Save correction' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(posted()[0].changes).toMatchObject({ kind: 'goal', detail: 'penalty' });
  });

  it('records an own goal for the other side with the conceding player', async () => {
    await openMatch();
    openTab('Events');
    fireEvent.click(screen.getByRole('button', { name: 'Add event' }));
    const sheet = await screen.findByRole('dialog', { name: 'Add an event' });
    pick('Type', 'Own goal');
    pick('Own goal by', '1 · Cy Keeper');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Record' }));
    await waitFor(() => expect(api.posts).toHaveLength(1));
    expect(posted()[0].event).toMatchObject({ kind: 'own_goal', team_id: 't2', player_id: 'p3', assist_player_id: null, minute: 20 });
  });

  it('asks which goal comes off when -1 finds every goal attributed', async () => {
    const scored = goal({ player_id: 'p1' });
    api.detail.events = [scored];
    await openMatch();
    api.answers.push({ status: 409, body: { success: false, message: 'Choose the goal to correct.', candidates: [scored] } });
    fireEvent.click(screen.getByRole('button', { name: 'Take a goal from Reds' }));
    const chooser = await screen.findByRole('dialog', { name: 'Which goal should come off?' });
    fireEvent.click(within(chooser).getByRole('button', { name: /12′ · Ada Striker/ }));
    await waitFor(() => expect(api.posts).toHaveLength(2));
    expect(posted()).toEqual([
      { action: 'score_step', side: 'home', delta: -1 },
      { action: 'void_event', event_id: 'e1', version: 1, reason: 'Score corrected (-1)' },
    ]);
  });

  it('removes an event only with a reason', async () => {
    api.detail.events = [goal({ kind: 'yellow', player_id: 'p3', team_id: 't2' })];
    await openMatch();
    fireEvent.click(screen.getByRole('button', { name: /Cy Keeper/ }));
    const sheet = await screen.findByRole('dialog', { name: 'Correct the event' });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Remove event' }));
    const confirm = within(sheet).getAllByRole('button', { name: 'Remove event' }).at(-1);
    fireEvent.click(confirm);
    expect(api.posts).toHaveLength(0);
    fireEvent.change(within(sheet).getByLabelText('Why is it being removed?'), { target: { value: 'wrong player' } });
    fireEvent.click(confirm);
    await waitFor(() => expect(posted()).toEqual([{ action: 'void_event', event_id: 'e1', version: 1, reason: 'wrong player' }]));
  });

  it('ends a level match at the final whistle without typed totals: the shoot-out is recorded kick by kick', async () => {
    api.detail.events = [goal({ player_id: 'p1' }), goal({ id: 'e2', team_id: 't2', minute: 50 })];
    api.detail.match = baseMatch({ home_score: 1, away_score: 1 });
    await openMatch();
    expect(screen.queryByRole('heading', { name: 'Shoot-out' })).toBeNull();
    openTab('Result');
    fireEvent.click(screen.getByRole('button', { name: 'Final whistle' }));
    const sheet = await screen.findByRole('dialog', { name: 'Final whistle' });
    expect(within(sheet).queryByRole('switch', { name: /penalty shootout/ })).toBeNull();
    expect(within(sheet).getByText(/record a shoot-out kick by kick/)).toBeTruthy();
    fireEvent.click(within(sheet).getByRole('button', { name: 'End the match' }));
    await waitFor(() => expect(posted()).toEqual([{ action: 'close_match' }]));
  });

  it('records a shoot-out kick after a level full time: taker and mark, at the team’s next turn', async () => {
    api.detail.match = baseMatch({ status: 'completed', minute: 'FT' });
    await openMatch();
    expect(screen.getByRole('heading', { name: 'Shoot-out' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next kick for Reds' }));
    const sheet = await screen.findByRole('dialog', { name: 'Record a kick' });
    pick('Taken by', '7 · Bea Winger');
    fireEvent.click(within(sheet).getByRole('radio', { name: 'Scored' }));
    fireEvent.click(within(sheet).getByRole('button', { name: 'Record' }));
    await waitFor(() => expect(posted()).toHaveLength(1));
    expect(posted()[0]).toMatchObject({ action: 'add_event', event: { kind: 'shootout_kick', team_id: 't1', player_id: 'p2', kick_scored: true, kick_order: 1 } });
  });

  it('shows the kicks as marks with the running count, corrects one, and the result sheet sends no totals', async () => {
    const kick = (over) => ({ team_id: 't1', kind: 'shootout_kick', player_id: 'p1', assist_player_id: null, minute: null, added_minute: null, version: 1, created_at: '2026-12-08T11:00:00Z', ...over });
    api.detail.events = [kick({ id: 'k1', kick_order: 1, kick_scored: true }), kick({ id: 'k2', team_id: 't2', player_id: 'p3', kick_order: 1, kick_scored: false }), kick({ id: 'k3', player_id: 'p2', kick_order: 2, kick_scored: true, version: 2 })];
    api.detail.match = baseMatch({ status: 'completed', minute: 'FT', home_penalties: 2, away_penalties: 0 });
    await openMatch();
    const panel = screen.getByRole('region', { name: 'Shoot-out' });
    expect(within(panel).getByText('2–0')).toBeTruthy();
    expect(screen.getByText('2–0 pens')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Shoot-out kick/ })).toBeNull(); // kicks stay out of the timeline
    fireEvent.click(within(panel).getByRole('button', { name: 'Reds kick 2: Bea Winger, scored. Correct' }));
    const sheet = await screen.findByRole('dialog', { name: 'Correct the kick' });
    fireEvent.click(within(sheet).getByRole('radio', { name: 'Missed' }));
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save correction' }));
    await waitFor(() => expect(posted()).toEqual([{ action: 'edit_event', event_id: 'k3', version: 2, changes: { player_id: 'p2', kick_scored: false } }]));
    api.posts.length = 0;
    openTab('Result');
    fireEvent.click(screen.getByRole('button', { name: 'Correct the result' }));
    const result = await screen.findByRole('dialog', { name: 'Correct the result' });
    expect(within(result).getByText(/from the kicks/)).toBeTruthy();
    expect(within(result).queryByRole('switch')).toBeNull();
  });

  it('awards a walkover after full time once no goal stands, with a reason', async () => {
    api.detail.match = baseMatch({ status: 'completed', minute: 'FT' });
    await openMatch();
    openTab('Result');
    fireEvent.click(screen.getByRole('button', { name: 'Correct the result' }));
    const sheet = await screen.findByRole('dialog', { name: 'Correct the result' });
    fireEvent.click(within(sheet).getByRole('radio', { name: 'Walkover' }));
    fireEvent.click(within(sheet).getByRole('radio', { name: 'Blues' }));
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save the result' }));
    expect(api.posts).toHaveLength(0); // the reason is required
    fireEvent.change(within(sheet).getByLabelText('Reason'), { target: { value: 'Reds did not turn up' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save the result' }));
    await waitFor(() => expect(posted()).toEqual([{ action: 'award_result', kind: 'walkover', home: 0, away: 3, reason: 'Reds did not turn up' }]));
  });
});

describe('a save that does not go through', () => {
  it('keeps a goal on the phone when the connection drops, and sends it again with the same action id', async () => {
    await openMatch();
    api.answers.push({ throws: true });
    fireEvent.click(screen.getByRole('button', { name: 'Goal for Blues' }));
    expect(await within(screen.getByRole('region', { name: 'Record' })).findByText(/Saved on this phone/)).toBeTruthy();
    expect(screen.getByText('One change waiting to send.')).toBeTruthy();
    expect(screen.getByLabelText('Score 0 to 1')).toBeTruthy();
    window.dispatchEvent(new Event('online'));
    await waitFor(() => expect(api.posts).toHaveLength(2));
    expect(api.posts[1].action_id).toBe(api.posts[0].action_id);
    expect(api.posts[1].event.id).toBe(api.posts[0].event.id);
    await waitFor(() => expect(screen.queryByText(/waiting to send/)).toBeNull());
  });

  it('explains a refusal: the assignment was removed', async () => {
    await openMatch();
    api.answers.push({ status: 403, body: { success: false, message: 'Forbidden: you are not assigned to score this match.' } });
    fireEvent.click(screen.getByRole('button', { name: 'One minute on' }));
    const alert = await within(screen.getByRole('region', { name: 'Clock' })).findByRole('alert');
    expect(alert.textContent).toMatch(/not assigned to score this match any more/);
    expect(posted()).toEqual([{ action: 'clock', step: 'set_clock', args: { seconds: 1230 }, at: expect.any(String) }]);
  });

  it('a reload with no connection shows the copy kept on the phone and what waits', async () => {
    await openMatch();
    api.answers.push({ throws: true });
    fireEvent.click(screen.getByRole('button', { name: 'Goal for Reds' }));
    await screen.findByText('One change waiting to send.');
    cleanup();
    api.detailThrows = true;
    await openMatch();
    expect(screen.getByText('One change waiting to send.')).toBeTruthy();
    expect(screen.getByLabelText('Score 1 to 0')).toBeTruthy();
    expect(screen.getByText(/Offline. Keep recording/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Goal for Blues' }));
    expect(await screen.findByText('2 changes waiting to send.')).toBeTruthy();
    expect(api.posts).toHaveLength(1);
  });

  it('a queued correction that meets a newer version is settled by the scorer', async () => {
    api.detail.events = [goal()];
    await openMatch();
    api.detailThrows = true;
    api.answers.push({ throws: true });
    fireEvent.click(screen.getByRole('button', { name: /Scorer not known yet.*Add the scorer/ }));
    const sheet = await screen.findByRole('dialog', { name: 'Correct the event' });
    pick('Scorer', '9 · Ada Striker');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save correction' }));
    await screen.findByText('One change waiting to send.');
    api.detailThrows = false;
    api.answers.push({ status: 409, body: { success: false, message: 'This event changed.', event: goal({ player_id: 'p2', version: 2 }) } });
    fireEvent.click(screen.getByRole('button', { name: 'Send now' }));
    expect(await screen.findByText(/someone changed this event first/)).toBeTruthy();
    expect(screen.getByText(/Saved now: 12′ Bea Winger/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Send mine' }));
    await waitFor(() => expect(api.posts).toHaveLength(3));
    expect(posted()[2]).toMatchObject({ action: 'edit_event', event_id: 'e1', version: 2, changes: expect.objectContaining({ player_id: 'p1' }) });
    expect(api.posts[2].action_id).not.toBe(api.posts[1].action_id);
  });

  it('a scorer revoked before reconnecting keeps the unsent changes as a read-only list', async () => {
    await openMatch();
    api.answers.push({ throws: true });
    fireEvent.click(screen.getByRole('button', { name: 'Goal for Reds' }));
    await screen.findByText('One change waiting to send.');
    api.answers.push({ status: 403, body: { success: false, message: 'Forbidden: you are not assigned to score this match.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send now' }));
    const alert = await screen.findByText(/One change was not sent/);
    expect(alert.textContent).toMatch(/not assigned/);
    expect(screen.getByText('Goal for Reds, 20′')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Goal for Reds' }).getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByRole('button', { name: 'Copy the list' })).toBeTruthy();
  });

  it('when the match is then refused on reading, the unsent list stays below the refusal', async () => {
    await openMatch();
    api.answers.push({ throws: true });
    fireEvent.click(screen.getByRole('button', { name: 'Goal for Reds' }));
    await screen.findByText('One change waiting to send.');
    api.answers.push({ status: 403, body: { success: false, message: 'Forbidden: you are not assigned to score this match.' } });
    api.detailStatus = 403;
    fireEvent.click(screen.getByRole('button', { name: 'Send now' }));
    expect(await screen.findByText(/You are not assigned to score this match. A dictator/)).toBeTruthy();
    expect(screen.getByText(/One change was not sent/)).toBeTruthy();
    expect(screen.getByText('Goal for Reds, 20′')).toBeTruthy();
  });

  it('shows the saved event when it changed since it was opened (409)', async () => {
    api.detail.events = [goal()];
    await openMatch();
    fireEvent.click(screen.getByRole('button', { name: /Scorer not known yet.*Add the scorer/ }));
    const sheet = await screen.findByRole('dialog', { name: 'Correct the event' });
    pick('Scorer', '9 · Ada Striker');
    api.answers.push({ status: 409, body: { success: false, message: 'This event changed since you loaded it.', event: goal({ player_id: 'p2', version: 2 }) } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save correction' }));
    expect(await within(sheet).findByText(/It now shows what is saved/)).toBeTruthy();
    expect(within(sheet).getByRole('button', { name: 'Scorer: 7 · Bea Winger' })).toBeTruthy();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save correction' }));
    await waitFor(() => expect(api.posts).toHaveLength(2));
    expect(posted()[1]).toMatchObject({ action: 'edit_event', event_id: 'e1', version: 2 });
  });
});

describe('one screen', () => {
  it('keeps the score, period and clock in the bar, with the tabs a match needs', async () => {
    await openMatch();
    const bar = screen.getByRole('region', { name: 'Score' });
    expect(within(bar).getByText('1st half')).toBeTruthy();
    expect(within(bar).getByTestId('scorer-clock').textContent).toBe('19:30');
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Live', 'Events', 'Result']);
    expect(screen.queryByRole('button', { name: 'Final whistle' })).toBeNull();
  });

  it('opens on the shoot-out once penalties are on, and counts the events', async () => {
    api.detail.match = baseMatch({ period: 'penalties', period_elapsed_seconds: null });
    api.detail.events = [goal({ player_id: 'p1' }), goal({ id: 'e2', team_id: 't2', player_id: 'p3' })];
    await openMatch();
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Live', 'Events · 2', 'Shoot-out', 'Result']);
    expect(screen.getByRole('tab', { name: 'Shoot-out' }).getAttribute('aria-selected')).toBe('true');
  });

  it('opens Result at ordinary full time after a manual return to Live', async () => {
    api.detail.match = baseMatch({ period: 'second_half', home_score: 1 });
    api.detail.events = [goal({ player_id: 'p1' })];
    api.onPost = () => {
      api.detail.match = baseMatch({ status: 'completed', period: 'finished', home_score: 1 });
    };
    await openMatch();
    openTab('Events');
    openTab('Live');
    fireEvent.click(screen.getByRole('button', { name: 'Full time', exact: true }));
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Result' }).getAttribute('aria-selected')).toBe('true'));
  });

  it('undoes a card booked from Live, not only a goal', async () => {
    await openMatch();
    fireEvent.click(screen.getByRole('button', { name: 'Card for Blues' }));
    const sheet = await screen.findByRole('dialog', { name: 'Add an event' });
    pick('Player', '1 · Cy Keeper');
    api.answers.push({ status: 200, body: { success: true, message: 'Yellow card added.', event: { ...goal({ id: 'c1', kind: 'yellow', team_id: 't2', player_id: 'p3' }) } } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Record' }));
    await waitFor(() => expect(api.posts).toHaveLength(1));
    expect(posted()[0].event).toMatchObject({ kind: 'yellow', team_id: 't2', player_id: 'p3' });
    fireEvent.click(await within(screen.getByRole('region', { name: 'Record' })).findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(posted()[1]).toEqual({ action: 'void_event', event_id: 'c1', version: 1, reason: 'Undone straight after it was recorded' }));
  });
});
