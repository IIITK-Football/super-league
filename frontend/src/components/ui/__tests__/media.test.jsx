// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NewsSlider } from '../NewsSlider';
import { Showcase } from '../Showcase';
import { canLock, coverScale, settled, springStep } from '../showcaseMotion';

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

describe('Showcase', () => {
  const footage = { src: '/clip.jpg', alt: 'Kick-off' };
  const motion = (reduce) => vi.stubGlobal('matchMedia', () => ({ matches: reduce }));

  it('starts docked with reduced motion or without footage', () => {
    motion(true);
    const view = render(<Showcase footage={footage} stack={<p>bar</p>}>content</Showcase>);
    expect(screen.getByTestId('showcase').dataset.docked).toBe('true');
    view.unmount();
    motion(false);
    render(<Showcase footage={null} stack={<p>bar</p>} />);
    expect(screen.getByTestId('showcase').dataset.docked).toBe('true');
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('turns sideways-stored footage upright in the docked panel', () => {
    motion(true);
    render(<Showcase footage={{ ...footage, sideways: true }} stack={null} />);
    expect(screen.getByRole('img', { name: 'Kick-off' }).className).toContain('-rotate-90');
  });

  it('opens at rest and docks when the hidden header takes the focus', () => {
    motion(false);
    render(<Showcase footage={footage} stack={<button type="button">Menu</button>} />);
    expect(screen.getByTestId('showcase').dataset.docked).toBe('false');
    fireEvent.focus(screen.getByRole('button', { name: 'Menu' }));
    expect(screen.getByTestId('showcase').dataset.docked).toBe('true');
  });
});
