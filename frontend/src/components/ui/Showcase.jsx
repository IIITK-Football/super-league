/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useRef, useState } from 'react';
import { cn } from '../../utils/cn';
import { canLock, clamp, coverScale, easeInOut, easeOut, settled, springStep } from './showcaseMotion';

const UNDERLAP = 120; // the frame runs this far under the content, so a fast fling never opens a gap
const WIDE = 960; // from laptop width the footage starts upright and only zooms out

const prefersReducedMotion = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

// The footage once docked: a 16:9 panel. Sideways-stored footage is turned upright with container units.
function Panel({ footage, height }) {
  return (
    <div style={{ height: height || undefined, containerType: 'size' }} className="relative aspect-video max-h-[70svh] w-full overflow-hidden bg-black">
      <img src={footage.src} alt={footage.alt || ''}
        className={footage.sideways
          ? 'absolute left-1/2 top-1/2 h-[100cqw] w-[100cqh] max-w-none -translate-x-1/2 -translate-y-1/2 -rotate-90 object-cover'
          : 'size-full object-cover'} />
    </div>
  );
}

// The cinematic open. At rest the footage fills the screen; scrolling brings `stack` (the header and Now bar) down
// from above while the content rises under the footage, and on phones the sideways footage turns upright. Once
// docked it stays docked. Without footage, or with reduced motion, it starts docked.
// footage: { src, alt, sideways }.
export function Showcase({ footage, stack, children, className }) {
  const [docked, setDocked] = useState(() => !footage || prefersReducedMotion());
  const [panelHeight, setPanelHeight] = useState(null);
  const section = useRef(null);
  const frame = useRef(null);
  const media = useRef(null);
  const chrome = useRef(null);
  const [ready, setReady] = useState(false);
  const still = docked || !footage;

  useEffect(() => {
    if (still) return undefined;
    const turn = { x: footage.sideways && window.innerWidth >= WIDE ? 1 : 0, v: 0 };
    let raf = 0;
    let last = 0;
    let idle = 0;
    let touching = false;
    let turning = true;
    let travel = 1;
    let panel = 0;
    const draw = (now) => {
      // A frame can run between docking and this effect's cleanup.
      if (!frame.current) return;
      const el = media.current;
      const width = frame.current.offsetWidth;
      const height = frame.current.offsetHeight || window.innerHeight;
      const wide = width >= WIDE;
      const stackHeight = chrome.current.offsetHeight;
      panel = Math.round(wide ? Math.min((width * 9) / 16, (height - stackHeight) * 0.82) : (width * 9) / 16);
      const dockedBottom = stackHeight + panel;
      travel = Math.max(1, height - dockedBottom);
      // The runway, and the content pulled up over it: at the end of the scroll the content meets the panel.
      section.current.style.height = `${travel + height}px`;
      section.current.nextElementSibling.style.marginTop = `${-travel}px`;
      const y = window.scrollY - section.current.offsetTop;
      const p = clamp(y / travel);
      const target = !footage.sideways ? 0 : wide ? 1 : easeInOut(clamp(p / 0.86));
      Object.assign(turn, springStep(turn, target, (now - (last || now)) / 1000));
      last = now;
      const q = easeOut(p);
      const top = stackHeight * q;
      const edge = clamp(height - y, dockedBottom, height);
      const bottom = Math.min(height, edge + UNDERLAP);
      const visible = Math.max(1, edge - top);
      const theta = (-Math.PI / 2) * turn.x;
      const naturalW = el.naturalWidth || width;
      const naturalH = el.naturalHeight || height;
      const scale = coverScale(width, visible, naturalW, naturalH, theta) * 1.01;
      el.style.width = `${naturalW}px`;
      el.style.height = `${naturalH}px`;
      el.style.transform = `translate(-50%, -50%) translateY(${(top + edge) / 2 - height / 2}px) rotate(${theta}rad) scale(${scale})`;
      frame.current.style.clipPath = `inset(${top}px 0 ${height - bottom}px 0)`;
      chrome.current.style.transform = `translateY(${-stackHeight * (1 - q)}px)`;
      turning = !settled(turn, target);
      raf = turning ? requestAnimationFrame(draw) : 0;
      if (!raf) last = 0;
    };
    const render = () => { if (!raf) raf = requestAnimationFrame(draw); };
    const rest = () => {
      clearTimeout(idle);
      idle = setTimeout(() => {
        const y = window.scrollY - section.current.offsetTop;
        if (!canLock({ scrollY: y, travel, touching, turning })) {
          if (touching) return;
          if (turning) { rest(); return; }
          // At rest part-way through: finish in the nearer direction.
          const p = y / travel;
          if (p > 0.02 && p < 0.98) window.scrollTo({ top: section.current.offsetTop + (p < 0.5 ? 0 : travel), behavior: 'smooth' });
          return;
        }
        // Shift the scroll by exactly the runway that is removed, so nothing moves on screen.
        const to = Math.max(0, window.scrollY - travel);
        setPanelHeight(panel);
        setDocked(true);
        requestAnimationFrame(() => window.scrollTo({ top: to, behavior: 'instant' }));
      }, 160);
    };
    const onScroll = () => { render(); rest(); };
    const down = () => { touching = true; };
    const up = () => { touching = false; rest(); };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', render);
    window.addEventListener('touchstart', down, { passive: true });
    window.addEventListener('touchend', up, { passive: true });
    render();
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(idle);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', render);
      window.removeEventListener('touchstart', down);
      window.removeEventListener('touchend', up);
    };
  }, [still, footage, ready]);

  if (still) {
    // A fragment-like wrapper: a sticky header inside `stack` stays pinned over the whole page.
    return (
      <div data-testid="showcase" data-docked="true" className={className}>
        {stack}
        {footage && <Panel footage={footage} height={panelHeight} />}
        {children}
      </div>
    );
  }
  return (
    <div data-testid="showcase" data-docked="false" className={cn('relative', className)}>
      <div ref={section} className="h-[200svh]">
        <div ref={frame} className="sticky top-0 h-svh overflow-hidden bg-black">
          <img ref={media} src={footage.src} alt={footage.alt || ''} onLoad={() => setReady(true)}
            className="absolute left-1/2 top-1/2 max-w-none origin-center will-change-transform" />
          {/* The footage fades in by lifting a black cover, never from an invisible image. */}
          <span aria-hidden="true" className={cn('absolute inset-0 bg-black transition-opacity duration-700', ready && 'opacity-0')} />
        </div>
      </div>
      <div className="relative z-(--z-content) bg-surface-page">{children}</div>
      {/* Focusing the hidden header docks it, so focus never lands off screen. */}
      <div ref={chrome} onFocus={() => setDocked(true)} style={{ transform: 'translateY(-100%)' }} className="fixed inset-x-0 top-0 z-(--z-chrome)">{stack}</div>
    </div>
  );
}
