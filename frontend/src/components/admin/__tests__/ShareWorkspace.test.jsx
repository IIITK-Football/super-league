// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ShareWorkspace from '../ShareWorkspace';
import { ConfirmProvider } from '../kit';
import { ToastProvider } from '../../ui/Toast';
import { fetchApi } from '../../../hooks/useApi';

vi.mock('../../../hooks/useApi', () => ({ fetchApi: vi.fn() }));
vi.mock('../kit/scope', () => ({ useDashboardScope: () => ({ division: { name: 'Harbor League' } }) }));

const base = '/admin/seasons/s1/share';
const state = (content = []) => ({
  link: '/go/harbor/2026', division: 'harbor', season: '2026', content,
  stages: [{ id: 'st1', name: 'Quarter-finals', sort_order: 1 }],
  matches: [{ id: 'm1', date: '2026-12-20T10:00:00Z', status: 'scheduled', home: { name: 'Ash' }, away: { name: 'Birch' } }],
  preview: { match: { id: 'm1', home: 'Ash', away: 'Birch', status: 'scheduled' }, destination: '/matches/m1' },
});
const show = () => render(<ToastProvider><ConfirmProvider><ShareWorkspace season={{ id: 's1' }} /></ConfirmProvider></ToastProvider>);
beforeEach(() => fetchApi.mockReset());
afterEach(cleanup);

describe('share settings', () => {
  it('shows the link and what it opens now, and retries a failed read', async () => {
    fetchApi.mockRejectedValueOnce(new Error('Share is unavailable.')).mockResolvedValueOnce({ data: state() });
    show();
    expect((await screen.findByRole('alert')).textContent).toContain('Share is unavailable.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('/go/harbor/2026')).toBeTruthy();
    expect(screen.getByText('Ash v Birch')).toBeTruthy();
  });

  it('pins a match, words the preview and saves it', async () => {
    fetchApi.mockResolvedValueOnce({ data: state() });
    show();
    fireEvent.click((await screen.findAllByRole('button', { name: 'Edit' }))[0]);
    const panel = within(await screen.findByRole('dialog'));
    fireEvent.change(panel.getByLabelText('Title'), { target: { value: 'Derby day' } });
    fireEvent.click(panel.getByRole('button', { name: /^Match to share/ }));
    fireEvent.click(await screen.findByRole('menuitemradio', { name: /Ash v Birch/ }));
    fetchApi.mockResolvedValueOnce({ data: state() }).mockResolvedValueOnce({ data: state([{ kind: 'division', title: 'Derby day' }]) });
    fireEvent.click(panel.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(fetchApi).toHaveBeenCalledWith(base, { method: 'PUT', body: JSON.stringify({ kind: 'division', ref: null, fields: {
      title: 'Derby day', description: '', message: '', image_url: '', pinned_match_id: 'm1', destination: 'match' } }) }));
    expect(await screen.findByText('Derby day')).toBeTruthy();
  });

  it('gives a stage its own text and removes it after asking', async () => {
    fetchApi.mockResolvedValueOnce({ data: state([{ kind: 'stage', stage_id: 'st1', title: 'Cup night' }]) });
    show();
    fireEvent.click(await screen.findByRole('button', { name: /Quarter-finals/ }));
    const panel = within(await screen.findByRole('dialog'));
    expect(panel.getByLabelText('Title').value).toBe('Cup night');
    fetchApi.mockResolvedValueOnce({ data: {} }).mockResolvedValueOnce({ data: state() });
    fireEvent.click(panel.getByRole('button', { name: 'Remove' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Remove', hidden: false }).catch(() => screen.getAllByRole('button', { name: 'Remove' })[1]));
    await waitFor(() => expect(fetchApi).toHaveBeenCalledWith(base, { method: 'DELETE', body: JSON.stringify({ kind: 'stage', ref: 'st1' }) }));
  });
});
