// @vitest-environment jsdom
// Group: frontend-components. Scorers: assignments are listed with the person's directory label (never an id), with
// loading, empty and error-with-retry states; a scorer is assigned to a season or to one match with an optional expiry
// through assign_scorer; assigning someone who captains a team in that season or match shows a warning; revoking calls
// revoke_scorer and reloads; a refusal from the database is shown. Invitations: the link for the chosen account and
// scope is made through the Worker and copied, the season's invitations are listed with their state, and an open one
// is withdrawn after confirming.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db = {};
function seed() {
  Object.assign(db, {
    divisions: [{ id: 'd1', name: 'Freshers', sort_order: 1 }],
    seasons: [{ id: 's1', division_id: 'd1', name: '2026', is_current: true, sort_order: 1 }],
    matches: [{ id: 'm1', season_id: 's1', date: '2026-12-01T10:00:00Z', status: 'scheduled', home: { id: 't1', name: 'Alpha' }, away: { id: 't2', name: 'Beta' } }],
    scorer_assignments: [{ id: 'a1', user_id: 'u1', season_id: 's1', match_id: null, expires_at: null, season: { name: '2026', division: { name: 'Freshers' } }, match: null }],
    captain_assignments: [{ user_id: 'u2', team_entry: { team_id: 't1', season_id: 's1', team: { name: 'Alpha' } } }],
    accounts: [
      { user_id: 'u1', label: 'Sam Scorer (sam@iiitkottayam.ac.in)' },
      { user_id: 'u2', label: 'Cara Cap (cara@iiitkottayam.ac.in)' },
    ],
    calls: [], rpcError: null, listError: null,
  });
}
function from(table) {
  const b = {
    select: () => b, order: () => b, eq: (c, v) => { b.f = [c, v]; return b; },
    then: (resolve, reject) => Promise.resolve().then(() => {
      if (table === 'scorer_assignments' && db.listError) return { data: null, error: db.listError };
      const rows = (db[table] || []).filter((r) => !b.f || r[b.f[0]] === v(b.f[1], r, b.f[0]));
      return { data: rows, error: null };
    }).then(resolve, reject),
  };
  return b;
}
const v = (value) => value;
const rpc = async (name, args) => {
  if (name === 'account_directory') {
    if (args.p_ids) return { data: db.accounts.filter((a) => args.p_ids.includes(a.user_id)), error: null };
    const words = args.p_query.toLowerCase().split(/\s+/).filter(Boolean);
    return { data: db.accounts.filter((a) => words.every((w) => a.label.toLowerCase().includes(w))), error: null };
  }
  db.calls.push({ name, ...args });
  if (db.rpcError) return { data: null, error: db.rpcError };
  if (name === 'assign_scorer') db.scorer_assignments.push({ id: `a-${db.calls.length}`, user_id: args.p_user, season_id: args.p_season, match_id: args.p_match, expires_at: args.p_expires_at, season: { name: '2026', division: { name: 'Freshers' } }, match: args.p_match ? db.matches[0] : null });
  if (name === 'revoke_scorer') db.scorer_assignments = db.scorer_assignments.filter((r) => r.id !== args.p_assignment);
  return { data: 'ok', error: null };
};
vi.mock('../../../lib/supabase', () => ({ supabase: { from, rpc } }));
const api = { invites: [], requests: [] };
vi.mock('../../../hooks/useApi', () => ({
  fetchApi: async (path, options = {}) => {
    api.requests.push({ path, method: options.method ?? 'GET', body: options.body ? JSON.parse(options.body) : undefined });
    if (path.startsWith('/admin/scorer-invitations?')) return { success: true, data: api.invites };
    if (options.method === 'POST') {
      const body = JSON.parse(options.body);
      api.invites = [{ id: 'i1', user_id: body.user_id, season_id: body.season_id, match_id: body.match_id, expires_at: '2030-01-08T10:00:00Z', consumed_at: null, revoked_at: null }, ...api.invites];
      return { success: true, data: { id: 'i1', token: 'f'.repeat(64), expires_at: '2030-01-08T10:00:00Z', path: `/invite/scorer/${'f'.repeat(64)}` } };
    }
    if (options.method === 'DELETE') { api.invites = api.invites.map((i) => (path.endsWith(i.id) ? { ...i, revoked_at: '2030-01-02T00:00:00Z' } : i)); return { success: true, data: null }; }
    throw new Error('unexpected');
  },
}));
const { default: ManageScorers } = await import('../ManageScorers');
const { ConfirmProvider } = await import('../kit');
const { answerConfirm, pickLater } = await import('../../ui/__tests__/pick');

beforeEach(() => { seed(); Object.assign(api, { invites: [], requests: [] }); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

async function fill(query, accountId) {
  fireEvent.change(screen.getByLabelText('Find scorer'), { target: { value: query } });
  await pickLater('Scorer', accountId);
  await pickLater('Division', 'Freshers');
  await pickLater('Season', '2026');
}

describe('ManageScorers', () => {
  it('lists assignments by directory label with their scope, and shows the empty state', async () => {
    render(<ConfirmProvider><ManageScorers /></ConfirmProvider>);
    const list = await screen.findByRole('list', { name: 'Scorer assignments' });
    expect(within(list).getByText('Sam Scorer (sam@iiitkottayam.ac.in)')).toBeTruthy();
    expect(list.textContent).toMatch(/Every match of Freshers 2026/);
    expect(list.textContent).toMatch(/No expiry/);
    expect(document.body.textContent).not.toMatch(/\bu1\b/);
    cleanup(); db.scorer_assignments = [];
    render(<ConfirmProvider><ManageScorers /></ConfirmProvider>);
    expect(await screen.findByText('No scorers are assigned yet.')).toBeTruthy();
  });

  it('reports a failed load and can retry', async () => {
    db.listError = { message: 'permission denied' };
    render(<ConfirmProvider><ManageScorers /></ConfirmProvider>);
    expect(await screen.findByText(/Assignments could not be loaded \(permission denied\)/)).toBeTruthy();
    db.listError = null;
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByRole('list', { name: 'Scorer assignments' })).toBeTruthy();
  });

  it('assigns a scorer to a whole season, then reloads the list', async () => {
    render(<ConfirmProvider><ManageScorers /></ConfirmProvider>);
    await screen.findByRole('list', { name: 'Scorer assignments' });
    await fill('sam', 'Sam Scorer');
    fireEvent.click(screen.getByRole('button', { name: /assign scorer/i }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/can now score every match of the season/));
    expect(db.calls).toEqual([{ name: 'assign_scorer', p_user: 'u1', p_season: 's1', p_match: null, p_expires_at: null }]);
  });

  it('assigns and revokes a referee through the referee functions, with no invitation link', async () => {
    db.referee_assignments = [{ id: 'r1', user_id: 'u2', season_id: 's1', match_id: null, expires_at: null, season: { name: '2026', division: { name: 'Freshers' } }, match: null }];
    render(<ConfirmProvider><ManageScorers kind="referee" /></ConfirmProvider>);
    const list = await screen.findByRole('list', { name: 'Referee assignments' });
    expect(within(list).getByText(/Cara Cap/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Find referee'), { target: { value: 'sam' } });
    await pickLater('Referee', 'Sam Scorer');
    await pickLater('Division', 'Freshers');
    await pickLater('Season', '2026');
    expect(screen.queryByRole('button', { name: /invite link/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /assign referee/i }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/can now referee every match of the season/));
    expect(db.calls).toEqual([{ name: 'assign_referee', p_user: 'u1', p_season: 's1', p_match: null, p_expires_at: null }]);
    fireEvent.click(within(screen.getByRole('list', { name: 'Referee assignments' })).getByRole('button', { name: /Revoke/ }));
    await answerConfirm('Revoke');
    await waitFor(() => expect(db.calls.at(-1)).toEqual({ name: 'revoke_referee', p_assignment: 'r1' }));
  });

  it('the form fits a 320px phone: its columns and the date-time field may shrink', async () => {
    render(<ConfirmProvider><ManageScorers /></ConfirmProvider>);
    await screen.findByRole('list', { name: 'Scorer assignments' });
    const form = screen.getByRole('region', { name: 'Assign a scorer' });
    form.querySelectorAll('.grid.gap-3').forEach((grid) => expect(grid.className).toMatch(/grid-cols-1 .*\[&>\*\]:min-w-0/));
    expect(screen.getByLabelText('Expires').className).toMatch(/min-w-0 max-w-full/);
  });

  it('assigns a scorer to one match with an expiry', async () => {
    render(<ConfirmProvider><ManageScorers /></ConfirmProvider>);
    await screen.findByRole('list', { name: 'Scorer assignments' });
    await fill('sam', 'Sam Scorer');
    await pickLater('One match', 'Alpha vs Beta');
    fireEvent.change(screen.getByLabelText('Expires'), { target: { value: '2030-01-01T10:00' } });
    fireEvent.click(screen.getByRole('button', { name: /assign scorer/i }));
    await waitFor(() => expect(db.calls).toHaveLength(1));
    expect(db.calls[0]).toMatchObject({ name: 'assign_scorer', p_user: 'u1', p_season: null, p_match: 'm1' });
    expect(db.calls[0].p_expires_at).toMatch(/^2030-01-01T/);
  });

  it('warns, without blocking, when the scorer captains a team in that match', async () => {
    render(<ConfirmProvider><ManageScorers /></ConfirmProvider>);
    await screen.findByRole('list', { name: 'Scorer assignments' });
    await fill('cara', 'Cara Cap');
    await pickLater('One match', 'Alpha vs Beta');
    expect((await screen.findByRole('note')).textContent).toMatch(/Cara Cap.* captains Alpha in this match.*explicit assignment/);
    expect(screen.getByRole('button', { name: /assign scorer/i }).disabled).toBe(false);
  });

  it('shows the database refusal and keeps the list', async () => {
    db.rpcError = { code: '42501', message: 'Only a dictator can assign scorers' };
    render(<ConfirmProvider><ManageScorers /></ConfirmProvider>);
    await screen.findByRole('list', { name: 'Scorer assignments' });
    await fill('sam', 'Sam Scorer');
    fireEvent.click(screen.getByRole('button', { name: /assign scorer/i }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Only a dictator can assign scorers/);
  });

  it('revokes an assignment after confirming, and shows the empty state', async () => {
    render(<ConfirmProvider><ManageScorers /></ConfirmProvider>);
    await screen.findByRole('list', { name: 'Scorer assignments' });
    fireEvent.click(screen.getByRole('button', { name: /revoke/i }));
    await answerConfirm('Revoke');
    await screen.findByText('No scorers are assigned yet.');
    expect(db.calls).toEqual([{ name: 'revoke_scorer', p_assignment: 'a1' }]);
  });

  it('copies an invitation link for one account and one match, and lists it as open', async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(<ConfirmProvider><ManageScorers /></ConfirmProvider>);
    await screen.findByRole('list', { name: 'Scorer assignments' });
    await fill('sam', 'Sam Scorer');
    await pickLater('One match', 'Alpha vs Beta');
    expect(await screen.findByText('No invitations for this season yet.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /copy invite link/i }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/invite/scorer/${'f'.repeat(64)}`));
    expect(api.requests.find((r) => r.method === 'POST').body).toEqual({ user_id: 'u1', season_id: null, match_id: 'm1', assignment_expires_at: null });
    expect(screen.getByText(/Copied. Send it to the scorer./)).toBeTruthy();
    const list = await screen.findByRole('list', { name: 'Scorer invitations' });
    expect(list.textContent).toMatch(/Sam Scorer.*Alpha vs Beta · Open until/);
    expect(db.calls).toEqual([]);
  });

  it('withdraws an open invitation after confirming', async () => {
    api.invites = [{ id: 'i9', user_id: 'u1', season_id: 's1', match_id: null, expires_at: '2099-01-01T00:00:00Z', consumed_at: null, revoked_at: null },
      { id: 'i8', user_id: 'u2', season_id: 's1', match_id: null, expires_at: '2099-01-01T00:00:00Z', consumed_at: '2026-12-01T00:00:00Z', revoked_at: null }];
    render(<ConfirmProvider><ManageScorers /></ConfirmProvider>);
    await screen.findByRole('list', { name: 'Scorer assignments' });
    await pickLater('Division', 'Freshers');
    await pickLater('Season', '2026');
    const list = await screen.findByRole('list', { name: 'Scorer invitations' });
    expect(list.textContent).toMatch(/Cara Cap.*Accepted/);
    expect(within(list).getAllByRole('button', { name: /withdraw/i })).toHaveLength(1);
    fireEvent.click(within(list).getByRole('button', { name: /withdraw/i }));
    await answerConfirm('Withdraw');
    await waitFor(() => expect(screen.getByRole('list', { name: 'Scorer invitations' }).textContent).toMatch(/Sam Scorer.*Withdrawn/));
    expect(api.requests.some((r) => r.method === 'DELETE' && r.path === '/admin/scorer-invitations/i9')).toBe(true);
  });
});
