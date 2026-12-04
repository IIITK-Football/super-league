// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ManageRegistration from '../ManageRegistration';

const api = vi.hoisted(() => ({ state: null, calls: [] }));
vi.mock('../../../hooks/useApi', () => ({
  fetchApi: async (path, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : undefined;
    api.calls.push([options.method || 'GET', path, body]);
    const { state } = api;
    if (state.fail) throw new Error(state.fail);
    if (path.endsWith('/funnel')) return { data: { statuses: { started: 0, draft: 0, confirmed: 0, review: 0, refused: 0, withdrawn: 0 }, hostels: [], years: [] } };
    if (path.includes('/applications')) return { data: { applications: [], requests: [] } };
    if (options.method === 'PUT' && path.endsWith('/settings')) { state.settings = { ...body }; return { data: null }; }
    if (options.method === 'PUT') { state.draft = { ...body, based_on_version: state.versions[0]?.version ?? null }; return { data: null }; }
    if (path.endsWith('/publish')) { const version = state.versions.length + 1; state.versions.unshift({ id: `v${version}`, version, published_at: '2026-12-03T10:00:00Z' }); state.draft.based_on_version = version; return { data: { version } }; }
    if (path.endsWith('/hostels')) { state.hostels.push({ id: `h${state.hostels.length}`, name: body.name, retired_at: null }); return { data: { id: 'h' } }; }
    return { data: state.read() };
  },
}));

const key = (mode, extra = {}) => ({ mode, ...extra });
const defaults = () => ({
  fields: {
    phone: key('required', { label: 'Mobile number', pattern: '(\\+91[ -]?)?[6-9][0-9]{9}', patternMessage: 'Enter a 10-digit Indian mobile number' }),
    residence: key('required'), hostel: key('required', { condition: { field: 'residence', op: 'equals', value: 'hostel' } }),
    positions: key('required'), foot: key('required'), jersey: key('required'),
  },
  questions: [],
});
const season = { id: 's1', name: 'Winter' };

beforeEach(() => {
  api.calls = [];
  const state = {
    settings: null, draft: null, versions: [], hostels: [],
    read: () => ({ season: { id: 's1', name: 'Winter', division_id: 'd1' }, settings: state.settings, draft: state.draft, versions: state.versions, hostels: state.hostels, copyFrom: [], defaults: defaults() }),
  };
  api.state = state;
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('tests a value against the phone pattern as the dictator types', async () => {
  render(<ManageRegistration season={season} />);
  await screen.findByRole('region', { name: 'Form' });
  const box = screen.getByLabelText('Test a value for Mobile number');
  fireEvent.change(box, { target: { value: '12345' } });
  expect(screen.getByText('Enter a 10-digit Indian mobile number', { selector: '[role=status]' })).toBeTruthy();
  fireEvent.change(box, { target: { value: '9876543210' } });
  expect(screen.getByText('Matches.')).toBeTruthy();
});

it('refuses an unsafe pattern in the browser without calling the server', async () => {
  render(<ManageRegistration season={season} />);
  await screen.findByRole('region', { name: 'Form' });
  fireEvent.change(screen.getByLabelText('Mobile number pattern'), { target: { value: '(a)\\1' } });
  expect(screen.getByText('Backreferences are not allowed.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Save draft/ }));
  expect((await screen.findAllByRole('alert')).map((a) => a.textContent).join(' ')).toMatch(/Mobile number: Backreferences/);
  expect(api.calls.some(([method]) => method === 'PUT')).toBe(false);
});

it('adds a hostel, a first-year question with a roll-number condition, then saves and publishes the form', async () => {
  render(<ManageRegistration season={season} />);
  await screen.findByRole('region', { name: 'Form' });
  fireEvent.change(screen.getByLabelText('New hostel name'), { target: { value: 'Block A' } });
  fireEvent.click(screen.getByRole('button', { name: /Add hostel/ }));
  await screen.findByText('Block A');
  expect(api.calls).toContainEqual(['POST', '/admin/divisions/d1/hostels', { name: 'Block A' }]);

  fireEvent.click(screen.getByRole('button', { name: /Add question/ }));
  const questions = screen.getByRole('list', { name: 'Questions' });
  fireEvent.change(within(questions).getByLabelText('Question'), { target: { value: 'Entrance rank' } });
  fireEvent.click(within(questions).getByRole('button', { name: 'Only show when…' }));
  fireEvent.change(within(questions).getByLabelText('Value'), { target: { value: '2026' } });
  // Everyone lives in a hostel: residence is not offered at all.
  expect(screen.queryByRole('radiogroup', { name: 'Residence requirement' })).toBeNull();
  fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Mobile number requirement' })).getByRole('radio', { name: 'Optional' }));

  expect(screen.getByText('Unsaved changes')).toBeTruthy();
  expect(screen.getByRole('button', { name: /Publish/ }).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: /Save draft/ }));
  await screen.findByText(/Draft saved\. Applicants/);
  const saved = api.calls.find(([method, path]) => method === 'PUT' && path.endsWith('/form/draft'))[2];
  expect(saved.fields.phone.mode).toBe('optional');
  expect(saved.questions).toEqual([{ id: 'question', type: 'text', label: 'Entrance rank', required: false, condition: { field: 'roll_number', op: 'prefix', value: '2026' } }]);

  fireEvent.click(screen.getByRole('button', { name: /Publish/ }));
  await screen.findByText('Form published.');
  expect(screen.getByText('Matches version 1')).toBeTruthy();
});

it('saves the window and limits, and refuses a close before the open', async () => {
  render(<ManageRegistration season={season} />);
  await screen.findByRole('region', { name: 'Window and limits' });
  fireEvent.change(screen.getByLabelText('Registration opens'), { target: { value: '2026-12-10T09:00' } });
  fireEvent.change(screen.getByLabelText('Registration closes'), { target: { value: '2026-12-09T09:00' } });
  fireEvent.click(screen.getByRole('button', { name: /Save settings/ }));
  expect((await screen.findByRole('alert')).textContent).toMatch(/close after it opens/);
  expect(api.calls.some(([method]) => method === 'PUT')).toBe(false);

  fireEvent.change(screen.getByLabelText('Registration closes'), { target: { value: '2026-12-20T09:00' } });
  fireEvent.change(screen.getByLabelText('Maximum squad'), { target: { value: '10' } });
  fireEvent.click(screen.getByRole('button', { name: /Save settings/ }));
  await screen.findByText('Settings saved.');
  const sent = api.calls.find(([method]) => method === 'PUT')[2];
  expect(sent).toMatchObject({ squad_min: 7, squad_max: 10, max_teams: null, captain_applications: false, roll_patterns: [] });
  expect(sent.closes_at).toBe(new Date('2026-12-20T09:00').toISOString());
});

it('shows a load failure with a way to try again', async () => {
  api.state.fail = 'The server is unavailable';
  render(<ManageRegistration season={season} />);
  expect((await screen.findByRole('alert')).textContent).toMatch(/unavailable/);
  api.state.fail = null;
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(screen.getByRole('region', { name: 'Form' })).toBeTruthy());
});
