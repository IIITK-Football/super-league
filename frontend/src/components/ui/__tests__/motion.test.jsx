// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { Odometer, PageFade, Reveal, RevealItem, Tilt, TypeOn } from '../motion';
import { forgetOpening } from '../motion/PageFade';

const lessMotion = (on) => vi.stubGlobal('matchMedia', (q) => ({ matches: on && q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('motion primitives', () => {
  it('Odometer names its exact figure and, with less motion, is just the figure', () => {
    lessMotion(false);
    const view = render(<Odometer value={1289} />);
    expect(view.container.firstChild.getAttribute('aria-label')).toBe('1289');
    expect(view.container.textContent).toBe('1289');
    view.rerender(<Odometer value={1290} />);
    expect(view.container.firstChild.getAttribute('aria-label')).toBe('1290');
    cleanup();
    lessMotion(true);
    expect(render(<Odometer value="04:59" />).container.textContent).toBe('04:59');
  });

  it('Reveal shows its content as it is when the browser cannot watch the viewport', () => {
    lessMotion(false);
    vi.stubGlobal('IntersectionObserver', undefined);
    delete window.IntersectionObserver;
    render(<Reveal stagger={0.05}><RevealItem>First</RevealItem><RevealItem>Second</RevealItem></Reveal>);
    expect(screen.getByText('First').getAttribute('style')).toBeNull();
    expect(screen.getByText('Second')).toBeTruthy();
  });

  it('TypeOn and Tilt keep the text readable and render plainly with less motion', () => {
    lessMotion(false);
    expect(render(<TypeOn text="Asha" />).container.firstChild.getAttribute('aria-label')).toBe('Asha');
    cleanup();
    lessMotion(true);
    const view = render(<Tilt idle><TypeOn text="Asha" /></Tilt>);
    expect(view.container.textContent).toBe('Asha');
    expect(view.container.firstChild.getAttribute('style')).toBeNull();
  });

  it('Tilt leans with the phone, and stops listening when it goes', async () => {
    vi.stubGlobal('matchMedia', (q) => ({ matches: q.includes('coarse'), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
    vi.stubGlobal('DeviceOrientationEvent', class {});
    const added = vi.spyOn(window, 'addEventListener');
    const removed = vi.spyOn(window, 'removeEventListener');
    const view = render(<Tilt><p>Card</p></Tilt>);
    const listener = added.mock.calls.find(([name]) => name === 'deviceorientation')?.[1];
    expect(listener, 'it listens for the phone moving').toBeTypeOf('function');
    const card = view.container.firstChild;
    const turn = () => card.style.transform;
    listener({ gamma: 10, beta: 40 }); // the first reading is level
    const level = turn();
    listener({ gamma: 30, beta: 40 });
    await waitFor(() => expect(turn()).not.toBe(level)); // the springs carry it over a few frames
    view.unmount();
    expect(removed.mock.calls.some(([name]) => name === 'deviceorientation')).toBe(true);
  });

  it('Tilt does not listen for the phone with less motion', () => {
    vi.stubGlobal('matchMedia', (q) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
    vi.stubGlobal('DeviceOrientationEvent', class {});
    const added = vi.spyOn(window, 'addEventListener');
    render(<Tilt><p>Card</p></Tilt>);
    expect(added.mock.calls.some(([name]) => name === 'deviceorientation')).toBe(false);
  });

  it('PageFade does not fade the first page', () => {
    lessMotion(false);
    const animate = vi.fn(() => ({ cancel() {} }));
    Element.prototype.animate = animate;
    render(<MemoryRouter><PageFade><p>Page</p></PageFade></MemoryRouter>);
    expect(screen.getByText('Page')).toBeTruthy();
    expect(animate).not.toHaveBeenCalled();
    forgetOpening();
    delete Element.prototype.animate;
  });
});

describe('nothing pulses or bubbles', () => {
  it('keeps the scorer clock still and multi-choice fills from growing out of a dot', async () => {
    const { readFileSync } = await import('node:fs');
    const read = (path) => readFileSync(`${globalThis.process.cwd()}/src/${path}`, 'utf8');
    expect(read('components/scorer/ScorerMatch.jsx')).not.toMatch(/animate-pulse/);
    expect(read('components/ui/Choices.jsx')).not.toMatch(/scale: 0\.\d/);
  });
});
