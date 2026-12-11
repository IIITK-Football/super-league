// @vitest-environment jsdom
// Group: frontend-components. The opening's loading screen: the division's logo and a line filled by the real progress
// of the video's first chunk. Nothing before its 300 ms, the line never goes back and completes when the first frame
// is ready, the logo fades in once loaded (or stays, when the boot screen was already showing it), and only the first
// main fragment reports bytes.
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LoadingCrest } from '../LoadingCrest';
import { STAGE, chunkProgress, firstChunkLoader } from '../hlsProgress';

afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

const screenOf = (view) => view.container.querySelector('[data-loading-crest]');
const fill = (view) => view.container.querySelector('[data-fill]').style.transform;
const picture = (view) => screenOf(view).firstElementChild;

describe('LoadingCrest', () => {
  it('shows nothing before its 300 ms, then appears', () => {
    vi.useFakeTimers();
    vi.spyOn(performance, 'now').mockReturnValue(1000);
    const view = render(<LoadingCrest since={1300} progress={0.15} />);
    expect(picture(view).className).toContain('opacity-0');
    act(() => { vi.advanceTimersByTime(300); });
    expect(picture(view).className).toContain('opacity-100');
  });

  it('fills with progress, never back, and completes when the first frame is ready', () => {
    const view = render(<LoadingCrest since={0} progress={0.4} />);
    expect(fill(view)).toBe('scaleX(0.4)');
    view.rerender(<LoadingCrest since={0} progress={0.2} />);
    expect(fill(view)).toBe('scaleX(0.4)');
    view.rerender(<LoadingCrest since={0} progress={0.7} />);
    expect(fill(view)).toBe('scaleX(0.7)');
    view.rerender(<LoadingCrest since={0} progress={0.7} done />);
    expect(fill(view)).toBe('scaleX(1)');
  });

  it('keeps the logo place and fades the logo in once it has loaded; without one, only the line', () => {
    const view = render(<LoadingCrest since={0} logo="/logo/harbor.png" />);
    const frame = view.container.querySelector('img').parentElement;
    expect(frame.className).toContain('opacity-0');
    expect(frame.className).toContain('size-[168px]');
    fireEvent.load(view.container.querySelector('img'));
    expect(frame.className).toContain('opacity-100');
    view.unmount();
    const bare = render(<LoadingCrest since={0} logo={null} />);
    expect(bare.container.querySelector('img')).toBeNull();
    expect(bare.container.querySelector('[data-fill]')).not.toBeNull();
  });

  it('keeps the logo the boot screen was already showing, with no new fade', () => {
    const view = render(<LoadingCrest since={0} logo="/logo/harbor.png" shownLogo="/logo/harbor.png" />);
    const frame = view.container.querySelector('img').parentElement;
    expect(frame.className).toContain('opacity-100');
    expect(frame.className).not.toContain('transition-opacity');
  });
});

describe('first chunk progress', () => {
  class Base {
    constructor() { this.stats = { loaded: 0, total: 0 }; }
    loadprogress(event) { this.stats.loaded = event.loaded; if (event.lengthComputable) this.stats.total = event.total; }
  }
  const progress = (loader, frag, loaded, total = 1000) => {
    loader.context = { frag };
    loader.loadprogress({ loaded, total, lengthComputable: true });
  };

  it('reports the share of the first main fragment only', () => {
    const shares = [];
    const Loader = firstChunkLoader(Base, (share) => shares.push(share));
    const first = new Loader();
    progress(first, { type: 'main', sn: 4 }, 250);
    progress(new Loader(), { type: 'audio', sn: 4 }, 900);
    progress(new Loader(), { type: 'main', sn: 5 }, 900);
    progress(first, { type: 'main', sn: 4 }, 1000);
    progress(first, { type: 'main', sn: 4 }, 1000);
    expect(shares).toEqual([0.25, 1]);
    expect(first.stats.loaded).toBe(1000); // hls.js's own bookkeeping still runs
  });

  it('places the chunk after the code and playlists on the line', () => {
    expect(chunkProgress(0)).toBe(STAGE.playlists);
    expect(chunkProgress(1)).toBe(1);
    expect(chunkProgress(0.5)).toBeCloseTo(STAGE.playlists + (1 - STAGE.playlists) / 2);
  });
});
