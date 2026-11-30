/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../../utils/cn';

// When the opening may suggest scrolling, in milliseconds: not until the footage has been watched for a while, then
// again now and then. `peek` is how much of the page below creeps into view, in pixels.
export const CUE = { after: 8000, shown: 4200, again: 11000, peek: 96 };

// A quiet "Scroll" sign over the opening footage. While it shows, the top of the page below rises a little into view
// and sinks back, so nobody is left wondering whether there is more. The first scroll ends it for good.
// `content` is the page below the footage; it starts at the bottom edge of the opening, `screen()` pixels tall.
export function ScrollCue({ content, screen, onGo }) {
  const [shown, setShown] = useState(false);
  const [rise, setRise] = useState(0);

  useEffect(() => {
    const page = content.current;
    let timer = 0;
    const settle = () => {
      setShown(false);
      if (page) page.style.translate = '';
    };
    const show = () => {
      if (window.scrollY > 4 || document.hidden) { timer = setTimeout(show, CUE.again); return; }
      // The opening is as tall as the screen with the browser's bars away, so the hidden part is added.
      const lift = Math.max(0, screen() - window.innerHeight) + CUE.peek;
      setRise(CUE.peek);
      setShown(true);
      if (page) {
        page.style.transition = 'translate 1600ms var(--ease-out-expo)';
        page.style.translate = `0 ${-lift}px`;
      }
      timer = setTimeout(() => { settle(); timer = setTimeout(show, CUE.again); }, CUE.shown);
    };
    const stop = () => {
      clearTimeout(timer);
      if (page) page.style.transition = '';
      settle();
    };
    const ends = ['scroll', 'wheel', 'touchmove', 'keydown'];
    timer = setTimeout(show, CUE.after);
    for (const type of ends) window.addEventListener(type, stop, { passive: true, once: true });
    return () => {
      stop();
      for (const type of ends) window.removeEventListener(type, stop);
    };
  }, [content, screen]);

  return (
    <button type="button" onClick={onGo} aria-hidden={shown ? undefined : true} tabIndex={shown ? 0 : -1}
      aria-label="Scroll down to the league" style={{ bottom: `calc(${rise}px + env(safe-area-inset-bottom) + 12px)` }}
      className={cn('fixed left-1/2 z-(--z-content) grid min-h-target min-w-target -translate-x-1/2 justify-items-center gap-1 text-fg transition-opacity duration-700 [text-shadow:0_1px_8px_rgb(0_0_0/0.7)]',
        shown ? 'opacity-100' : 'pointer-events-none opacity-0')}>
      <span className="display text-label">Scroll</span>
      <ChevronDown aria-hidden="true" className="size-6 drop-shadow-md motion-safe:animate-bounce" />
    </button>
  );
}
