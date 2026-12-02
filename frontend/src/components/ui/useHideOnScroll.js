import { useCallback, useEffect, useRef, useState } from 'react';
import { nextHeader } from './headerScroll';

// Watches the page scroll for the header in `headerRef` and the band in `bandRef` under it. `rebase` is called after
// a scroll the page makes itself, so it is not read as the reader scrolling up.
export function useHideOnScroll(headerRef, bandRef) {
  const state = useRef({ hidden: false, at: 0 });
  const [hidden, setHidden] = useState(false);
  // Bouncing past either end of the page is not a change of direction.
  const position = () => Math.max(0, Math.min(window.scrollY, Math.max(0, document.documentElement.scrollHeight - window.innerHeight) || window.scrollY));

  useEffect(() => {
    state.current.at = position();
    const onScroll = () => {
      if (!headerRef.current || !bandRef.current) return;
      const past = bandRef.current.getBoundingClientRect().bottom <= 0;
      state.current = nextHeader(state.current, { y: position(), past });
      setHidden(state.current.hidden);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [headerRef, bandRef]);

  const rebase = useCallback(() => { state.current = { ...state.current, at: position() }; }, []);
  return { hidden, rebase };
}
