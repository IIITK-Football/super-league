// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
const inspect = (name) => within(screen.getByRole('checkbox', { name: 'Include ' + name }).closest('li'));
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
  expect(await screen.findByText('1 illustrated portrait was skipped.')).toBeTruthy();
  expect(screen.getByText('1 photo is unavailable for review.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Continue review' })).toBeNull();
});

it('selects two teams, leaves a player out, and saves only the approved previews', async () => {
  loadPortraitQueue.mockResolvedValue({ teams, players: [
    card('Ada', 'a'), card('Billy', 'b'), card('Excluded', 'a'), card('Protected', 'b', 'edited'), card('Unselected', 'c'),
  ] });
  render(<PortraitReview seasonId="2026" />);
  fireEvent.click(await screen.findByRole('checkbox', { name: /Ash/ }));
  fireEvent.click(screen.getByRole('checkbox', { name: /Birch/ }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Include Excluded' }));
  fireEvent.click(button('Preview background removal (2)'));
  await screen.findByRole('checkbox', { name: 'Approve Billy' });
  expect(reviewPortraitSource.mock.calls.map(([player]) => player.name)).toEqual(['Ada', 'Billy']);
  expect(removePortraitBackground).toHaveBeenCalledTimes(2);
  expect(writePortraitReview).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Approve Ada' }));
  fireEvent.click(button('Save approved portraits (1)'));
  await waitFor(() => expect(screen.queryByRole('checkbox', { name: 'Include Ada' })).toBeNull());
  expect(writePortraitReview).toHaveBeenCalledExactlyOnceWith(card('Ada', 'a'), 'v1', 'save', expect.any(AbortSignal), cutout);
});

it('requires individual confirmation of an older opaque portrait and records transparent ones without inference', async () => {
  loadPortraitQueue.mockResolvedValue({ teams, players: [card('Legacy', 'a', null), card('Transparent', 'a', null)] });
  reviewPortraitSource.mockImplementation(async (player) => ({ blob: jersey, version: 'v1', transparent: player.id === 'Transparent' }));
  render(<PortraitReview seasonId="2026" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Continue review' }));
  expect(screen.queryByRole('button', { name: /Preview background removal/ })).toBeNull();
  fireEvent.click(inspect('Transparent').getByRole('button', { name: 'Review photo' }));
  await waitFor(() => expect(screen.queryByRole('checkbox', { name: 'Include Transparent' })).toBeNull());
  expect(writePortraitReview).toHaveBeenCalledWith(card('Transparent', 'a', null), 'v1', 'edited', expect.any(AbortSignal));
  expect(removePortraitBackground).not.toHaveBeenCalled();
  fireEvent.click(inspect('Legacy').getByRole('button', { name: 'Review photo' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Original background' }));
  expect((await screen.findByRole('button', { name: 'Preview background removal (1)' })).getAttribute('aria-disabled')).toBeNull();
});

it('leaves a changed photo pending for review without reusing the previous decision', async () => {
  loadPortraitQueue.mockResolvedValue({ teams, players: [card('Ada', 'a')] });
  reviewPortraitSource.mockResolvedValue({ blob: jersey, version: 'v2', transparent: false });
  render(<PortraitReview seasonId="2026" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Continue review' }));
  fireEvent.click(button('Preview background removal (1)'));
  expect((await screen.findByRole('button', { name: 'Original background' })).getAttribute('aria-disabled')).toBeNull();
  expect(removePortraitBackground).not.toHaveBeenCalled();
  expect(writePortraitReview).not.toHaveBeenCalled();
});

it('refreshes the queue after a stale preview and does not offer the old result again', async () => {
  loadPortraitQueue.mockResolvedValueOnce({ teams, players: [card('Ada', 'a')] })
    .mockResolvedValueOnce({ teams, players: [card('Ada', 'a', 'edited')] });
  writePortraitReview.mockRejectedValueOnce(Object.assign(new Error('Stale'), { status: 409 }));
  render(<PortraitReview seasonId="2026" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Continue review' }));
  fireEvent.click(button('Preview background removal (1)'));
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Approve Ada' }));
  fireEvent.click(button('Save approved portraits (1)'));
  expect(await screen.findByText('1 changed or already reviewed.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Save approved portraits/ })).toBeNull();
});
