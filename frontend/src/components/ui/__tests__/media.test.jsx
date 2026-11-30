// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NewsSlider } from '../NewsSlider';
import { Showcase } from '../Showcase';
import { canLock, coverScale, settled, springStep } from '../showcaseMotion';
import { nextHeader } from '../headerScroll';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const stories = [1, 2, 3].map((id) => ({ id, title: `Story ${id}`, category: 'Match', image_url: `/n${id}.png` }));

describe('NewsSlider', () => {
  it('steps with the keyboard and the list, hiding the other slides', () => {
    render(<MemoryRouter><NewsSlider stories={stories} /></MemoryRouter>);
    const frame = screen.getByRole('region');
    expect(screen.getAllByRole('link')).toHaveLength(1);
    fireEvent.keyDown(frame, { key: 'ArrowRight' });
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
});

describe('showcase motion', () => {
  it('covers the box exactly at every angle', () => {
    expect(coverScale(400, 800, 400, 800, 0)).toBe(1);
    expect(coverScale(400, 800, 800, 400, Math.PI / 2)).toBeCloseTo(1);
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
  const footage = { src: '/clip.jpg', alt: 'Kick-off' };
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
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('turns sideways-stored footage upright in the docked panel', () => {
    motion(true);
    render(<Showcase footage={{ ...footage, sideways: true }} />);
    // A quarter turn; the browser rounds the angle it keeps.
    expect(screen.getByRole('img', { name: 'Kick-off' }).style.transform).toMatch(/rotate\(-1\.5708\d*rad\)/);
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
    const image = screen.getByRole('img', { name: 'Kick-off' });
    const button = screen.getByRole('button', { name: 'Menu' });
    fireEvent.focus(button);
    expect(docked()).toBe('true');
    expect(screen.getByRole('img', { name: 'Kick-off' })).toBe(image);
    expect(screen.getByRole('button', { name: 'Menu' })).toBe(button);
    expect(button.parentElement.className).toContain('sticky');
    expect(screen.getByText('Live now').parentElement.className).not.toContain('sticky');
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'instant' });
  });
});
