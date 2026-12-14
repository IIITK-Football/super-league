// @vitest-environment jsdom
import { StrictMode } from 'react';
import { act, cleanup, createEvent, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NewsSlider } from '../NewsSlider';
import { Showcase } from '../Showcase';
import { CUE } from '../ScrollCue';
import { canLock, coverScale, settled, springStep } from '../showcaseMotion';
import { nextHeader } from '../headerScroll';
import { rememberVisit, visitStart } from '../showcaseStart';

const player = vi.hoisted(() => ({ loaded: [], configs: [] }));
vi.mock('hls.js', () => ({
  default: class {
    static isSupported = () => true;
    static Events = { ERROR: 'error' };
    constructor(config) { player.configs.push(config); }
    on() {}
    loadSource(src) { player.loaded.push(src); }
    attachMedia() {}
    destroy() {}
  },
}));

beforeEach(() => {
  player.loaded = [];
  player.configs = [];
  window.localStorage.clear();
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const stories = [1, 2, 3].map((id) => ({ id, title: `Story ${id}`, category: 'Match', image_url: `/n${id}.png` }));

describe('NewsSlider', () => {
  function dragFrame({ reduce = true, items = stories } = {}) {
    vi.stubGlobal('matchMedia', () => ({ matches: reduce }));
    function Address() { return <output>{useLocation().pathname}</output>; }
    render(<MemoryRouter><NewsSlider stories={items} /><Address /></MemoryRouter>);
    const frame = screen.getByRole('link').parentElement.parentElement;
    Object.defineProperty(frame, 'clientWidth', { value: 320 });
    frame.setPointerCapture = vi.fn();
    const point = (type, x, time, y = 50, target = frame) => {
      const event = createEvent[type](target, { pointerId: 1, isPrimary: true, pointerType: 'touch', clientX: x, clientY: y, button: 0 });
      Object.defineProperty(event, 'timeStamp', { value: time });
      fireEvent(target, event);
    };
    return { frame, point, strip: frame.firstElementChild };
  }

  it('steps with the keyboard and the list, hiding the other slides', () => {
    render(<MemoryRouter><NewsSlider stories={stories} /></MemoryRouter>);
    const frame = screen.getByRole('region');
    expect(screen.getAllByRole('link')).toHaveLength(1);
    const first = screen.getByRole('link');
    fireEvent.keyDown(frame, { key: 'ArrowRight' });
    expect(first.classList.contains('pointer-events-none')).toBe(true);
    expect(screen.getByRole('link').getAttribute('href')).toBe('/article/2');
    expect(screen.getByRole('button', { name: 'Show story 2' }).getAttribute('aria-current')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: /Story 3/ }));
    expect(screen.getByRole('link').getAttribute('href')).toBe('/article/3');
    expect(screen.getByRole('button', { name: 'Next story' }).disabled).toBe(true);
    expect(frame.querySelector('.overflow-auto, .overflow-x-auto')).toBeNull();
  });

  it('says when there is no news', () => {
    render(<NewsSlider stories={[]} />);
    expect(screen.getByText('No news yet.')).toBeTruthy();
  });

  it('keeps the first five stories in order and moves focus with a focused slide', () => {
    const items = [3, 2, 1, 5, 4, 6].map((id) => ({ id, title: `Story ${id}` }));
    dragFrame({ items });
    const first = screen.getByRole('link');
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    const next = screen.getByRole('link');
    expect(next.getAttribute('href')).toBe('/article/2');
    expect(document.activeElement).toBe(next);
    expect(screen.queryByRole('button', { name: 'Show story 6' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show story 5' }));
    expect(screen.getByRole('link').getAttribute('href')).toBe('/article/4');
    expect(screen.getByRole('button', { name: 'Next story' }).disabled).toBe(true);
  });

  it('tracks a horizontal drag before release and resists pulling past the first story', async () => {
    const { frame, point, strip } = dragFrame();
    point('pointerDown', 100, 0);
    point('pointerMove', 164, 150);
    expect(frame.setPointerCapture).toHaveBeenCalledWith(1);
    await waitFor(() => expect(strip.style.transform).toBe('translateX(6%)'));
    point('pointerCancel', 164, 160);
    await waitFor(() => expect(strip.style.transform).toBe('none'));
    expect(screen.getByRole('link').getAttribute('href')).toBe('/article/1');
  });

  it('releases the gesture for a vertical pan and returns a slow short drag to its story', () => {
    const { frame, point } = dragFrame();
    point('pointerDown', 180, 0);
    point('pointerMove', 174, 20, 85);
    point('pointerUp', 70, 50, 110);
    expect(frame.setPointerCapture).not.toHaveBeenCalled();
    point('pointerDown', 180, 70);
    point('pointerMove', 153, 200);
    point('pointerUp', 153, 300);
    expect(frame.setPointerCapture).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('link').getAttribute('href')).toBe('/article/1');
  });

  it('advances for a flick or a longer drag and keeps the next ordinary tap working', () => {
    const { point } = dragFrame();
    const first = screen.getByRole('link');
    point('pointerDown', 180, 10, 50, first);
    point('pointerMove', 165, 25);
    point('pointerUp', 165, 35);
    const second = screen.getByRole('link');
    expect(second.getAttribute('href')).toBe('/article/2');
    fireEvent.click(first, { detail: 1 });
    expect(screen.getByRole('status').textContent).toBe('/');
    point('pointerDown', 180, 100, 50, second);
    point('pointerMove', 80, 300);
    point('pointerUp', 80, 420);
    const third = screen.getByRole('link');
    expect(third.getAttribute('href')).toBe('/article/3');
    point('pointerDown', 150, 500, 50, third);
    point('pointerUp', 150, 520, 50, third);
    fireEvent.click(third, { detail: 1 });
    expect(screen.getByRole('status').textContent).toBe('/article/3');
  });

  it('can grab the strip during its settle and reverse the selection', async () => {
    const { point, strip } = dragFrame({ reduce: false });
    point('pointerDown', 180, 0);
    point('pointerMove', 84, 170);
    point('pointerUp', 84, 200);
    expect(screen.getByRole('link').getAttribute('href')).toBe('/article/2');
    await waitFor(() => expect(strip.style.transform).toMatch(/^translateX\(-[1-9]/));
    const settled = strip.style.transform;
    expect(settled).not.toBe('translateX(-100%)');
    point('pointerDown', 120, 230);
    point('pointerMove', 220, 410);
    point('pointerUp', 220, 440);
    expect(screen.getByRole('link').getAttribute('href')).toBe('/article/1');
    await waitFor(() => expect(strip.style.transform).toBe('none'));
  });
});

describe('showcase motion', () => {
  it('covers the box exactly at every angle', () => {
    expect(coverScale(400, 800, 400, 800, 0)).toBe(1);
    expect(coverScale(1280, 400, 1280, 720, 0)).toBe(1);
    // Horizontal footage turned a quarter covers an upright phone screen by its own height against the screen's width.
    expect(coverScale(390, 844, 1280, 720, Math.PI / 2)).toBeCloseTo(Math.max(844 / 1280, 390 / 720));
    expect(coverScale(400, 800, 400, 800, Math.PI / 4)).toBeGreaterThan(1);
  });

  it('settles on the target without overshooting', () => {
    let turn = { x: 0, v: 0 };
    let highest = 0;
    for (let i = 0; i < 180; i += 1) { turn = springStep(turn, 1, 1 / 60); highest = Math.max(highest, turn.x); }
    expect(settled(turn, 1)).toBe(true);
    expect(highest).toBeLessThanOrEqual(1.001);
  });

  it('docks only at rest, past the runway', () => {
    const rest = { scrollY: 500, travel: 500, touching: false, turning: false };
    expect(canLock(rest)).toBe(true);
    for (const change of [{ scrollY: 400 }, { touching: true }, { turning: true }]) expect(canLock({ ...rest, ...change })).toBe(false);
  });
});

describe('header on scroll', () => {
  const start = { hidden: false, at: 0 };

  it('always shows until the band has scrolled away', () => {
    expect(nextHeader(start, { y: 90, past: false })).toEqual({ hidden: false, at: 90 });
  });

  it('hides going down, returns going up, and ignores small movements', () => {
    const down = nextHeader({ hidden: false, at: 200 }, { y: 260, past: true });
    expect(down.hidden).toBe(true);
    expect(nextHeader(down, { y: 255, past: true })).toBe(down);
    expect(nextHeader(down, { y: 230, past: true }).hidden).toBe(false);
  });

  it('hides the pinned header once the page is scrolled past the band', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    render(<Showcase footage={null} header={<p>bar</p>} band={<p>Live now</p>} />);
    const header = screen.getByText('bar').parentElement;
    screen.getByText('Live now').parentElement.getBoundingClientRect = () => ({ bottom: -10 });
    window.scrollY = 400;
    fireEvent.scroll(window);
    expect(header.dataset.hidden).toBe('true');
    window.scrollY = 300;
    fireEvent.scroll(window);
    expect(header.dataset.hidden).toBe('false');
    window.scrollY = 0;
  });
});

describe('Showcase', () => {
  const footage = { src: '/clip.m3u8', alt: 'Kick-off', timestamps: [0, 12, 30] };
  const motion = (reduce) => vi.stubGlobal('matchMedia', () => ({ matches: reduce }));
  const docked = () => screen.getByTestId('showcase').dataset.docked;

  it('starts docked with reduced motion or without footage', () => {
    motion(true);
    const view = render(<Showcase footage={footage} header={<p>bar</p>}>content</Showcase>);
    expect(docked()).toBe('true');
    view.unmount();
    motion(false);
    render(<Showcase footage={null} header={<p>bar</p>} />);
    expect(docked()).toBe('true');
    expect(screen.queryByLabelText('Kick-off')).toBeNull();
  });

  it('opens on a phone with the horizontal footage turned a quarter to fill the screen, and docks upright', () => {
    const width = window.innerWidth;
    window.innerWidth = 390;
    try {
      motion(false);
      const view = render(<Showcase footage={footage} />);
      // A quarter turn; the browser rounds the angle it keeps.
      expect(screen.getByLabelText('Kick-off').style.transform).toMatch(/rotate\(1\.5708\d*rad\)/);
      view.unmount();
      motion(true);
      render(<Showcase footage={footage} />);
      expect(screen.getByLabelText('Kick-off').style.transform).toMatch(/rotate\(0rad\)/);
    } finally {
      window.innerWidth = width;
    }
  });

  it('holds the opening on the division\'s logo and a loading line, taking over the boot screen', () => {
    document.body.insertAdjacentHTML('afterbegin', '<div id="boot"><div><img hidden><i><i data-boot-fill></i></i></div></div>');
    motion(false);
    const view = render(<Showcase footage={footage} logo="/logo/harbor.png" />);
    expect(document.getElementById('boot')).toBeNull();
    const loading = view.container.querySelector('[data-loading-crest]');
    expect(loading.querySelector('img').getAttribute('src')).toBe('/logo/harbor.png');
    expect(JSON.parse(window.localStorage.getItem('sl.loading-logo'))['/']).toBe('/logo/harbor.png');
  });

  it('shows no loading screen when it starts docked, and lets the boot screen go', () => {
    document.body.insertAdjacentHTML('afterbegin', '<div id="boot"><div><img hidden><i><i data-boot-fill></i></i></div></div>');
    vi.spyOn(performance, 'now').mockReturnValue(100);
    motion(true);
    const view = render(<Showcase footage={footage} logo="/logo/harbor.png" />);
    expect(view.container.querySelector('[data-loading-crest]')).toBeNull();
    expect(document.getElementById('boot')).toBeNull();
  });

  it('opens on the footage alone, with the header and live bar wholly out of view and no rounding to pixels', () => {
    motion(false);
    render(<Showcase footage={footage} header={<p>bar</p>} band={<p>Live now</p>} />);
    expect(screen.getByText('bar').parentElement.parentElement.style.transform).toMatch(/^translateY\(-100%\)$/);
  });

  it('docks with the same elements, leaving only the header pinned', () => {
    motion(false);
    window.scrollTo = vi.fn();
    render(<Showcase footage={footage} header={<button type="button">Menu</button>} band={<p>Live now</p>}>content</Showcase>);
    expect(docked()).toBe('false');
    const image = screen.getByLabelText('Kick-off');
    const button = screen.getByRole('button', { name: 'Menu' });
    fireEvent.focus(button);
    expect(docked()).toBe('true');
    expect(screen.getByLabelText('Kick-off')).toBe(image);
    expect(screen.getByRole('button', { name: 'Menu' })).toBe(button);
    expect(button.parentElement.className).toContain('sticky');
    expect(screen.getByText('Live now').parentElement.className).not.toContain('sticky');
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'instant' });
  });

  it('plays the HLS video from this visit\'s start time, with nothing on it during the opening', async () => {
    motion(false);
    render(<Showcase footage={footage} />);
    await vi.waitFor(() => expect(player.loaded).toEqual(['/clip.m3u8'])); // the player is its own download
    expect(player.configs[0].startPosition).toBe(0);
    expect(screen.getByLabelText('Kick-off').muted).toBe(true);
    expect(screen.getByLabelText('Kick-off').autoplay).toBe(true);
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /video/ })).toBeNull();
  });

  it('tries again after an interrupted play, and after a refusal starts at the reader\'s first tap, click or key', async () => {
    motion(false);
    HTMLMediaElement.prototype.play.mockRejectedValueOnce(Object.assign(new Error('interrupted'), { name: 'AbortError' }));
    render(<Showcase footage={footage} />);
    await Promise.resolve();
    expect(screen.queryByRole('button', { name: 'Play video' })).toBeNull();
    const video = screen.getByLabelText('Kick-off');
    expect(video.hasAttribute('muted')).toBe(true);
    const asked = () => HTMLMediaElement.prototype.play.mock.calls.length;
    const before = asked();
    fireEvent.touchEnd(window);
    expect(asked()).toBe(before); // nothing listens until a refusal
    HTMLMediaElement.prototype.play.mockRejectedValueOnce(Object.assign(new Error('refused'), { name: 'NotAllowedError' }));
    await act(async () => { fireEvent.canPlay(video); });
    expect(screen.queryByRole('button', { name: 'Play video' })).toBeNull(); // the opening stays clear
    for (const gesture of [() => fireEvent.touchEnd(window), () => fireEvent.click(document.body), () => fireEvent.keyDown(window)]) {
      const count = asked();
      gesture();
      expect(asked()).toBeGreaterThan(count);
    }
    fireEvent.playing(video);
    const playingAt = asked();
    fireEvent.touchEnd(window);
    expect(asked()).toBe(playingAt);
  });

  it('waits for the reader with reduced motion', () => {
    motion(true);
    render(<Showcase footage={footage} />);
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Play video' }));
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
  });
});

describe('showcase start times', () => {
  it('takes the configured times in turn, and starts at the beginning without any', () => {
    const turns = [1, 2, 3, 4].map(() => { const visit = visitStart([0, 12, 30]); rememberVisit(visit.next); return visit.start; });
    expect(turns).toEqual([0, 12, 30, 0]);
    expect(visitStart([]).start).toBe(0);
    const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
    expect(visitStart([20], blocked).start).toBe(20);
    expect(() => rememberVisit(1, blocked)).not.toThrow();
  });

  it('uses one turn per visit although React renders the page twice in development', async () => {
    const footage = { src: '/video/master.m3u8', alt: 'Footage', timestamps: [0, 12, 30] };
    const counts = [];
    for (let visit = 0; visit < 3; visit += 1) {
      const before = player.configs.length;
      render(<StrictMode><Showcase footage={footage} header={<div />}>content</Showcase></StrictMode>);
      await vi.waitFor(() => expect(player.configs.length).toBeGreaterThan(before));
      cleanup();
      counts.push(window.localStorage.getItem('sl-showcase-start'));
    }
    expect(counts).toEqual(['1', '2', '3']);
    expect([...new Set(player.configs.map((c) => c.startPosition))]).toEqual([0, 12, 30]);
  });
});

describe('scroll cue', () => {
  const footage = { src: '/clip.m3u8', alt: 'Kick-off', timestamps: [0] };
  const open = () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    window.scrollY = 0;
    window.scrollTo = vi.fn();
    render(<Showcase footage={footage} header={<p>bar</p>}>content</Showcase>);
    act(() => { fireEvent.loadedData(screen.getByLabelText('Kick-off')); });
  };
  const cue = () => screen.queryByRole('button', { name: 'Scroll down to the league' });
  const wait = (ms) => act(() => { vi.advanceTimersByTime(ms); });
  const page = () => screen.getByText('content');

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('lets the footage be watched first, then peeks the page, sinks it and comes back later', () => {
    open();
    wait(CUE.after - 1);
    expect(cue()).toBeNull();
    expect(page().style.translate).toBe('');
    wait(1);
    expect(cue()).toBeTruthy();
    expect(page().style.translate).toMatch(/^0(px)? -\d+px$/);
    wait(CUE.shown);
    expect(cue()).toBeNull();
    expect(page().style.translate).toBe('');
    wait(CUE.again);
    expect(cue()).toBeTruthy();
    fireEvent.click(cue());
    expect(window.scrollTo).toHaveBeenCalledWith(expect.objectContaining({ behavior: 'smooth' }));
  });

  it('keeps the eight-second deadline after touch and unsuccessful scrolling', () => {
    open();
    wait(3000);
    fireEvent.touchStart(window);
    fireEvent.touchMove(window);
    fireEvent.touchEnd(window);
    fireEvent.wheel(window);
    wait(4999);
    expect(cue()).toBeNull();
    wait(1);
    expect(cue()).toBeTruthy();
  });

  it('hides the cue when the page actually scrolls', () => {
    open();
    wait(CUE.after);
    window.scrollY = 100;
    fireEvent.scroll(window);
    expect(cue()).toBeNull();
    expect(page().style.translate).toBe('');
  });
});
