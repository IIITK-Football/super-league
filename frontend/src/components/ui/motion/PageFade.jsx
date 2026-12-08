/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { reducedMotion } from './presets';

let opened = false;
// For tests: the next page counts as the first one again.
export const forgetOpening = () => { opened = false; };

// A page fades in when the visitor moves forward to it. Only opacity moves: a transform here would capture the fixed
// header and sheets for the length of the fade. The very first page of a visit, a change of query or hash, and Back or
// Forward (the browser, or iOS's swipe, already showed that move) do not fade.
export function PageFade({ children, className }) {
  const box = useRef(null);
  const { pathname } = useLocation();
  const type = useNavigationType();
  useEffect(() => {
    if (!opened) { opened = true; return undefined; }
    if (type === 'POP' || reducedMotion() || !box.current?.animate) return undefined;
    const run = box.current.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
    return () => run.cancel();
  }, [pathname]);
  return <div ref={box} className={className}>{children}</div>;
}
