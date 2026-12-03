/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { reducedMotion } from './presets';

let opened = false;
// For tests: the next page counts as the first one again.
export const forgetOpening = () => { opened = false; };

// A page fades in when the visitor moves to it. Only opacity moves: a transform here would capture the fixed header and
// sheets for the length of the fade. The very first page of a visit, and a change of query or hash, do not fade.
export function PageFade({ children, className }) {
  const box = useRef(null);
  const { pathname } = useLocation();
  useEffect(() => {
    if (!opened) { opened = true; return undefined; }
    if (reducedMotion() || !box.current?.animate) return undefined;
    const run = box.current.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
    return () => run.cancel();
  }, [pathname]);
  return <div ref={box} className={className}>{children}</div>;
}
