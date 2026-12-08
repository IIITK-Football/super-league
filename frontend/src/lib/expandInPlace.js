import { flushSync } from 'react-dom';

// One way for anything that opens in place. The element grows from the size it had, in the page itself (so it can
// never be drawn over the header), and it stays where the reader tapped it: when something above closes, the page is
// scrolled by the same amount, and an opened element is never left under the header.
// Both the closed and the open form carry data-expands="<key>".
const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'; // --ease-out
export const expandKey = (...parts) => parts.join('-').replace(/[^a-zA-Z0-9_-]/g, '');

export function expandInPlace(key, change) {
  const find = () => document.querySelector(`[data-expands="${key}"]`);
  const before = find()?.getBoundingClientRect();
  flushSync(change);
  const element = find();
  if (!before || !element) return;
  const after = element.getBoundingClientRect();
  const header = document.querySelector('header')?.getBoundingClientRect();
  const floor = header && header.bottom > 0 ? header.bottom + 8 : 0;
  const shift = after.top - Math.max(before.top, floor);
  if (Math.abs(shift) > 1) window.scrollBy({ top: shift, behavior: 'instant' });
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || !element.animate) return;
  element.style.overflow = 'hidden';
  const grow = element.animate([{ height: `${before.height}px` }, { height: `${after.height}px` }], { duration: 380, easing: EASE });
  const settle = () => { element.style.overflow = ''; };
  grow.onfinish = settle;
  grow.oncancel = settle;
}
