// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import RegistrationActivity from '../RegistrationActivity';

const api = vi.hoisted(() => ({ calls: [], state: null }));
vi.mock('../../../hooks/useApi', () => ({
  fetchApi: async (path, options = {}) => {
    api.calls.push([options.method || 'GET', path, options.body ? JSON.parse(options.body) : undefined]);
    const { state } = api;
    if (path.endsWith('/funnel')) return { data: state.funnel };
    if (path.includes('/applications')) {
      const filter = new URLSearchParams(path.split('?')[1] || '');
      const rows = state.rows.filter((r) => (!filter.get('status') || r.status === filter.get('status'))
        && (!filter.get('hostel') || (r.hostel_id ?? 'none') === filter.get('hostel')));
      return { data: { applications: rows, requests: state.requests } };
    }
    if (path.startsWith('/admin/registration/players')) return { data: [{ id: 'p9', name: 'Found Person', place: 'Reds · 2025' }] };
    if (path.startsWith('/admin/registration/identity-requests/')) {
      if (state.refuseResolve) throw new Error('This request has already been resolved');
      state.requests = [];
      return { data: null };
    }
    throw new Error(`unexpected ${path}`);
  },
}));

beforeEach(() => {
  api.calls = [];
  api.state = {
    funnel: {
      statuses: { started: 3, draft: 0, confirmed: 2, review: 1, refused: 0, withdrawn: 0 },
      hostels: [{ id: 'h1', name: 'Kaveri', started: 2, confirmed: 2 }, { id: null, name: null, started: 1, confirmed: 0 }],
      years: [{ year: 2025, started: 3, confirmed: 2 }],
    },
    rows: [
      { id: 'a1', name: 'Asha', roll_number: '2025abc0001', hostel_id: 'h1', hostel_name: 'Kaveri', status: 'confirmed', submitted_at: '2026-12-01T10:00:00Z' },
      { id: 'a2', name: 'Bala', roll_number: '2025abc0002', hostel_id: 'h1', hostel_name: 'Kaveri', status: 'confirmed', submitted_at: '2026-12-01T11:00:00Z' },
      { id: 'a3', name: 'Cara', roll_number: '2025abc0003', hostel_id: null, hostel_name: null, status: 'review', submitted_at: '2026-12-01T12:00:00Z' },
    ],
    requests: [{
      id: 'r1', kind: 'played_before', user_id: 'u3', email: 'cara@example.test', details: { player_id: 'p1', team: 'Reds' },
      applicant: { name: 'Cara', legal_name: 'Cara C', roll_number: '2025abc0003', status: 'review', submitted_at: '2026-12-01T12:00:00Z' },
      candidates: [{ id: 'p1', name: 'Cara Earlier', place: 'Reds · 2024' }],
    }],
  };
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const applicants = () => within(screen.getByRole('list', { name: 'Applicants' })).getAllByRole('listitem').map((li) => li.textContent);

it('opens the list each figure counts, and a second press clears it', async () => {
  render(<RegistrationActivity seasonId="s1" />);
  await waitFor(() => expect(applicants()).toHaveLength(3));
  fireEvent.click(screen.getByRole('button', { name: /^1\s*In review$/ }));
  await waitFor(() => expect(applicants()).toHaveLength(1));
  expect(api.calls.at(-1)[1]).toBe('/admin/seasons/s1/registration/applications?status=review');
  fireEvent.click(screen.getByRole('button', { name: /No hostel/ }));
  await waitFor(() => expect(api.calls.at(-1)[1]).toBe('/admin/seasons/s1/registration/applications?hostel=none'));
  fireEvent.click(screen.getByRole('button', { name: /No hostel/ }));
  await waitFor(() => expect(applicants()).toHaveLength(3));
});

it('links a claim to the claimed player and says so', async () => {
  render(<RegistrationActivity seasonId="s1" />);
  const queue = await screen.findByRole('list', { name: 'Requests to review' });
  expect(within(queue).getByText('Says they played before')).toBeTruthy();
  fireEvent.click(within(queue).getByRole('button', { name: 'Link' }));
  await screen.findByText('Cara is linked to Cara Earlier and confirmed.');
  expect(api.calls.find(([m]) => m === 'POST')).toEqual(['POST', '/admin/registration/identity-requests/r1', { decision: 'link', player: 'p1' }]);
  expect(screen.getByText('Nothing to review.')).toBeTruthy();
});

it('finds another player to link, and shows a refusal from the server', async () => {
  api.state.refuseResolve = true;
  render(<RegistrationActivity seasonId="s1" />);
  await screen.findByRole('list', { name: 'Requests to review' });
  fireEvent.change(screen.getByLabelText('Find another player'), { target: { value: 'Found' } });
  fireEvent.click(screen.getByRole('button', { name: /Find/ }));
  await screen.findByText('Found Person');
  fireEvent.click(screen.getAllByRole('button', { name: 'Link' }).at(-1));
  expect(window.confirm).toHaveBeenCalledWith('Link Cara to Found Person?');
  expect((await screen.findByRole('alert')).textContent).toBe('This request has already been resolved');
});
