/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The bar at the top of a page gets out of the way: it slides up while the reader scrolls down and returns as soon as
// they scroll up (movements under 8px change nothing). It always shows near the top of the page, while it holds focus,
// and while `hold` is set (its menu is open). From `stayFrom` (a media query) it never hides. Its visible height is
// published as --chrome-y on the page, so sticky bands under it (the jump menu) follow it.
import { useEffect, useRef, useState } from 'react';
import { nextHeader } from '../ui/headerScroll';
import { cn } from '../../utils/cn';

export function HidingBar({ hold = false, stayFrom, children }) {
  const box = useRef(null);
  const state = useRef({ hidden: false, at: 0 });
  const [hidden, setHidden] = useState(false);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    const stays = stayFrom && window.matchMedia ? window.matchMedia(stayFrom) : null;
    const position = () => Math.max(0, Math.min(window.scrollY, Math.max(0, document.documentElement.scrollHeight - window.innerHeight)));
    state.current = { hidden: false, at: position() };
    const onScroll = () => {
      const height = box.current?.offsetHeight ?? 56;
      if (stays?.matches) { state.current = { hidden: false, at: position() }; setHidden(false); return; }
      state.current = nextHeader(state.current, { y: position(), past: position() > height });
      setHidden(state.current.hidden);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [stayFrom]);

  const gone = hidden && !hold && !focused;
  useEffect(() => {
    const root = document.documentElement;
    const publish = () => root.style.setProperty('--chrome-y', gone ? '0px' : `${box.current?.offsetHeight ?? 56}px`);
    publish();
    const watch = typeof ResizeObserver !== 'undefined' && box.current ? new ResizeObserver(publish) : null;
    watch?.observe(box.current);
    return () => watch?.disconnect();
  }, [gone]);
  useEffect(() => () => document.documentElement.style.removeProperty('--chrome-y'), []);

  return (
    <div ref={box} data-chrome-bar="" data-hidden={String(gone)}
      onFocus={(event) => setFocused(event.target.matches?.(':focus-visible') ?? false)} onBlur={() => setFocused(false)}
      className={cn('sticky top-0 z-(--z-chrome) transition-[translate] motion-reduce:transition-none',
        gone ? '-translate-y-full duration-200 ease-[cubic-bezier(0.3,0,0.8,0.15)]' : 'translate-y-0 duration-240 ease-(--ease-out)')}>
      {children}
    </div>
  );
}
