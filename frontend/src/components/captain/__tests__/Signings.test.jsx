// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ConfirmProvider } from '../../admin/kit';
import { fetchApi } from '../../../hooks/useApi';
import Signings from '../Signings';

vi.mock('../scope', () => ({ useCaptainScope: () => ({ current: { entry: 'entry' } }) }));
vi.mock('../../../hooks/useApi', () => ({ fetchApi: vi.fn() }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

it('copies the new invite URL to the clipboard on a phone', async () => {
  const token = 'Ab3dE5fGh7Jk9Lm1';
  const share = vi.fn();
  const writeText = vi.fn().mockResolvedValue();
  vi.stubGlobal('navigator', { share, clipboard: { writeText } });
  fetchApi.mockImplementation(async (endpoint) => {
    if (endpoint.endsWith('/links')) {
      return { data: { id: 'new-invite', token, expires_at: '2027-01-01T00:00:00Z' } };
    }
    if (endpoint.endsWith('/rules')) return { data: [] };
    return { data: { entry: { name: 'Kites' }, window: { teaming_open: false }, squad: [], offers: [], links: [], squad_min: 0, squad_max: 8 } };
  });

  render(<ConfirmProvider><Signings /></ConfirmProvider>);
  fireEvent.click(await screen.findByRole('button', { name: 'Join links' }));
  const panel = within(await screen.findByRole('dialog', { name: 'Join links' }));
  fireEvent.click(panel.getByRole('button', { name: 'Create join link' }));
  fireEvent.click(await panel.findByRole('button', { name: 'Copy link' }));
  expect(await panel.findByText('Link copied.')).toBeTruthy();
  expect(writeText).toHaveBeenCalledExactlyOnceWith(`${window.location.origin}/j/${token}`);
  expect(share).not.toHaveBeenCalled();
});
