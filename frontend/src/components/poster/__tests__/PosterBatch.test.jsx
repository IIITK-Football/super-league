// @vitest-environment jsdom
// Group: frontend-components. Posters for several fixtures: drawn one after another with progress, a failure keeps
// the fixture and offers Try again for the failed ones only; Poster needed shows only for a fixture that needs one.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const flow = vi.hoisted(() => ({ makePosters: vi.fn() }));
vi.mock('../../../lib/poster/posterFlow', () => flow);

import { PosterBatch } from '../PosterBatch';
import { PosterNeeded } from '../PosterPanel';

beforeEach(() => flow.makePosters.mockReset());
afterEach(cleanup);

describe('PosterBatch', () => {
  it('redraws every stale poster when asked, then says they are ready', async () => {
    flow.makePosters.mockResolvedValue([]);
    const done = vi.fn();
    render(<PosterBatch ids={['a', 'b']} onDone={done} />);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Redraw all stale (2)' })); });
    expect(flow.makePosters).toHaveBeenCalledWith(['a', 'b'], expect.objectContaining({ mode: 'keep' }));
    expect(screen.getByRole('status').textContent).toBe('All 2 posters are ready.');
    expect(done).toHaveBeenCalled();
  });

  it('starts at once after bulk creation and offers Try again for the failed ones only', async () => {
    flow.makePosters.mockResolvedValueOnce([{ id: 'b', message: 'The poster was not uploaded.' }]).mockResolvedValueOnce([]);
    await act(async () => { render(<PosterBatch ids={['a', 'b']} auto />); });
    expect(screen.getByRole('alert').textContent).toMatch(/One poster could not be made: The poster was not uploaded\. The fixtures are saved/);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Try again' })); });
    expect(flow.makePosters).toHaveBeenLastCalledWith(['b'], expect.anything());
    expect(screen.getByRole('status').textContent).toBe('The poster is ready.');
  });

  it('shows nothing when no fixture needs a poster', () => {
    const { container } = render(<PosterBatch ids={[]} />);
    expect(container.textContent).toBe('');
  });
});

describe('PosterNeeded', () => {
  it('marks only a fixture that needs a poster', () => {
    const { rerender, container } = render(<PosterNeeded match={{ poster_needed: true }} />);
    expect(container.textContent).toBe('Poster needed');
    rerender(<PosterNeeded match={{ poster_needed: false }} />);
    expect(container.textContent).toBe('');
  });
});
