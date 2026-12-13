// @vitest-environment jsdom
// Group: frontend-components. A dictator's custom cover for one fixture: upload, save on the match, remove, and the
// server's refusal shown as it is.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchApi } from '../../../hooks/useApi';
import { CustomCover } from '../CustomCover';

vi.mock('../../../hooks/useApi', () => ({ fetchApi: vi.fn() }));

const withCover = (url) => ({ data: { content: [{ kind: 'match', match_id: 'm', custom: true, image_url: url }] } });
const base = '/admin/seasons/s/share';
const file = new File(['x'], 'cover.png', { type: 'image/png' });
const choose = () => act(async () => { fireEvent.change(screen.getByLabelText('Choose a custom cover'), { target: { files: [file] } }); });

beforeEach(() => fetchApi.mockReset());
afterEach(cleanup);

describe('CustomCover', () => {
  it('uploads, saves it on the fixture, and removes it', async () => {
    fetchApi.mockImplementation(async (path, options) => {
      if (path === `${base}/image`) return { data: { image_url: '/cover-1200x630.png' } };
      if (options?.method === 'PUT') return withCover(JSON.parse(options.body).fields.image_url);
      return { data: { content: [] } };
    });
    await act(async () => { render(<CustomCover matchId="m" seasonId="s" />); });
    await choose();
    expect(fetchApi).toHaveBeenCalledWith(base, { method: 'PUT', body: JSON.stringify({ kind: 'match', ref: 'm', fields: { image_url: '/cover-1200x630.png', custom: true } }) });
    expect(screen.getByRole('img').getAttribute('src')).toBe('/cover-1200x630.png');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Remove custom cover' })); });
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('shows the server’s refusal', async () => {
    fetchApi.mockImplementation(async (path) => {
      if (path === `${base}/image`) throw new Error('A cover must be exactly 1200×630 pixels.');
      return { data: { content: [] } };
    });
    await act(async () => { render(<CustomCover matchId="m" seasonId="s" />); });
    await choose();
    expect(screen.getByRole('alert').textContent).toBe('A cover must be exactly 1200×630 pixels.');
  });
});
