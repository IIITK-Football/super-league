// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { fetchApi } from '../../../hooks/useApi';
import { ConfirmProvider } from '../kit';
import PartnerFeed from '../PartnerFeed';

vi.mock('../../../hooks/useApi', () => ({ fetchApi: vi.fn() }));
afterEach(() => { cleanup(); vi.resetAllMocks(); });

it('reveals an issued key once and confirms revocation from the partner row', async () => {
  const metadata = { id: 'one', label: 'Campus fixtures', created_at: new Date().toISOString(), revoked_at: null };
  fetchApi.mockResolvedValueOnce({ data: [] })
    .mockResolvedValueOnce({ data: { ...metadata, key: 'example-value' } })
    .mockResolvedValueOnce({ data: { ...metadata, revoked_at: metadata.created_at } });
  render(<ConfirmProvider><PartnerFeed /></ConfirmProvider>);
  fireEvent.click(await screen.findByRole('button', { name: 'Issue key' }));
  const form = await screen.findByRole('dialog', { name: 'Issue partner key' });
  fireEvent.change(within(form).getByLabelText('Partner name'), { target: { value: metadata.label } });
  fireEvent.click(within(form).getByRole('button', { name: 'Issue key' }));
  const issued = await screen.findByRole('dialog', { name: 'Partner key issued' });
  expect(within(issued).getByLabelText('Partner key').value).toBe('example-value');
  fireEvent.click(within(issued).getByRole('button', { name: /Close/i }));
  expect(screen.queryByLabelText('Partner key')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Campus fixtures/ }));
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Campus fixtures' })).getByRole('button', { name: 'Revoke key' }));
  const confirmation = await screen.findByRole('alertdialog');
  fireEvent.click(within(confirmation).getByRole('button', { name: 'Revoke key' }));
  expect(await screen.findByText('Key revoked.')).toBeTruthy();
  expect(fetchApi).toHaveBeenLastCalledWith('/admin/partner-keys/one', { method: 'DELETE' });
});
