// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CountUp } from '../CountUp';

let seen;
beforeEach(() => {
  seen = undefined;
  vi.useFakeTimers();
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback) {
      seen = (ratio) => act(() => callback([{ isIntersecting: ratio > 0, intersectionRatio: ratio }]));
    }
    observe() {}
    disconnect() {}
  });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });
const wait = (ms) => act(() => { vi.advanceTimersByTime(ms); });

describe('CountUp', () => {
  it('counts up to the figure once it is scrolled into view', () => {
    const view = render(<CountUp value={20} />);
    expect(view.container.firstChild.style.inlineSize).toBe('2ch');
    seen(0);
    expect(view.container.textContent).toBe('0');
    seen(0.2);
    wait(400);
    expect(view.container.textContent).toBe('0');
    seen(0.6);
    wait(400);
    const midway = Number(view.container.textContent);
    expect(midway).toBeGreaterThan(0);
    expect(midway).toBeLessThan(20);
    wait(1000);
    expect(view.container.textContent).toBe('20');
  });

  it('keeps small results still and completes a single-digit count in 600 ms', () => {
    const still = render(<CountUp value={2} />);
    expect(seen).toBeUndefined();
    expect(still.container.textContent).toBe('2');
    const count = render(<CountUp value={10} />);
    seen(0);
    seen(1);
    wait(650);
    expect(count.container.textContent).toBe('10');
    expect(count.container.firstChild.style.inlineSize).toBe('2ch');
  });

  it('simply shows the figure when already in view, with less motion, or when it is not a whole number', () => {
    const view = render(<CountUp value={9} />);
    seen(0.1);
    expect(view.container.textContent).toBe('9');
    view.unmount();
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    expect(render(<CountUp value={9} />).container.textContent).toBe('9');
    cleanup();
    expect(render(<CountUp value="–" />).container.textContent).toBe('–');
  });
});
