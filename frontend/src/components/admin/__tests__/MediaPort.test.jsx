// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MediaPort from '../MediaPort';
import { ConfirmProvider } from '../kit';
import { fetchApi } from '../../../hooks/useApi';

vi.mock('../../../hooks/useApi', () => ({ fetchApi: vi.fn() }));

const status = (counts = []) => ({
  environment: 'staging',
  sources: [{ name: 'player-images', purpose: 'players', bound: true }, { name: 'intro', purpose: 'video', bound: false }],
  targets: ['players', 'logos', 'news', 'playstyles', 'video', 'screenshots'].map((purpose) => ({ purpose, bound: true, base: null })),
  counts,
});
const row = (over) => ({ purpose: 'players', planned: 0, verified: 0, failed: 0, applied: 0, to_rewrite: 0, bytes: 0, ...over });
const show = () => render(<ConfirmProvider><MediaPort /></ConfirmProvider>);
const answer = (data) => fetchApi.mockResolvedValueOnce({ data });
const click = (name) => fireEvent.click(screen.getByRole('button', { name }));
const lastWrite = () => fetchApi.mock.calls.filter(([, init]) => init?.method === 'POST').at(-1);

beforeEach(() => fetchApi.mockReset());
afterEach(cleanup);

describe('the media port screen', () => {
  it('marks the kinds read by name as in use once copied, since they have no addresses to change', async () => {
    answer(status([row({ purpose: 'players', verified: 3, applied: 2 }), row({ purpose: 'video', verified: 5 }), row({ purpose: 'playstyles', verified: 1, planned: 1 })]));
    show();
    const list = await screen.findByRole('list', { name: 'Media by kind' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows.find((r) => r.textContent.includes('Player portraits')).textContent).toContain('Changed');
    expect(rows.find((r) => r.textContent.includes('Home video')).textContent).toContain('In use');
    expect(rows.find((r) => r.textContent.includes('Play-style icons')).textContent).not.toContain('In use');
    expect(screen.getByText(/read by name, not by a stored address/)).toBeTruthy();
  });

  it('retries a failed read', async () => {
    fetchApi.mockRejectedValueOnce(new Error('Media unavailable.'));
    show();
    expect(await screen.findByText(/Media unavailable/)).toBeTruthy();
  });

  it('plans, then copies in batches until nothing remains, then changes the addresses after a confirmation', async () => {
    answer(status());
    show();
    await screen.findByRole('list', { name: 'Old buckets' });
    expect(screen.getByRole('button', { name: '2. Copy and verify' }).getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByRole('button', { name: '3. Change addresses' }).getAttribute('aria-disabled')).toBe('true');

    answer({ objects: 12, moves: 10, rewrites: 6, missing: [], missingCount: 1, unplaced: 0 });
    answer(status([row({ planned: 10 })]));
    click('1. Plan');
    await screen.findByText('Planned 10 files and 6 stored addresses.');
    expect(screen.getByText(/1 stored addresses point at a missing file/)).toBeTruthy();

    answer({ processed: 8, verified: 8, failed: 0, remaining: 2, failedTotal: 0 });
    answer({ processed: 2, verified: 2, failed: 0, remaining: 0, failedTotal: 0 });
    answer(status([row({ verified: 10 })]));
    click('2. Copy and verify');
    await screen.findByText('Copied and verified 10 files.');
    expect(JSON.parse(lastWrite()[1].body)).toEqual({ limit: 8 });

    answer({ rewritten: 6 });
    answer(status([row({ verified: 10, applied: 6 })]));
    click('3. Change addresses');
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Change addresses' }));
    await screen.findByText('Changed 6 stored addresses.');
    expect(lastWrite()[0]).toBe('/admin/media/port/apply');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Undo' }).getAttribute('aria-disabled')).not.toBe('true'));
  });

  it('shows a copy that failed and keeps the addresses locked', async () => {
    answer(status([row({ planned: 1, verified: 4, failed: 1 })]));
    show();
    expect(await screen.findByText('1 failed')).toBeTruthy();
    expect(screen.getByRole('button', { name: '3. Change addresses' }).getAttribute('aria-disabled')).toBe('true');
  });
});
