// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ShareMatch from '../ShareMatch';
import { fetchApi } from '../../../hooks/useApi';

vi.mock('../../../hooks/useApi', () => ({ fetchApi: vi.fn() }));
const writeText = vi.fn();
const systemShare = vi.fn();

beforeEach(() => {
  writeText.mockReset().mockResolvedValue();
  systemShare.mockReset();
  fetchApi.mockReset().mockResolvedValue({ data: { url: '/s/Ab3dE5f' } });
  vi.stubGlobal('navigator', { clipboard: { writeText }, share: systemShare });
  vi.stubGlobal('ClipboardItem', undefined);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it.each([
  ['division', undefined, 'go', { division: 'harbor', season: '2026' }],
  ['fixture', '26d28f22-b54c-54ac-6fbb-05be34443814', 'match', { id: '26d28f22-b54c-54ac-6fbb-05be34443814' }],
])('copies only the short URL for a %s', async (_label, match, scope, params) => {
  render(<ShareMatch division="harbor" season="2026" match={match} />);
  fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
  expect(await screen.findByRole('button', { name: 'Link copied' })).toBeTruthy();
  expect(writeText).toHaveBeenCalledExactlyOnceWith(`${window.location.origin}/s/Ab3dE5f`);
  expect(systemShare).not.toHaveBeenCalled();
  expect(fetchApi).toHaveBeenCalledExactlyOnceWith('/share/link', {
    method: 'POST', body: JSON.stringify({ scope, params, version: '' }),
  });
});

it('reports failure if the short URL cannot be created', async () => {
  fetchApi.mockRejectedValue(new Error('Offline'));
  render(<ShareMatch division="harbor" season="2026" />);
  fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
  expect((await screen.findByRole('alert')).textContent).toBe('The link could not be copied.');
  expect(writeText).not.toHaveBeenCalled();
});
