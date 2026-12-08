// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CaptainApplication } from '../CaptainApplication';
import { CaptainApplications } from '../../../components/admin/teams/CaptainApplications';

const { fetchApi } = vi.hoisted(() => ({ fetchApi: vi.fn() }));
vi.mock('../../../hooks/useApi', () => ({ fetchApi }));
afterEach(() => { cleanup(); fetchApi.mockReset(); });
const endpoint = '/registration/captain?division=league&season=2026';

it('sends a captain request for a returning team and displays its status', async () => {
  const choices = [{ team_id: 'returning', name: 'Harbour' }];
  fetchApi.mockResolvedValueOnce({ data: { request: null, choices, captain_applications: true } })
    .mockResolvedValueOnce({ data: { id: 'request' } })
    .mockResolvedValueOnce({ data: { request: { id: 'request', team_id: 'returning', team: { name: 'Harbour' }, status: 'pending' }, choices, captain_applications: true } });
  render(<CaptainApplication endpoint={endpoint} open enabled />);
  fireEvent.click(await screen.findByRole('button', { name: 'I want to captain' }));
  fireEvent.click(screen.getByRole('button', { name: /^Team/ }));
  fireEvent.click(screen.getByRole('menuitemradio', { name: /^Harbour/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Send application' }));
  expect(await screen.findByText('Awaiting a decision')).toBeTruthy();
  expect(fetchApi).toHaveBeenCalledWith(endpoint, { method: 'POST', body: JSON.stringify({ team_id: 'returning', statement: null }) });
});

it('sends a new team and keeps refused values visible for correction', async () => {
  fetchApi.mockResolvedValueOnce({ data: { request: null, choices: [], captain_applications: true } })
    .mockRejectedValueOnce(new Error('That name has already been taken.'));
  render(<CaptainApplication endpoint={endpoint} open enabled />);
  fireEvent.click(await screen.findByRole('button', { name: 'I want to captain' }));
  fireEvent.change(screen.getByLabelText('Team name'), { target: { value: 'New club' } });
  fireEvent.change(screen.getByLabelText('Short name'), { target: { value: 'nc' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send application' }));
  expect((await screen.findByRole('alert')).textContent).toBe('That name has already been taken.');
  expect(screen.getByLabelText('Team name').value).toBe('New club');
  expect(fetchApi).toHaveBeenCalledWith(endpoint, { method: 'POST', body: JSON.stringify({ new_name: 'New club', new_short_name: 'NC', statement: null }) });
});

it('approves a short list in one call and reports each result', async () => {
  const ano = { id: 'ano', status: 'pending', applicant: { name: 'Ano' }, team: { name: 'Harbour' }, history: [] };
  const bea = { id: 'bea', status: 'pending', applicant: { name: 'Bea' }, team: { name: 'Forest', new: true }, history: [] };
  fetchApi.mockResolvedValueOnce({ data: [ano, bea] })
    .mockResolvedValueOnce({ data: [{ id: 'ano', status: 'approved' }, { id: 'bea', status: 'needs_review', reason: 'Already captained' }] })
    .mockResolvedValueOnce({ data: [{ ...ano, status: 'approved' }, { ...bea, status: 'needs_review' }] });
  render(<CaptainApplications season={{ id: 'season' }} />);
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Select Ano' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select Bea' }));
  fireEvent.click(screen.getByRole('button', { name: 'Approve selected' }));
  expect(await screen.findByText('Approved')).toBeTruthy();
  expect(screen.getByText('Already captained')).toBeTruthy();
  expect(fetchApi).toHaveBeenCalledWith('/admin/seasons/season/registration/captains/approve',
    { method: 'POST', body: JSON.stringify({ ids: ['ano', 'bea'] }) });
});
