// @vitest-environment jsdom
// Opening in place keeps the tapped element where it was, keeps it clear of the header, and animates its own height.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expandInPlace } from '../expandInPlace';

const rect = (top, height) => ({ top, height, bottom: top + height });
function setup(before, after, headerBottom = 52) {
  document.body.innerHTML = '<header></header><div data-expands="k"></div>';
  const element = document.querySelector('[data-expands]');
  let opened = false;
  element.getBoundingClientRect = () => (opened ? after : before);
  document.querySelector('header').getBoundingClientRect = () => rect(headerBottom - 52, 52);
  element.animate = vi.fn(() => ({}));
  window.scrollBy = vi.fn();
  return { element, open: () => expandInPlace('k', () => { opened = true; }) };
}
afterEach(() => { vi.unstubAllGlobals(); });

describe('expandInPlace', () => {
  it('scrolls by what moved above, so the element stays where it was tapped', () => {
    const { element, open } = setup(rect(400, 60), rect(280, 180));
    open();
    expect(window.scrollBy).toHaveBeenCalledWith({ top: -120, behavior: 'instant' });
    expect(element.animate.mock.calls[0][0]).toEqual([{ height: '60px' }, { height: '180px' }]);
    expect(element.style.overflow).toBe('hidden');
  });

  it('never leaves it under the header', () => {
    const { open } = setup(rect(10, 60), rect(10, 180));
    open();
    expect(window.scrollBy).toHaveBeenCalledWith({ top: -50, behavior: 'instant' });
  });

  it('changes at once for reduced motion', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const { element, open } = setup(rect(200, 60), rect(200, 180));
    open();
    expect(element.animate).not.toHaveBeenCalled();
    expect(window.scrollBy).not.toHaveBeenCalled();
  });
});
