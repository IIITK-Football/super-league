// @vitest-environment jsdom
// Group: frontend-components. The dictator's Registration page: one page in four parts with a rail to jump between
// them (an old sub-page address opens the same part), figures that open the lists they count, identity requests decided
// in the panel, the window and hostels, and the form edited one field or question at a time in the panel, then saved
// and published.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { pick } from '../../ui/__tests__/pick';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

const api = vi.hoisted(() => ({ state: null, calls: [] }));
vi.mock('../../../lib/supabase', () => ({ supabase: { rpc: async () => ({ data: api.state.requests, error: null }) } }));
vi.mock('../kit/scope', async () => {
  const { useLocation: where } = await import('react-router-dom');
  return {
    useDashboardScope: () => ({
      where: { sub: where().pathname.split('/')[5] ?? null }, division: { name: 'Harbor League', slug: 'harbor-league' },
      seasonPath: (page, sub) => `/dictator/harbor-league/2026/${page}${sub ? `/${sub}` : ''}`,
    }),
  };
});
vi.mock('../../../hooks/useApi', () => ({
  fetchApi: async (path, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : undefined;
    api.calls.push([options.method || 'GET', path, body]);
    const { state } = api;
    if (state.fail) throw new Error(state.fail);
    if (path.endsWith('/squad-rules')) return { data: options.method === 'PUT' ? body.rules.map((r, i) => ({ id: `r${i}`, kind: r.kind, params: { prefix: r.prefix, min: r.min }, label: `At least ${r.min} players with a roll number starting ${r.prefix}` })) : [] };
    if (path.endsWith('/funnel')) return { data: state.funnel };
    if (path.includes('/applications')) {
      const filter = new URLSearchParams(path.split('?')[1] || '');
      const rows = state.rows.filter((r) => (!filter.get('status') || r.status === filter.get('status')) && (!filter.get('hostel') || (r.hostel_id ?? 'none') === filter.get('hostel')));
      return { data: { applications: rows, requests: state.requests } };
    }
    if (path.startsWith('/admin/registration/players')) return { data: [{ id: 'p9', name: 'Found Person', place: 'Reds · 2025' }] };
    if (path.startsWith('/admin/registration/identity-requests/')) {
      if (state.refuseResolve) throw new Error('This request has already been resolved');
      state.requests = [];
      return { data: null };
    }
    if (options.method === 'PUT' && path.endsWith('/settings')) { state.settings = { ...body }; return { data: null }; }
    if (options.method === 'PUT') { state.draft = { ...body, based_on_version: state.versions[0]?.version ?? null }; return { data: null }; }
    if (path.endsWith('/publish')) { const version = state.versions.length + 1; state.versions.unshift({ id: `v${version}`, version, published_at: '2026-12-03T10:00:00Z' }); state.draft.based_on_version = version; return { data: { version } }; }
    if (path.endsWith('/hostels')) {
      const hostel = state.hostels.find(({ id }) => id === body.id);
      if (hostel) hostel.retired_at = body.retired ? '2026-12-20T09:00:00Z' : null;
      else state.hostels.push({ id: `h${state.hostels.length}`, name: body.name, retired_at: null });
      return { data: { id: body.id ?? 'h' } };
    }
    return { data: state.read() };
  },
}));

import RegistrationWorkspace from '../registration/RegistrationWorkspace';
import { ConfirmProvider } from '../kit';
import { ToastProvider } from '../../ui/Toast';

const key = (mode, extra = {}) => ({ mode, ...extra });
const defaults = () => ({
  fields: {
    phone: key('required', { label: 'Mobile number', pattern: '(\\+91[ -]?)?[6-9][0-9]{9}', patternMessage: 'Enter a 10-digit Indian mobile number' }),
    residence: key('required'), hostel: key('required'), positions: key('required'), foot: key('required'), jersey: key('required'),
  },
  questions: [],
});
const season = { id: 's1', name: 'Winter' };

beforeEach(() => {
  api.calls = [];
  const state = {
    settings: null, draft: null, versions: [], hostels: [],
    funnel: {
      statuses: { started: 3, draft: 0, confirmed: 2, review: 1, refused: 0, withdrawn: 0 },
      hostels: [{ id: 'h1', name: 'Kaveri', started: 2, confirmed: 2 }, { id: null, name: null, started: 1, confirmed: 0 }],
      years: [{ year: 2025, started: 3, confirmed: 2 }],
    },
    rows: [
      { id: 'a1', name: 'Asha', roll_number: '2025abc0001', hostel_id: 'h1', hostel_name: 'Kaveri', status: 'confirmed', submitted_at: '2026-12-01T10:00:00Z', custom: { shirt: 'M' } },
      { id: 'a2', name: 'Bala', roll_number: '2025abc0002', hostel_id: 'h1', hostel_name: 'Kaveri', status: 'confirmed', submitted_at: '2026-12-01T11:00:00Z' },
      { id: 'a3', name: 'Cara', roll_number: '2025abc0003', hostel_id: null, hostel_name: null, status: 'review', submitted_at: '2026-12-01T12:00:00Z' },
    ],
    requests: [{
      id: 'r1', kind: 'played_before', user_id: 'u3', email: 'cara@example.test', details: { player_id: 'p1', team: 'Reds' },
      applicant: { name: 'Cara', legal_name: 'Cara C', roll_number: '2025abc0003', status: 'review', submitted_at: '2026-12-01T12:00:00Z' },
      candidates: [{ id: 'p1', name: 'Cara Earlier', place: 'Reds · 2024' }],
    }],
    read: () => ({ season: { id: 's1', name: 'Winter', division_id: 'd1' }, settings: state.settings, draft: state.draft, versions: state.versions, hostels: state.hostels, copyFrom: [], defaults: defaults() }),
  };
  api.state = state;
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function Where() { const { pathname, hash } = useLocation(); return <output aria-label="address">{pathname + hash}</output>; }
const show = (path = '/dictator/harbor-league/2026/registration') => render(
  <MemoryRouter initialEntries={[path]}><ConfirmProvider><ToastProvider>
    <Routes><Route path="/dictator/*" element={<><RegistrationWorkspace season={season} /><Where /></>} /></Routes>
  </ToastProvider></ConfirmProvider></MemoryRouter>,
);
const panel = () => screen.getByRole('dialog');
const confirmYes = async (name) => fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name }));
const applicants = () => within(screen.getByRole('list', { name: 'Applicants' })).getAllByRole('listitem');

it('shows the five parts on one page, with a rail and a menu to jump between them, and counts what waits for review', async () => {
  show();
  for (const name of ['Applicants', 'Review', 'Window & hostels', 'Squad rules', 'Form', 'Exports']) expect(screen.getByRole('region', { name })).toBeTruthy();
  const rail = screen.getByRole('navigation', { name: 'On this page' });
  expect(within(rail).getAllByRole('link').map((l) => l.getAttribute('href'))).toEqual(['#applicants', '#review', '#window', '#squad', '#form', '#exports']);
  await waitFor(() => expect(within(rail).getByRole('link', { name: /Review/ }).textContent).toBe('Review1'));
  expect(screen.getByRole('button', { name: 'Part of the page: Applicants' })).toBeTruthy();
  fireEvent.click(within(rail).getByRole('link', { name: 'Form' }));
  expect(within(rail).getByRole('link', { name: 'Form' }).getAttribute('aria-current')).toBe('location');
});

it('opens an old sub-page address on the same part of the one page', async () => {
  show('/dictator/harbor-league/2026/registration/review');
  await waitFor(() => expect(screen.getByRole('status', { name: 'address' }).textContent).toBe('/dictator/harbor-league/2026/registration#review'));
  expect(screen.getByRole('region', { name: 'Review' })).toBeTruthy();
});

it('opens the list each figure counts, and an applicant\'s answers in the panel', async () => {
  show();
  await waitFor(() => expect(applicants()).toHaveLength(3));
  fireEvent.click(screen.getByRole('button', { name: /^1\s*In review$/ }));
  await waitFor(() => expect(applicants()).toHaveLength(1));
  expect(api.calls.at(-1)[1]).toBe('/admin/seasons/s1/registration/applications?status=review');
  fireEvent.click(screen.getByRole('button', { name: /No hostel/ }));
  await waitFor(() => expect(api.calls.at(-1)[1]).toBe('/admin/seasons/s1/registration/applications?hostel=none'));
  fireEvent.click(screen.getByRole('button', { name: /No hostel/ }));
  await waitFor(() => expect(applicants()).toHaveLength(3));
  fireEvent.click(within(applicants()[0]).getByRole('button'));
  expect(within(panel()).getByText('2025abc0001')).toBeTruthy();
  expect(within(panel()).getByText('shirt')).toBeTruthy();
});

it('links a claim to the player the system found, in the panel', async () => {
  show();
  fireEvent.click(within(await screen.findByRole('list', { name: 'Requests to review' })).getByRole('button'));
  expect(within(panel()).getByText('Says they played before')).toBeTruthy();
  fireEvent.click(within(within(panel()).getByRole('list', { name: /could be/ })).getByRole('button', { name: 'Link Cara Earlier' }));
  expect(api.calls.some(([method]) => method === 'POST')).toBe(false);
  await confirmYes('Link');
  expect((await screen.findByText('Cara is linked to Cara Earlier and confirmed.')).closest('[role="status"]')).toBeTruthy();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(api.calls.find(([m]) => m === 'POST')).toEqual(['POST', '/admin/registration/identity-requests/r1', { decision: 'link', player: 'p1' }]);
  expect(screen.getByText('Nothing to review.')).toBeTruthy();
});

it('finds another player, asks before linking, and shows a refusal from the server in the panel', async () => {
  api.state.refuseResolve = true;
  show();
  fireEvent.click(within(await screen.findByRole('list', { name: 'Requests to review' })).getByRole('button'));
  fireEvent.change(within(panel()).getByLabelText('Find another player'), { target: { value: 'Found' } });
  fireEvent.click(within(panel()).getByRole('button', { name: /Find/ }));
  fireEvent.click(within(await within(panel()).findByRole('list', { name: 'Players found' })).getByRole('button', { name: 'Link Found Person' }));
  expect((await screen.findByRole('alertdialog')).textContent).toContain('Link Cara to Found Person?');
  await confirmYes('Link');
  expect((await within(panel()).findByRole('alert')).textContent).toBe('This request has already been resolved');
});

it('tests a value against the phone pattern, and refuses an unsafe pattern without calling the server', async () => {
  show();
  fireEvent.click(await screen.findByRole('button', { name: /Mobile number: Required/ }));
  const box = within(panel()).getByLabelText('Test a value for Mobile number');
  fireEvent.change(box, { target: { value: '12345' } });
  expect(within(panel()).getByText('Enter a 10-digit Indian mobile number', { selector: '[role=status]' })).toBeTruthy();
  fireEvent.change(box, { target: { value: '9876543210' } });
  expect(within(panel()).getByText('Matches.')).toBeTruthy();
  fireEvent.change(within(panel()).getByLabelText('Mobile number pattern'), { target: { value: '(a)\\1' } });
  expect(within(panel()).getByText('Backreferences are not allowed.')).toBeTruthy();
  fireEvent.click(within(panel()).getByRole('button', { name: 'Done' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  expect((await screen.findAllByRole('alert')).map((a) => a.textContent).join(' ')).toMatch(/Mobile number: Backreferences/);
  expect(api.calls.some(([method]) => method === 'PUT')).toBe(false);
});

it('adds a first-year question and makes the mobile optional in the panel, then saves and publishes', async () => {
  show();
  fireEvent.click(await screen.findByRole('button', { name: /Add question/ }));
  fireEvent.change(within(panel()).getByLabelText('Question'), { target: { value: 'Entrance rank' } });
  fireEvent.click(within(panel()).getByRole('button', { name: 'Only show when…' }));
  fireEvent.change(within(panel()).getByLabelText('Value'), { target: { value: '2026' } });
  fireEvent.click(within(panel()).getByRole('button', { name: 'Done' }));
  expect(within(screen.getByRole('list', { name: 'Questions' })).getByText('Entrance rank')).toBeTruthy();
  // Everyone lives in a hostel: residence is not offered at all.
  expect(within(screen.getByRole('list', { name: 'Fields' })).queryByText(/Residence/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Mobile number: Required/ }));
  fireEvent.click(within(within(panel()).getByRole('radiogroup', { name: 'Mobile number requirement' })).getByRole('radio', { name: 'Optional' }));
  fireEvent.click(within(panel()).getByRole('button', { name: 'Done' }));

  expect(screen.getByText('Unsaved changes')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Publish' }).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  await screen.findByText(/Draft saved\. Applicants/);
  const saved = api.calls.find(([method, path]) => method === 'PUT' && path.endsWith('/form/draft'))[2];
  expect(saved.fields.phone.mode).toBe('optional');
  expect(saved.questions).toEqual([{ id: 'question', type: 'text', label: 'Entrance rank', required: false, condition: { field: 'roll_number', op: 'prefix', value: '2026' } }]);

  await waitFor(() => expect(screen.getByRole('button', { name: 'Publish' }).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
  await confirmYes('Publish');
  await screen.findByText('Form published.');
  expect(screen.getByText('Matches version 1')).toBeTruthy();
});

it('a question added and then closed without Done is not kept', async () => {
  show();
  fireEvent.click(await screen.findByRole('button', { name: /Add question/ }));
  fireEvent.click(within(panel()).getByRole('button', { name: 'Close' }));
  expect(screen.getByText('No questions of your own.')).toBeTruthy();
});

it('changes question order in the panel and saves it with the draft', async () => {
  api.state.draft = { ...defaults(), based_on_version: null, questions: [
    { id: 'first', label: 'First question', type: 'text', required: false },
    { id: 'second', label: 'Second question', type: 'text', required: false },
  ] };
  show();
  fireEvent.click(await screen.findByRole('button', { name: /Second question/ }));
  pick('Position in form', '1');
  fireEvent.click(within(panel()).getByRole('button', { name: 'Done' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  await screen.findByText(/Draft saved\. Applicants/);
  const saved = api.calls.find(([method, path]) => method === 'PUT' && path.endsWith('/form/draft'))[2];
  expect(saved.questions.map(({ id }) => id)).toEqual(['second', 'first']);
});

it('saves the window in the panel, refusing a close before the open, and adds a hostel', async () => {
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
  fireEvent.change(within(panel()).getByLabelText('Registration opens'), { target: { value: '2026-12-10T09:00' } });
  fireEvent.change(within(panel()).getByLabelText('Registration closes'), { target: { value: '2026-12-09T09:00' } });
  fireEvent.click(within(panel()).getByRole('button', { name: 'Save' }));
  expect((await within(panel()).findByRole('alert')).textContent).toMatch(/close after it opens/);
  expect(api.calls.some(([method]) => method === 'PUT')).toBe(false);

  fireEvent.change(within(panel()).getByLabelText('Registration closes'), { target: { value: '2026-12-20T09:00' } });
  fireEvent.change(within(panel()).getByLabelText('Teaming opens'), { target: { value: '2026-12-12T09:00' } });
  fireEvent.change(within(panel()).getByLabelText('Teaming closes'), { target: { value: '2026-12-19T09:00' } });
  fireEvent.change(within(panel()).getByLabelText('Maximum squad'), { target: { value: '10' } });
  fireEvent.click(within(panel()).getByText('Applicants may ask to captain'));
  fireEvent.click(within(panel()).getByRole('button', { name: 'Save' }));
  await screen.findByText('Settings saved.');
  const sent = api.calls.find(([method]) => method === 'PUT')[2];
  expect(sent).toMatchObject({ squad_min: 7, squad_max: 10, max_teams: null, captain_applications: true, roll_patterns: [] });
  expect(sent.closes_at).toBe(new Date('2026-12-20T09:00').toISOString());
  expect(sent.teaming_opens_at).toBe(new Date('2026-12-12T09:00').toISOString());
  expect(sent.teaming_closes_at).toBe(new Date('2026-12-19T09:00').toISOString());

  fireEvent.click(screen.getByRole('button', { name: /Add hostel/ }));
  fireEvent.change(within(panel()).getByLabelText('Hostel name'), { target: { value: 'Block A' } });
  fireEvent.click(within(panel()).getByRole('button', { name: 'Add hostel' }));
  await screen.findByText('Block A added.');
  expect(api.calls).toContainEqual(['POST', '/admin/divisions/d1/hostels', { name: 'Block A' }]);
  fireEvent.click(within(screen.getByRole('list', { name: 'Hostel list' })).getByRole('button', { name: 'Block A' }));
  fireEvent.click(within(panel()).getByRole('button', { name: 'Retire' }));
  await screen.findByText('Block A retired.');
  expect(api.calls).toContainEqual(['POST', '/admin/divisions/d1/hostels', { id: 'h0', name: 'Block A', retired: true }]);
  fireEvent.click(within(screen.getByRole('list', { name: 'Hostel list' })).getByRole('button', { name: /Block A.*Retired/ }));
  fireEvent.click(within(panel()).getByRole('button', { name: 'Bring back' }));
  await screen.findByText('Block A is back.');
  expect(api.calls).toContainEqual(['POST', '/admin/divisions/d1/hostels', { id: 'h0', name: 'Block A', retired: false }]);
});

it('shows a load failure with a way to try again', async () => {
  api.state.fail = 'The server is unavailable';
  show();
  const window = screen.getByRole('region', { name: 'Window & hostels' });
  expect((await within(window).findByRole('alert')).textContent).toMatch(/unavailable/);
  api.state.fail = null;
  fireEvent.click(within(window).getByRole('button', { name: 'Try again' }));
  await screen.findByRole('region', { name: 'Window and limits' });
});

it('adds a squad rule in the panel, refusing a bad one before the server, and lists it', async () => {
  show();
  const part = within(await screen.findByRole('region', { name: 'Squad rules' }));
  expect(await part.findByText(/No rules/)).toBeTruthy();
  fireEvent.click(part.getByRole('button', { name: 'Add a rule' }));
  const panel = within(await screen.findByRole('dialog', { name: 'Add a rule' }));
  fireEvent.change(panel.getByLabelText('Roll number starts with'), { target: { value: '20 26' } });
  fireEvent.click(panel.getByRole('button', { name: 'Add rule' }));
  expect(await screen.findByText(/start of the roll number/)).toBeTruthy();
  fireEvent.change(panel.getByLabelText('Roll number starts with'), { target: { value: '2026' } });
  fireEvent.change(panel.getByLabelText('At least this many players'), { target: { value: '3' } });
  fireEvent.click(panel.getByRole('button', { name: 'Add rule' }));
  expect(await part.findByRole('button', { name: 'At least 3 players with a roll number starting 2026' })).toBeTruthy();
  expect(api.calls.filter(([m, p]) => m === 'PUT' && p.endsWith('/squad-rules'))[0][2]).toEqual({ rules: [{ kind: 'roll_prefix_min', prefix: '2026', min: 3 }] });
});
