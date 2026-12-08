import { useEffect, useState } from 'react';

// The motion standard in JavaScript: the same curves and lengths as the CSS tokens (tokens.css), in seconds.
export const EASE_OUT = [0.22, 1, 0.36, 1];
export const EASE_IN_OUT = [0.65, 0, 0.35, 1];
// For element.animate and inline transitions.
export const EASE_OUT_CSS = `cubic-bezier(${EASE_OUT.join(', ')})`;
export const DURATION = { fast: 0.12, base: 0.24, slow: 0.48, stage: 0.9, open: 0.26, close: 0.17 };
// A firm spring for things that follow a finger or settle into place, and a soft one for the stage.
export const SPRING = { type: 'spring', stiffness: 420, damping: 34, mass: 0.9 };
export const SOFT_SPRING = { type: 'spring', stiffness: 170, damping: 22 };
// The filled pill of tabs and choices: critically damped, so it arrives without overshooting (about 250 ms).
export const PILL_SPRING = { type: 'spring', stiffness: 500, damping: 42, mass: 0.9 };

// True when the visitor asked for less motion (or the browser cannot say).
export function reducedMotion() {
  if (typeof window === 'undefined' || !window.matchMedia) return true;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// The same answer as a React hook that follows the setting while the page is open.
export function useLessMotion() {
  const [less, setLess] = useState(reducedMotion);
  useEffect(() => {
    const media = typeof window !== 'undefined' ? window.matchMedia?.('(prefers-reduced-motion: reduce)') : null;
    if (!media?.addEventListener) return undefined;
    const on = () => setLess(media.matches);
    media.addEventListener('change', on);
    return () => media.removeEventListener('change', on);
  }, []);
  return less;
}
