// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import PortraitReview from '../teams/PortraitReview';
import { frameReviewPortrait, loadPortraitQueue, reviewPortraitSource, writePortraitReview } from '../teams/portraitReviewApi';
import { removePortraitBackground } from '../../../lib/portraitImage';

vi.mock('../teams/portraitReviewApi', () => ({
  frameReviewPortrait: vi.fn(),
  loadPortraitQueue: vi.fn(),
  reviewPortraitSource: vi.fn(),
  writePortraitReview: vi.fn(),
}));
vi.mock('../../../lib/portraitImage', () => ({ removePortraitBackground: vi.fn() }));

const teams = [{ id: 'a', name: 'Ash' }, { id: 'b', name: 'Birch' }, { id: 'c', name: 'Cedar' }];
const card = (name, teamId, decision = 'original') => ({
  id: name, name, teamId, decision, sourceVersion: decision ? 'v1' : null, imageUrl: `https://example.test/${name}.png`,
});
const jersey = new File(['opaque'], 'portrait.png', { type: 'image/png' });
const cutout = new File(['cutout'], 'portrait-cutout.png', { type: 'image/png' });
const button = (name) => screen.getByRole('button', { name });

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL: vi.fn(() => 'blob:portrait'), revokeObjectURL: vi.fn() }));
  reviewPortraitSource.mockResolvedValue({ blob: jersey, version: 'v1', transparent: false });
  frameReviewPortrait.mockResolvedValue(jersey);
  removePortraitBackground.mockResolvedValue(cutout);
  writePortraitReview.mockResolvedValue({ imageUrl: 'https://example.test/saved.png' });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('shows skipped illustrations separately from unavailable photos even with an older Worker', async () => {
  loadPortraitQueue.mockResolvedValue({ teams, players: [
    { ...card('Art', 'a', 'unavailable'), imageUrl: 'data:image/svg+xml;base64,PHN2Zy8+' },
    card('Missing', 'a', 'unavailable'),
  ] });
  render(<PortraitReview seasonId="2026" />);
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Ash' }));
  expect(screen.queryByRole('button', { name: 'Start review' })).toBeNull();
});

async function startReview(players, mode = 'pending') {
  loadPortraitQueue.mockResolvedValueOnce({ teams, players });
  render(<PortraitReview seasonId="2026" />);
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Ash' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Birch' }));
  if (mode === 'reviewed') fireEvent.click(screen.getByRole('button', { name: /^Reviewed/ }));
  fireEvent.click(button(mode === 'pending' ? 'Start review' : 'Review again'));
}

it('opens transparent photos without committing a decision or advancing', async () => {
  reviewPortraitSource.mockResolvedValue({ blob: jersey, version: 'v1', transparent: true });
  await startReview([card('Ada', 'a', null), card('Billy', 'a', null)]);
  await screen.findByText('Transparency detected in this photo.');
  expect(screen.getByText(/Photo 1 of 2/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Remove background' })).toBeNull();
  expect(writePortraitReview).not.toHaveBeenCalled();
  fireEvent.click(button('Already cut out & next'));
  await screen.findByRole('heading', { name: 'Billy' });
});

it('previews locally and publishes one portrait before advancing', async () => {
  await startReview([card('Ada', 'a'), card('Billy', 'a')]);
  fireEvent.click(await screen.findByRole('button', { name: 'Remove background' }));
  const save = await screen.findByRole('button', { name: 'Save & next' });
  expect(writePortraitReview).not.toHaveBeenCalled();
  fireEvent.click(save);
  await screen.findByRole('heading', { name: 'Billy' });
  expect(writePortraitReview).toHaveBeenCalledExactlyOnceWith(card('Ada', 'a'), 'v1', 'save', expect.any(AbortSignal), cutout);
});

it('allows recovering an already saved portrait after showing its original', async () => {
  reviewPortraitSource.mockResolvedValue({ blob: jersey, version: 'v1', transparent: false, recoverable: true });
  await startReview([card('Ada', 'a', 'edited')], 'reviewed');
  const restore = await screen.findByRole('button', { name: 'Restore original & next' });
  expect(writePortraitReview).not.toHaveBeenCalled();
  fireEvent.click(restore);
  await screen.findByText('You’ve reached the end of this review.');
  expect(writePortraitReview).toHaveBeenCalledExactlyOnceWith(card('Ada', 'a', 'edited'), 'v1', 'restore', expect.any(AbortSignal), undefined);
});

it('refreshes the queue after a stale save', async () => {
  writePortraitReview.mockRejectedValueOnce(Object.assign(new Error('Stale'), { status: 409 }));
  await startReview([card('Ada', 'a')]);
  loadPortraitQueue.mockResolvedValueOnce({ teams, players: [card('Ada', 'a', 'edited')] });
  fireEvent.click(await screen.findByRole('button', { name: 'Remove background' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Save & next' }));
  await waitFor(() => expect(screen.getByText('This portrait changed. Review the latest photo in the queue.')).toBeTruthy());
  expect(screen.queryByRole('button', { name: 'Save & next' })).toBeNull();
});
