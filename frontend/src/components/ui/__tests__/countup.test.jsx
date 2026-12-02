// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CountUp } from '../CountUp';

let seen;
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('IntersectionObserver', class { constructor(callback) { seen = (on) => act(() => callback([{ isIntersecting: on }])); } observe() {} disconnect() {} });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });
const wait = (ms) => act(() => { vi.advanceTimersByTime(ms); });

describe('CountUp', () => {
  it('counts up to the figure once it is scrolled into view', () => {
    const view = render(<CountUp value={20} />);
    seen(false);
    expect(view.container.textContent).toBe('0');
    seen(true);
    wait(400);
    const midway = Number(view.container.textContent);
    expect(midway).toBeGreaterThan(0);
    expect(midway).toBeLessThan(20);
    wait(1000);
    expect(view.container.textContent).toBe('20');
  });

  it('simply shows the figure when already in view, with less motion, or when it is not a whole number', () => {
    const view = render(<CountUp value={9} />);
    seen(true);
    expect(view.container.textContent).toBe('9');
    view.unmount();
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    expect(render(<CountUp value={9} />).container.textContent).toBe('9');
    cleanup();
    expect(render(<CountUp value="–" />).container.textContent).toBe('–');
  });
});
