// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ShareMatch from '../ShareMatch';
import { fetchApi } from '../../../hooks/useApi';

vi.mock('../../../hooks/useApi', () => ({ fetchApi: vi.fn() }));
// The short-link request answers a code; every other read answers the dictator's message.
const answer = (endpoint) => (endpoint === '/share/link' ? { data: { url: '/s/Ab3dE5f' } } : { data: { message: 'Come and watch' } });
beforeEach(() => { fetchApi.mockReset(); fetchApi.mockImplementation(async (endpoint) => answer(endpoint)); });
afterEach(() => { cleanup(); delete navigator.share; vi.restoreAllMocks(); });

it('shares the division link with the dictator\'s message, on the system sheet', async () => {
  navigator.share = vi.fn().mockResolvedValue();
  render(<ShareMatch division="harbor" season="2026" />);
  fireEvent.click(screen.getByRole('button', { name: 'Share' }));
  await waitFor(() => expect(navigator.share).toHaveBeenCalledWith({ text: 'Come and watch', url: `${window.location.origin}/s/Ab3dE5f` }));
  expect(JSON.parse(fetchApi.mock.calls.find(([e]) => e === '/share/link')[1].body)).toEqual({ scope: 'go', params: { division: 'harbor', season: '2026' }, version: '' });
  expect(fetchApi).toHaveBeenCalledWith('/share/target?division=harbor&season=2026');
});

it('copies the message and link elsewhere, says so, and still shares the link when the message cannot be read', async () => {
  const writeText = vi.fn().mockResolvedValue();
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  render(<ShareMatch division="harbor" season="2026" />);
  fireEvent.click(screen.getByRole('button', { name: 'Share' }));
  expect(await screen.findByRole('button', { name: 'Link copied' })).toBeTruthy();
  expect(writeText).toHaveBeenCalledWith(`Come and watch ${window.location.origin}/s/Ab3dE5f`);
  cleanup();
  fetchApi.mockImplementation(async () => { throw new Error('down'); });
  render(<ShareMatch division="harbor" season="2026" />);
  fireEvent.click(screen.getByRole('button', { name: 'Share' }));
  await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(`${window.location.origin}/go/harbor/2026`));
});

it('shares the match page\'s own short link on a match page', async () => {
  navigator.share = vi.fn().mockResolvedValue();
  render(<ShareMatch division="harbor" season="2026" match="26d28f22-b54c-54ac-6fbb-05be34443814" />);
  fireEvent.click(screen.getByRole('button', { name: 'Share' }));
  await waitFor(() => expect(navigator.share).toHaveBeenCalled());
  expect(JSON.parse(fetchApi.mock.calls.find(([e]) => e === '/share/link')[1].body).scope).toBe('match');
});
