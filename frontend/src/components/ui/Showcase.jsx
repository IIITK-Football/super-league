/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { cn } from '../../utils/cn';
import { canLock, clamp, coverScale, easeInOut, easeOut, settled, springStep } from './showcaseMotion';
import { ShowcaseVideo } from './ShowcaseVideo';
import { LoadingCrest } from './LoadingCrest';
import { STAGE } from './hlsProgress';
import { SHOW_AFTER, claimBoot, peekBoot, releaseBoot, rememberLoadingLogo, stayFor } from '../../lib/boot';
import { ScrollCue } from './ScrollCue';
import { useHideOnScroll } from './useHideOnScroll';

const UNDERLAP = 120; // the frame runs this far under the content, so a fast fling never opens a gap
const WIDE = 960; // from laptop width the footage starts upright and only zooms out

const prefersReducedMotion = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

// Height of the docked footage: 16:9, kept to most of the screen on laptops.
const panelHeight = (width, screen, stack) => Math.round(width >= WIDE ? Math.min((width * 9) / 16, (screen - stack) * 0.82) : (width * 9) / 16);

// The one way the footage is drawn, moving or docked, so docking cannot change a pixel: centred on the frame (moved
// by `shift`), turned by `theta`, at the exact cover scale of a width by height box.
function place(media, width, height, shift, theta) {
  // Until the video reports its size, the usual size of horizontal footage stands in for it.
  const naturalW = media.videoWidth || 1280;
  const naturalH = media.videoHeight || 720;
  const scale = coverScale(width, height, naturalW, naturalH, theta) * 1.01;
  media.style.width = `${naturalW}px`;
  media.style.height = `${naturalH}px`;
  media.style.transform = `translate(-50%, -50%) translateY(${shift}px) rotate(${theta}rad) scale(${scale})`;
}

// The cinematic open. At rest the footage fills the screen; scrolling brings the `header` and the `band` under it
// down from above while the content rises under the footage, and on phones the horizontal footage, opened turned a quarter to fill the
// upright screen, turns back upright. Past
// that point the band and footage scroll away with the page; the header hides on the way down and returns on the way
// up. Once the scroll rests there it
// docks, one way: the same elements change layout and the scroll moves by the removed runway, so nothing moves.
// Without footage, or with reduced motion, it starts docked. footage: { src (HLS), alt, timestamps (seconds) },
// always horizontal footage.
// logo: the division's logo for the loading screen (null: none; undefined: not known yet).
export function Showcase({ footage, logo, header, band, children, className, startDocked = false }) {
  // `startDocked`: a visitor coming from another page gets the footage already turned and docked.
  const [locked, setLocked] = useState(() => startDocked || prefersReducedMotion());
  const [ready, setReady] = useState(false);
  const docked = locked || !footage;
  // The loading screen: an opening takes over the boot screen's logo and line (same picture, same place) and keeps
  // them until the first frame; a docked start lets the boot screen go and shows its boxes.
  const [loading] = useState(() => {
    if (docked) return null;
    const now = performance.now();
    const boot = peekBoot();
    return { since: now < SHOW_AFTER || boot.showing ? SHOW_AFTER : now + SHOW_AFTER, progress: Math.max(STAGE.code, boot.progress), logo: boot.logo };
  });
  const [progress, setProgress] = useState(loading?.progress ?? 0);
  useLayoutEffect(() => { if (loading) claimBoot(); else releaseBoot(); }, [loading]);
  // The next visit to this address shows this logo from its first paint.
  useEffect(() => { if (logo !== undefined) rememberLoadingLogo(window.location.pathname, logo); }, [logo]);
  // Once shown, the loading screen stays at least its 400 ms before the footage is uncovered.
  const reveal = useCallback(() => {
    const wait = loading ? stayFor(loading.since) : 0;
    if (wait) setTimeout(() => setReady(true), wait); else setReady(true);
  }, [loading]);
  const section = useRef(null);
  const frame = useRef(null);
  const media = useRef(null);
  const chrome = useRef(null);
  const headerBox = useRef(null);
  const bandBox = useRef(null);
  const content = useRef(null);
  const travel = useRef(0);
  const tall = useRef(0); // the height of the opening: the screen with the browser's bars retracted
  const { hidden, rebase } = useHideOnScroll(headerBox, bandBox);

  const dock = useCallback(() => {
    const to = Math.max(0, window.scrollY - travel.current);
    flushSync(() => setLocked(true)); // the docked layout is applied before the scroll moves, in the same frame
    window.scrollTo({ top: to, behavior: 'instant' });
    rebase();
  }, [rebase]);

  const openingHeight = useCallback(() => tall.current || window.innerHeight, []);
  // Scrolls the opening through to where it docks.
  const proceed = useCallback(() => {
    window.scrollTo({ top: section.current.offsetTop + travel.current, behavior: 'smooth' });
  }, []);

  // The docked layout.
  useLayoutEffect(() => {
    if (!docked) return undefined;
    const lay = () => {
      content.current.style.marginTop = '';
      chrome.current.style.transform = '';
      bandBox.current.style.transform = '';
      if (!footage) return;
      section.current.style.height = '';
      const width = frame.current.offsetWidth;
      const height = panelHeight(width, tall.current || window.innerHeight, headerBox.current.offsetHeight + bandBox.current.offsetHeight);
      frame.current.style.height = `${height}px`;
      frame.current.style.clipPath = '';
      place(media.current, width, height, 0, 0);
    };
    lay();
    window.addEventListener('resize', lay);
    return () => window.removeEventListener('resize', lay);
  }, [docked, footage, ready]);

  // The opening.
  useEffect(() => {
    if (docked) return undefined;
    // turn.x runs from 0 (a quarter turn, filling an upright screen) to 1 (upright); laptops start upright.
    const turn = { x: window.innerWidth >= WIDE ? 1 : 0, v: 0 };
    let raf = 0;
    let last = 0;
    let idle = 0;
    let touching = false;
    let turning = true;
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
      travel.current = Math.max(1, screen - dockedBottom);
      const runway = travel.current;
      // The runway, and the content pulled up over it: at the end of the scroll the content meets the panel.
      frame.current.style.height = `${screen}px`;
      section.current.style.height = `${runway + screen}px`;
      content.current.style.marginTop = `${-runway}px`;
      const y = window.scrollY - section.current.offsetTop;
      const p = clamp(y / runway);
      const target = width >= WIDE ? 1 : easeInOut(clamp(p / 0.86));
      Object.assign(turn, springStep(turn, target, (now - (last || now)) / 1000));
      last = now;
      const q = easeOut(p);
      const top = stack * q;
      const edge = clamp(screen - y, dockedBottom, screen);
      const bottom = Math.min(screen, edge + UNDERLAP);
      place(media.current, width, Math.max(1, edge - top), (top + edge) / 2 - screen / 2, (Math.PI / 2) * (1 - turn.x));
      frame.current.style.clipPath = `inset(${top}px 0 ${screen - bottom}px 0)`;
      // A share of its own height, so it stays fully out of view however tall it becomes.
      chrome.current.style.transform = `translateY(${-100 * (1 - q)}%)`;
      // Past the opening the band belongs to the page and scrolls away with it, under the header.
      bandBox.current.style.transform = `translateY(${-Math.max(0, y - runway)}px)`;
      turning = !settled(turn, target);
      raf = turning ? requestAnimationFrame(draw) : 0;
      if (!raf) last = 0;
    };
    const render = () => { if (!raf) raf = requestAnimationFrame(draw); };
    // Scrolling moves the band at once; the next animation frame would trail the page by one frame.
    const follow = () => {
      if (!section.current) return;
      const past = window.scrollY - section.current.offsetTop - travel.current;
      bandBox.current.style.transform = `translateY(${-Math.max(0, past)}px)`;
    };
    const rest = () => {
      clearTimeout(idle);
      idle = setTimeout(() => {
        const y = window.scrollY - section.current.offsetTop;
        if (!canLock({ scrollY: y, travel: travel.current, touching, turning })) {
          if (touching) return;
          if (turning) { rest(); return; }
          // At rest part-way through: finish in the nearer direction.
          const p = y / travel.current;
          if (p > 0.02 && p < 0.98) window.scrollTo({ top: section.current.offsetTop + (p < 0.5 ? 0 : travel.current), behavior: 'smooth' });
          return;
        }
        dock();
      }, 160);
    };
    const onScroll = () => { follow(); render(); rest(); };
    const down = () => { touching = true; };
    const up = () => { touching = false; rest(); };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', render);
    window.addEventListener('touchstart', down, { passive: true });
    window.addEventListener('touchend', up, { passive: true });
    window.addEventListener('touchcancel', up, { passive: true });
    // The live bar grows when its matches arrive; the layout follows without waiting for a scroll.
    const sizes = window.ResizeObserver ? new window.ResizeObserver(render) : null;
    sizes?.observe(chrome.current);
    draw(performance.now());
    render();
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(idle);
      sizes?.disconnect();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', render);
      window.removeEventListener('touchstart', down);
      window.removeEventListener('touchend', up);
      window.removeEventListener('touchcancel', up);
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
        <div ref={headerBox} data-chrome-bar="" data-hidden={String(hidden)}
          className={cn('transition-[translate] duration-200 ease-out-expo motion-reduce:transition-none',
            docked ? 'sticky top-0 z-(--z-chrome)' : 'relative z-(--z-content)', hidden && '[&:not(:has(:focus-visible))]:-translate-y-full')}>{header}</div>
        <div ref={bandBox}>{band}</div>
      </div>
      {footage && (
        <div ref={section} className={docked ? undefined : 'h-[200svh]'}>
          <div ref={frame} className={cn('overflow-hidden bg-black', docked ? 'relative' : 'sticky top-0 h-lvh')}>
            <ShowcaseVideo ref={media} footage={footage} onReady={reveal} onProgress={setProgress} controls={docked}
              className="absolute left-1/2 top-1/2 max-w-none origin-center object-cover" />
            {/* The footage fades in by lifting a black cover, never from an invisible image. */}
            <span aria-hidden="true" className={cn('absolute inset-0 bg-black transition-opacity duration-700', ready && 'pointer-events-none opacity-0')}>
              {loading && !docked && <LoadingCrest logo={logo === undefined ? loading.logo : logo} shownLogo={loading.logo} progress={progress} done={ready} since={loading.since} />}
            </span>
          </div>
        </div>
      )}
      <div ref={content} className="relative z-(--z-content) bg-surface-page">{children}</div>
      {!docked && ready && <ScrollCue content={content} screen={openingHeight} onGo={proceed} />}
    </div>
  );
}
