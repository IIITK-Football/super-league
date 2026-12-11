// @vitest-environment jsdom
// Group: frontend-components. The dictator's Exports part: what to export and who, the matching row count that comes from
// the same filters as the download, the download itself, and the integrity report with its findings opening the records.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ calls: [], fail: null, findings: [] }));
vi.mock('../../../lib/supabase', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'tok' } } }) } } }));
vi.mock('../../../lib/api', () => ({ API_BASE_URL: '/api' }));
vi.mock('../../../hooks/useApi', () => ({
  fetchApi: async (path) => {
    api.calls.push(path);
    if (api.fail) throw new Error(api.fail);
    if (path.includes('format=count')) return { data: { count: path.includes('status=confirmed') ? 2 : 3 } };
    return { data: { findings: api.findings } };
  },
}));

import { Exports } from '../registration/Exports';
import { ConfirmProvider } from '../kit';

const season = { id: 's1' };
const mount = () => render(<ConfirmProvider><Exports season={season} /></ConfirmProvider>);

beforeEach(() => {
  api.calls = []; api.fail = null; api.findings = [];
  globalThis.fetch = vi.fn(async () => new Response('Name\r\nAnn\r\n', { status: 200 }));
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
});
afterEach(cleanup);

it('counts the rows the filters match and downloads exactly that export', async () => {
  mount();
  expect((await screen.findByText(/rows match/)).textContent).toContain('3 rows match');
  fireEvent.click(screen.getByRole('button', { name: /Who to export/ }));
  fireEvent.click(await screen.findByRole('menuitemradio', { name: 'Confirmed' }));
  await waitFor(() => expect(screen.getByText(/rows match/).textContent).toContain('2 rows match'));
  fireEvent.click(screen.getByRole('button', { name: /Download/ }));
  expect(await screen.findByText('Downloaded 2 rows.')).toBeTruthy();
  expect(globalThis.fetch).toHaveBeenCalledWith('/api/admin/seasons/s1/exports/registrations?format=csv&status=confirmed', { headers: { Authorization: 'Bearer tok' } });
});

it('says so when the export is refused', async () => {
  mount();
  await screen.findByText(/rows match/);
  globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ message: 'Only a dictator can manage registration.' }), { status: 403 }));
  fireEvent.click(screen.getByRole('button', { name: /Download/ }));
  expect((await screen.findByRole('alert')).textContent).toContain('Only a dictator');
});

it('shows a clean report as nothing to fix', async () => {
  mount();
  expect(await screen.findByText(/Nothing to fix/)).toBeTruthy();
});

it('lists findings and opens the records behind one', async () => {
  api.findings = [
    { code: 'duplicate_roll_number', severity: 'problem', total: 2, title: 'Roll number used twice', explain: 'Two live registrations share a roll number.', records: [{ id: 'a', label: 'Ann (2024bcs0001 on 2 registrations)' }, { id: 'b', label: 'Bo (2024bcs0001 on 2 registrations)' }] },
  ];
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Roll number used twice: 2' }));
  const panel = await screen.findByRole('dialog');
  expect(within(panel).getByText('Two live registrations share a roll number.')).toBeTruthy();
  expect(within(panel).getByText(/Bo \(2024bcs0001/)).toBeTruthy();
});

it('shows a failed report with the reason', async () => {
  api.fail = 'Network down';
  mount();
  await waitFor(() => expect(screen.getAllByRole('alert').length).toBeGreaterThan(0));
  expect(screen.getAllByText('Network down').length).toBeGreaterThan(0);
});
