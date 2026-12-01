/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { cn } from '../../utils/cn';
import { canLock, clamp, coverScale, easeInOut, finishAt, glide, runwayFor, settled, springStep } from './showcaseMotion';
import { ShowcaseVideo } from './ShowcaseVideo';
import { ScrollCue } from './ScrollCue';
import { useHideOnScroll } from './useHideOnScroll';

const UNDERLAP = 120; // the frame runs this far under the content, so a fast fling never opens a gap
const WIDE = 960; // from laptop width the footage starts upright and only zooms out

const prefersReducedMotion = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

// Height of the docked footage: 16:9, kept to most of the screen on laptops.
const panelHeight = (width, screen, stack) => Math.round(width >= WIDE ? Math.min((width * 9) / 16, (screen - stack) * 0.82) : (width * 9) / 16);

// The one way the footage is drawn, moving or docked, so docking cannot change a pixel: centred on the frame (moved
// by `shift`), turned by `theta`, at the exact cover scale of a width by height box.
function place(media, width, height, shift, theta, sideways) {
  // Until the video reports its size, the usual size of footage stored this way stands in for it.
  const naturalW = media.videoWidth || (sideways ? 720 : 1280);
  const naturalH = media.videoHeight || (sideways ? 1280 : 720);
  const scale = coverScale(width, height, naturalW, naturalH, theta) * 1.01;
  media.style.width = `${naturalW}px`;
  media.style.height = `${naturalH}px`;
  media.style.transform = `translate(-50%, -50%) translateY(${shift}px) rotate(${theta}rad) scale(${scale})`;
}

// The cinematic open. At rest the footage fills the screen; scrolling brings the `header` and the `band` under it
// down from above while the content rises under the footage, and on phones the sideways footage turns upright. The
// scroll only sets how far the opening should be; what is shown follows at its own pace. Until it docks the content
// is held in place outside the page, so the page ends with the opening and momentum cannot run on into it.
// Once the scroll rests at the end it docks, one way: the same elements change layout and the page returns to its
// top, so nothing moves. After that the band and footage scroll away with the page; the header hides on the way down
// and returns on the way up.
// Without footage, or with reduced motion, it starts docked. footage: { src (HLS), alt, sideways, timestamps (seconds) }.
export function Showcase({ footage, header, band, children, className, startDocked = false }) {
  // `startDocked`: a visitor coming from another page gets the footage already turned and docked.
  const [locked, setLocked] = useState(() => startDocked || prefersReducedMotion());
  const [ready, setReady] = useState(false);
  const docked = locked || !footage;
  const section = useRef(null);
  const frame = useRef(null);
  const media = useRef(null);
  const chrome = useRef(null);
  const headerBox = useRef(null);
  const bandBox = useRef(null);
  const content = useRef(null);
  const travel = useRef(0);
  const tall = useRef(0); // the height of the opening: the screen with the browser's bars retracted
  const shown = useRef(null); // how far the opening is on screen, 0 to 1; kept if the effect restarts
  const { hidden, rebase } = useHideOnScroll(headerBox, bandBox);

  const dock = useCallback(() => {
    flushSync(() => setLocked(true)); // the docked layout is applied before the scroll moves, in the same frame
    window.scrollTo({ top: 0, behavior: 'instant' });
    rebase();
  }, [rebase]);

  const openingHeight = useCallback(() => tall.current || window.innerHeight, []);
  // Takes the opening through to where it docks; the glide makes the movement.
  const proceed = useCallback(() => {
    window.scrollTo({ top: section.current.offsetTop + travel.current, behavior: 'instant' });
  }, []);
  // Reaching the held content with the keyboard docks first, so focus is never somewhere the page cannot scroll to.
  const focusContent = useCallback((event) => {
    const target = event.target;
    if (!target.matches(':focus-visible')) return;
    dock();
    target.scrollIntoView?.({ block: 'nearest' });
  }, [dock]);

  // The docked layout.
  useLayoutEffect(() => {
    if (!docked) return undefined;
    const lay = () => {
      content.current.style.height = '';
      content.current.style.transform = '';
      chrome.current.style.transform = '';
      bandBox.current.style.transform = '';
      if (!footage) return;
      section.current.style.height = '';
      const width = frame.current.offsetWidth;
      const height = panelHeight(width, tall.current || window.innerHeight, headerBox.current.offsetHeight + bandBox.current.offsetHeight);
      frame.current.style.height = `${height}px`;
      frame.current.style.clipPath = '';
      place(media.current, width, height, 0, footage.sideways ? -Math.PI / 2 : 0, footage.sideways);
    };
    lay();
    window.addEventListener('resize', lay);
    return () => window.removeEventListener('resize', lay);
  }, [docked, footage, ready]);

  // The opening.
  useEffect(() => {
    if (docked) return undefined;
    const turn = { x: footage.sideways && window.innerWidth >= WIDE ? 1 : 0, v: 0 };
    let raf = 0;
    let last = 0;
    let idle = 0;
    let touching = false;
    let turning = true;
    let seen = window.scrollY;
    let down = true;
    const draw = (now) => {
      // A frame can run between docking and this effect's cleanup.
      if (!content.current || !frame.current) return;
      const width = frame.current.offsetWidth;
      // The frame is as tall as the largest viewport (CSS), so the footage also runs behind the browser's own bars.
      frame.current.style.height = '';
      const screen = Math.max(frame.current.offsetHeight, window.innerHeight);
      tall.current = screen;
      const stack = headerBox.current.offsetHeight + bandBox.current.offsetHeight;
      const dockedBottom = stack + panelHeight(width, screen, stack);
      travel.current = runwayFor(screen);
      frame.current.style.height = `${screen}px`;
      section.current.style.height = `${travel.current + screen}px`;
      content.current.style.height = `${screen}px`;
      const goal = clamp((window.scrollY - section.current.offsetTop) / travel.current);
      const dt = (now - (last || now)) / 1000;
      last = now;
      shown.current = shown.current === null ? goal : glide(shown.current, goal, dt);
      const target = !footage.sideways ? 0 : width >= WIDE ? 1 : easeInOut(clamp(shown.current / 0.86));
      Object.assign(turn, springStep(turn, target, dt));
      const q = easeInOut(shown.current);
      const top = stack * q;
      // At the end of the opening the content meets the docked panel.
      const edge = screen - (screen - dockedBottom) * q;
      content.current.style.transform = `translateY(${edge}px)`;
      const bottom = Math.min(screen, edge + UNDERLAP);
      place(media.current, width, Math.max(1, edge - top), (top + edge) / 2 - screen / 2, (-Math.PI / 2) * turn.x, footage.sideways);
      frame.current.style.clipPath = `inset(${top}px 0 ${screen - bottom}px 0)`;
      // A share of its own height, so it stays fully out of view however tall it becomes.
      chrome.current.style.transform = `translateY(${-100 * (1 - q)}%)`;
      turning = shown.current !== goal || !settled(turn, target);
      raf = turning ? requestAnimationFrame(draw) : 0;
      if (!raf) last = 0;
    };
    const render = () => { if (!raf) raf = requestAnimationFrame(draw); };
    const rest = () => {
      clearTimeout(idle);
      idle = setTimeout(() => {
        const y = window.scrollY - section.current.offsetTop;
        if (!canLock({ scrollY: y, travel: travel.current, touching, turning })) {
          if (touching) return;
          if (turning) { rest(); return; }
          // At rest part-way through: finish the way the reader was going.
          const end = finishAt(y / travel.current, down);
          if (end !== null) window.scrollTo({ top: section.current.offsetTop + end * travel.current, behavior: 'instant' });
          return;
        }
        dock();
      }, 160);
    };
    const onScroll = () => {
      if (window.scrollY !== seen) down = window.scrollY > seen;
      seen = window.scrollY;
      render();
      rest();
    };
    const press = () => { touching = true; };
    const up = () => { touching = false; rest(); };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', render);
    window.addEventListener('touchstart', press, { passive: true });
    window.addEventListener('touchend', up, { passive: true });
    // The live bar grows when its matches arrive; the layout follows without waiting for a scroll.
    const sizes = window.ResizeObserver ? new window.ResizeObserver(render) : null;
    sizes?.observe(chrome.current);
    draw(performance.now());
    render();
    rest(); // the video can become ready after the scroll has already stopped
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(idle);
      sizes?.disconnect();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', render);
      window.removeEventListener('touchstart', press);
      window.removeEventListener('touchend', up);
    };
  }, [docked, footage, ready, dock]);

  // One tree for both layouts, so nothing is remounted (and nothing flashes) when it docks. Scroll anchoring is off:
  // docking moves the scroll itself.
  return (
    <div data-testid="showcase" data-docked={String(docked)} className={cn('relative [overflow-anchor:none]', className)}>
      {/* Docked, these boxes dissolve so a sticky header stays pinned over the whole page. Focusing the hidden header
          docks the showcase, so focus never lands off screen. */}
      <div ref={chrome} onFocus={docked ? undefined : dock} style={docked ? undefined : { transform: 'translateY(-100%)' }}
        className={docked ? 'contents' : 'fixed inset-x-0 top-0 z-(--z-chrome)'}>
        {/* Keyboard focus inside the header always brings it back. */}
        <div ref={headerBox} data-hidden={String(hidden)}
          className={cn('transition-[translate] duration-200 ease-out-expo motion-reduce:transition-none',
            docked ? 'sticky top-0 z-(--z-chrome)' : 'relative z-(--z-content)', hidden && '[&:not(:has(:focus-visible))]:-translate-y-full')}>{header}</div>
        <div ref={bandBox}>{band}</div>
      </div>
      {footage && (
        <div ref={section} className={docked ? undefined : 'h-[200svh]'}>
          <div ref={frame} className={cn('overflow-hidden bg-black', docked ? 'relative' : 'sticky top-0 h-lvh')}>
            <ShowcaseVideo ref={media} footage={footage} onReady={() => setReady(true)} controls={docked}
              className="absolute left-1/2 top-1/2 max-w-none origin-center object-cover" />
            {/* The footage fades in by lifting a black cover, never from an invisible image. */}
            <span aria-hidden="true" className={cn('absolute inset-0 bg-black transition-opacity duration-700', ready && 'pointer-events-none opacity-0')} />
          </div>
        </div>
      )}
      <div ref={content} onFocus={docked ? undefined : focusContent} style={docked ? undefined : { transform: 'translateY(100lvh)' }}
        className={cn('z-(--z-content) bg-surface-page', docked ? 'relative' : 'fixed inset-x-0 top-0 h-lvh overflow-hidden')}>{children}</div>
      {!docked && ready && <ScrollCue content={content} screen={openingHeight} onGo={proceed} />}
    </div>
  );
}
