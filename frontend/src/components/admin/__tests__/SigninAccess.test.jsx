// @vitest-environment jsdom
// Group: frontend-components. Sign-in access: the allowed domains and addresses, adding, removing behind the confirm
// card, and the loading, empty and error states.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SigninAccess from '../SigninAccess';
import { ConfirmProvider } from '../kit';
import { fetchApi } from '../../../hooks/useApi';

vi.mock('../../../hooks/useApi', () => ({ fetchApi: vi.fn() }));
vi.mock('../AuditHistory', () => ({ default: ({ only }) => <p>History of {only}</p> }));

const college = { id: 'r1', kind: 'domain', value: 'iiitkottayam.ac.in', created_at: '2026-12-01T00:00:00Z' };
const guest = { id: 'r2', kind: 'email', value: 'guest@example.org', created_at: '2026-12-02T00:00:00Z' };
const show = () => render(<ConfirmProvider><SigninAccess /></ConfirmProvider>);

beforeEach(() => fetchApi.mockReset());
afterEach(cleanup);

describe('sign-in access', () => {
  it('lists the domains and addresses and shows the history', async () => {
    fetchApi.mockResolvedValueOnce({ data: [college, guest] });
    show();
    expect(await screen.findByRole('button', { name: 'iiitkottayam.ac.in' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'guest@example.org' })).toBeTruthy();
    expect(screen.getByText('History of signin_access_rules')).toBeTruthy();
  });

  it('retries a failed read', async () => {
    fetchApi.mockRejectedValueOnce(new Error('Rules unavailable.'));
    show();
    expect(await screen.findByText(/Rules unavailable/)).toBeTruthy();
    fetchApi.mockResolvedValueOnce({ data: [college] });
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByRole('button', { name: 'iiitkottayam.ac.in' })).toBeTruthy();
  });

  it('says so when nobody is allowed', async () => {
    fetchApi.mockResolvedValueOnce({ data: [] });
    show();
    expect(await screen.findByText(/Nobody can sign up right now/)).toBeTruthy();
  });

  it('adds a domain and shows what changed', async () => {
    fetchApi.mockResolvedValueOnce({ data: [college] });
    show();
    await screen.findByRole('button', { name: 'iiitkottayam.ac.in' });
    fireEvent.click(screen.getByRole('button', { name: 'Allow sign-ups' }));
    const panel = within(await screen.findByRole('dialog'));
    fireEvent.change(panel.getByLabelText('Domain', { exact: true }), { target: { value: 'Other.edu' } });
    fetchApi.mockResolvedValueOnce({ data: { id: 'r3' } }).mockResolvedValueOnce({ data: [college, { ...college, id: 'r3', value: 'other.edu' }] });
    fireEvent.click(panel.getByRole('button', { name: 'Allow' }));
    expect(await screen.findByText(/Accounts on Other.edu can now sign up/)).toBeTruthy();
    expect(fetchApi).toHaveBeenCalledWith('/admin/signin-access', { method: 'POST', body: JSON.stringify({ kind: 'domain', value: 'Other.edu' }) });
    expect(await screen.findByRole('button', { name: 'other.edu' })).toBeTruthy();
  });

  it('shows the server refusal inside the sheet', async () => {
    fetchApi.mockResolvedValueOnce({ data: [college] });
    show();
    await screen.findByRole('button', { name: 'iiitkottayam.ac.in' });
    fireEvent.click(screen.getByRole('button', { name: 'Allow sign-ups' }));
    const panel = within(await screen.findByRole('dialog'));
    fireEvent.change(panel.getByLabelText('Domain', { exact: true }), { target: { value: 'iiitkottayam.ac.in' } });
    fetchApi.mockRejectedValueOnce(new Error('That already exists.'));
    fireEvent.click(panel.getByRole('button', { name: 'Allow' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/already exists/);
  });

  it('removes a rule only after the confirm card', async () => {
    fetchApi.mockResolvedValueOnce({ data: [college, guest] });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'guest@example.org' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Stop allowing' }));
    expect(await screen.findByText(/keep it and can still sign in/)).toBeTruthy();
    expect(fetchApi).toHaveBeenCalledTimes(1);
    fetchApi.mockResolvedValueOnce({ data: null }).mockResolvedValueOnce({ data: [college] });
    const card = screen.getAllByRole('button', { name: 'Stop allowing' }).at(-1);
    fireEvent.click(card);
    await waitFor(() => expect(fetchApi).toHaveBeenCalledWith('/admin/signin-access/r2', { method: 'DELETE' }));
    expect(await screen.findByText(/no longer allowed/)).toBeTruthy();
  });
});
