// Where a page opens. Going forward to another page starts at its top, with focus on its title so a screen reader
// starts there too; Back and Forward return to where the visitor was on that page (the browser's own swipe back then
// needs no help). A link to a part of a page (#part) is left to that part. The first page of a visit is left alone.
import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

const saved = new Map(); // location key -> scroll position
const RESTORE_FOR_MS = 1500; // content that arrives late may need a few frames before the old position exists

function focusTitle() {
  const title = document.querySelector('main h1');
  if (!title) return;
  if (!title.hasAttribute('tabindex')) title.setAttribute('tabindex', '-1');
  title.focus({ preventScroll: true });
}

export function ScrollManager() {
  const location = useLocation();
  const type = useNavigationType();
  const first = useRef(true);
  const last = useRef({ key: location.key, path: location.pathname });

  useEffect(() => {
    if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';
    const remember = () => saved.set(last.current.key, window.scrollY);
    window.addEventListener('scroll', remember, { passive: true });
    return () => window.removeEventListener('scroll', remember);
  }, []);

  useLayoutEffect(() => {
    const was = last.current;
    last.current = { key: location.key, path: location.pathname };
    if (first.current) { first.current = false; return undefined; }
    if (type === 'POP') {
      const y = saved.get(location.key) ?? 0;
      const until = Date.now() + RESTORE_FOR_MS;
      let frame = 0;
      const tryRestore = () => {
        window.scrollTo(0, y);
        if (Math.abs(window.scrollY - y) > 1 && Date.now() < until) frame = requestAnimationFrame(tryRestore);
      };
      tryRestore();
      return () => cancelAnimationFrame(frame);
    }
    if (location.hash || location.pathname === was.path) return undefined;
    window.scrollTo(0, 0);
    // Focus moves to the new title unless the visitor is working inside the page they are still on (a tab, a field).
    const within = document.activeElement?.closest?.('main');
    if (!within || !document.body.contains(document.activeElement)) requestAnimationFrame(focusTitle);
    return undefined;
  }, [location.key]); // eslint-disable-line react-hooks/exhaustive-deps

  return null;
}
