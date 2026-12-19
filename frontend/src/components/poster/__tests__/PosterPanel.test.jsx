// @vitest-environment jsdom
// Group: frontend-components. Manual player picks are previewed and saved for the selected fixture.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PosterPanel } from '../PosterPanel';
import { pick } from '../../ui/__tests__/pick';

const flow = vi.hoisted(() => ({
  readPosterMatches: vi.fn(),
  readPosterPlayers: vi.fn(),
  drawMatchPoster: vi.fn(),
  uploadMatchPoster: vi.fn(),
}));

vi.mock('../../../lib/poster/posterFlow', () => flow);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it('uses one player from each team and saves only the confirmed preview', async () => {
  const match = { id: 'match', home_team_id: 'home', away_team_id: 'away', home: { name: 'Summit' }, away: { name: 'Harbor' } };
  const draft = { previewUrl: 'blob:poster', slots: { layout: 'players' } };
  const revokeObjectURL = vi.fn();
  vi.stubGlobal('URL', class extends URL { static revokeObjectURL = revokeObjectURL; });
  flow.readPosterMatches.mockResolvedValue([match]);
  flow.readPosterPlayers.mockResolvedValue({
    home: [{ id: 'ada', name: 'Ada', image: '/ada.png' }],
    away: [{ id: 'bea', name: 'Bea', image: '/bea.png' }],
  });
  flow.drawMatchPoster.mockResolvedValue(draft);

  render(<PosterPanel matchId={match.id} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Choose players' }));
  await screen.findByRole('button', { name: 'Player for Summit' });
  const preview = screen.getByRole('button', { name: 'Preview chosen players' });
  expect(preview.getAttribute('aria-disabled')).toBe('true');
  pick('Player for Summit', 'Ada');
  expect(preview.getAttribute('aria-disabled')).toBe('true');
  pick('Player for Harbor', 'Bea');
  fireEvent.click(preview);

  expect(flow.drawMatchPoster).toHaveBeenCalledWith(match, {
    mode: 'keep', freshRosters: true, selection: { mode: 'manual', home: 'ada', away: 'bea' },
  });
  expect(flow.uploadMatchPoster).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole('button', { name: 'Use this poster' }));
  await waitFor(() => expect(flow.uploadMatchPoster).toHaveBeenCalledWith(match.id, draft));
});
