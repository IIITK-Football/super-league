// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ShareMatch from '../ShareMatch';
import { fetchApi } from '../../../hooks/useApi';

vi.mock('../../../hooks/useApi', () => ({ fetchApi: vi.fn() }));
beforeEach(() => { fetchApi.mockReset(); fetchApi.mockResolvedValue({ data: { message: 'Come and watch' } }); });
afterEach(() => { cleanup(); delete navigator.share; vi.restoreAllMocks(); });

it('shares the division link with the dictator\'s message, on the system sheet', async () => {
  navigator.share = vi.fn().mockResolvedValue();
  render(<ShareMatch division="harbor" season="2026" />);
  fireEvent.click(screen.getByRole('button', { name: 'Share' }));
  await waitFor(() => expect(navigator.share).toHaveBeenCalledWith({ text: 'Come and watch', url: `${window.location.origin}/go/harbor/2026` }));
  expect(fetchApi).toHaveBeenCalledWith('/share/target?division=harbor&season=2026');
});

it('copies the message and link elsewhere, says so, and still shares the link when the message cannot be read', async () => {
  const writeText = vi.fn().mockResolvedValue();
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  render(<ShareMatch division="harbor" season="2026" />);
  fireEvent.click(screen.getByRole('button', { name: 'Share' }));
  expect(await screen.findByRole('button', { name: 'Link copied' })).toBeTruthy();
  expect(writeText).toHaveBeenCalledWith(`Come and watch ${window.location.origin}/go/harbor/2026`);
  cleanup();
  fetchApi.mockRejectedValueOnce(new Error('down'));
  render(<ShareMatch division="harbor" season="2026" />);
  fireEvent.click(screen.getByRole('button', { name: 'Share' }));
  await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(`${window.location.origin}/go/harbor/2026`));
});
