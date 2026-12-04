// @vitest-environment jsdom
// Group: frontend. The profile lists the account's registrations with their status and accepted rules version, links
// each to its season's registration page, shows the saved details, and sends a roll-number correction.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';

const api = vi.hoisted(() => ({ response: null, sent: [], refetch: null, fail: null }));
vi.mock('../../../hooks/useApi', () => ({
  useApi: () => ({ loading: false, failure: api.response ? null : 'Network', data: api.response ? { data: api.response } : null, refetch: api.refetch }),
  fetchApi: async (path, options) => {
    if (api.fail) throw new Error(api.fail);
    api.sent.push([path, JSON.parse(options.body)]);
    return { data: { id: 'r1' } };
  },
}));
import { MyRegistrations } from '../MyRegistrations';

const show = () => render(<MemoryRouter><MyRegistrations /></MemoryRouter>);
beforeEach(() => {
  api.sent = []; api.fail = null; api.refetch = vi.fn();
  api.response = {
    applications: [{ id: 'a1', status: 'confirmed', submitted_at: '2026-12-01T10:00:00Z', rules: { version: 2 },
      season: { slug: '2026', name: 'Season 2026', division: { slug: 'harbor-league', name: 'Harbor League' } } }],
    identity: { legal_name: 'Asha Rao', roll_number: '2025abc0001', phone: '+919876543210', hostel: { name: 'Kaveri' } },
    correction: null,
  };
});
afterEach(cleanup);

it('lists each season with its status, the accepted rules and a link to it', () => {
  show();
  const season = within(screen.getByRole('list', { name: 'Your seasons' })).getByRole('link');
  expect(season.getAttribute('href')).toBe('/harbor-league/2026/registration');
  expect(season.textContent).toContain('Confirmed');
  expect(season.textContent).toContain('Rules version 2 accepted');
  expect(screen.getByText('Kaveri')).toBeTruthy();
});

it('sends a roll-number correction and says it is waiting', async () => {
  const user = userEvent.setup();
  show();
  await user.click(screen.getByRole('button', { name: 'Correct my roll number' }));
  await user.type(screen.getByLabelText('Correct roll number'), '2025ABC0099');
  await user.click(screen.getByRole('button', { name: 'Send to the organisers' }));
  expect(api.sent).toEqual([['/registration/identity-change', { rollNumber: '2025abc0099' }]]);
  expect(api.refetch).toHaveBeenCalled();
  expect(screen.getByRole('status').textContent).toMatch(/Sent/);
});

it('shows a refused correction, an open one, an empty account and a failed load', async () => {
  const user = userEvent.setup();
  api.fail = 'You already have a correction waiting';
  show();
  await user.click(screen.getByRole('button', { name: 'Correct my roll number' }));
  await user.type(screen.getByLabelText('Correct roll number'), '2025abc0099');
  await user.click(screen.getByRole('button', { name: 'Send to the organisers' }));
  expect(screen.getByRole('alert').textContent).toBe('You already have a correction waiting');
  cleanup();
  api.response.correction = { details: { roll_number: '2025abc0099' } };
  show();
  expect(screen.getByText(/waiting for the organisers/)).toBeTruthy();
  cleanup();
  api.response = { applications: [], identity: null, correction: null };
  show();
  expect(screen.getByText('You have not registered for a season yet.')).toBeTruthy();
  cleanup();
  api.response = null;
  show();
  expect(screen.getByRole('alert')).toBeTruthy();
});
