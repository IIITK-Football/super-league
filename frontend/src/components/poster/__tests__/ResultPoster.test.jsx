// @vitest-environment jsdom
// Group: frontend-components. The scorer's result poster waits until the phone has sent everything, is drawn once the
// server says it is due, and a failure keeps the result and offers Try again.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const flow = vi.hoisted(() => ({ readPosterMatches: vi.fn(), drawMatchPoster: vi.fn(), uploadMatchPoster: vi.fn() }));
vi.mock('../../../lib/poster/posterFlow', () => flow);

import { ResultPoster } from '../ResultPoster';

beforeEach(() => {
  Object.values(flow).forEach((f) => f.mockReset());
  URL.revokeObjectURL = vi.fn();
  flow.readPosterMatches.mockResolvedValue([{ id: 'm', status: 'completed', poster_needed: true }]);
  flow.drawMatchPoster.mockResolvedValue({ previewUrl: 'blob:x' });
  flow.uploadMatchPoster.mockResolvedValue({});
});
afterEach(cleanup);

describe('ResultPoster', () => {
  it('does nothing while changes are still on the phone, then draws and uploads', async () => {
    const view = render(<ResultPoster matchId="m" ready={false} score="1-0" />);
    expect(flow.readPosterMatches).not.toHaveBeenCalled();
    await act(async () => view.rerender(<ResultPoster matchId="m" ready score="1-0" />));
    expect(flow.uploadMatchPoster).toHaveBeenCalledWith('m', { previewUrl: 'blob:x' });
    expect(screen.getByRole('status').textContent).toBe('The result poster is ready to share.');
  });

  it('draws nothing when the poster is current', async () => {
    flow.readPosterMatches.mockResolvedValue([{ id: 'm', status: 'completed', poster_needed: false }]);
    await act(async () => { render(<ResultPoster matchId="m" ready score="1-0" />); });
    expect(flow.drawMatchPoster).not.toHaveBeenCalled();
  });

  it('keeps the result and offers Try again when the upload fails', async () => {
    flow.uploadMatchPoster.mockRejectedValueOnce(new Error('The poster was not uploaded.'));
    await act(async () => { render(<ResultPoster matchId="m" ready score="1-0" />); });
    expect(screen.getByRole('alert').textContent).toMatch(/The result is saved, but its poster was not made/);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Try again' })); });
    expect(screen.getByRole('status').textContent).toBe('The result poster is ready to share.');
  });
});
