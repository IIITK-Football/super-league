// @vitest-environment jsdom
// Group: frontend-components. The scorer invitation page: it shows what the link grants and the masked account; signed
// out it asks to sign in; another account is told to use the right one and cannot accept; the intended account
// accepts once and is offered the workspace; expired, used, withdrawn and unknown links say so; a refusal is shown.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const auth = { user: { id: 'u1' }, loading: false, signOut: vi.fn() };
const api = { preview: null, accept: null, calls: [] };
vi.mock('../../context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../../hooks/useApi', () => ({
  fetchApi: async (path, options = {}) => {
    api.calls.push({ path, method: options.method ?? 'GET' });
    if (options.method === 'POST') {
      if (api.accept) { const e = new Error(api.accept); e.status = 403; throw e; }
      return { success: true, data: { state: 'accepted' } };
    }
    return { success: true, data: api.preview };
  },
}));
const { ScorerInvite } = await import('../ScorerInvite');

const TOKEN = 'a'.repeat(64);
const open = (over = {}) => ({
  state: 'open', expires_at: '2030-01-08T10:00:00Z', for_email: 's•••@iiitkottayam.ac.in', is_for_you: true,
  scope: { kind: 'match', home: 'Reds', away: 'Blues', season: '2026', division: 'Summit Trophy', date: '2030-01-05T10:00:00Z' }, ...over,
});
const show = () => render(<MemoryRouter initialEntries={[`/invite/scorer/${TOKEN}`]}><Routes>
  <Route path="/invite/scorer/:token" element={<ScorerInvite />} /><Route path="/login" element={<p>Sign-in page</p>} />
</Routes></MemoryRouter>);

beforeEach(() => { Object.assign(auth, { user: { id: 'u1' }, loading: false }); Object.assign(api, { preview: open(), accept: null, calls: [] }); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('ScorerInvite', () => {
  it('shows the match and the masked account, and the intended account accepts once', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    show();
    expect(await screen.findByText(/Reds v Blues/)).toBeTruthy();
    expect(screen.getByText(/For s•••@iiitkottayam.ac.in/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Accept and score' }));
    expect(await screen.findByText('You can now score this match.')).toBeTruthy();
    expect(api.calls.filter((c) => c.method === 'POST')).toEqual([{ path: `/scorer-invitations/${TOKEN}/accept`, method: 'POST' }]);
    fireEvent.click(screen.getByRole('button', { name: 'Open the scorer workspace' }));
    expect(assign).toHaveBeenCalledWith('/workspaces/scorer/live');
    vi.unstubAllGlobals();
  });

  it('signed out, it asks to sign in first', async () => {
    auth.user = null;
    api.preview = open({ is_for_you: false });
    show();
    expect(await screen.findByRole('link', { name: 'Sign in to accept' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Accept and score' })).toBeNull();
  });

  it('another account is told to use the right one and has no accept button', async () => {
    api.preview = open({ is_for_you: false });
    show();
    expect(await screen.findByText(/for a different account/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Accept and score' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
  });

  it.each([
    ['expired', /has expired/],
    ['consumed', /already used/],
    ['revoked', /withdrawn/],
    ['unavailable', /does not exist/],
  ])('a %s link says so', async (state, text) => {
    api.preview = { state };
    show();
    expect(await screen.findByText(text)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Accept and score' })).toBeNull();
  });

  it('a season invitation names the season, and a refusal is shown', async () => {
    api.preview = open({ scope: { kind: 'season', season: '2026', division: 'Summit Trophy' } });
    api.accept = 'This invitation is for a different account.';
    show();
    expect(await screen.findByText('Every match of Summit Trophy · 2026')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Accept and score' }));
    await waitFor(() => expect(screen.getByText('This invitation is for a different account.')).toBeTruthy());
  });
});
