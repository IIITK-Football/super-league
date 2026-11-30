/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useRef, useState } from 'react';
import { cn } from '../../utils/cn';
import { canLock, clamp, coverScale, easeInOut, easeOut, settled, springStep } from './showcaseMotion';

const UNDERLAP = 120; // the frame runs this far under the content, so a fast fling never opens a gap

const prefersReducedMotion = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

// The cinematic open. At rest the footage fills the screen; scrolling brings `stack` (the header and Now bar) down
// from above and, on phones, turns the sideways footage upright. Once docked it stays docked. Without footage, or
// with reduced motion, it starts docked. footage: { src, alt, sideways }.
export function Showcase({ footage, stack, children, className }) {
  const [docked, setDocked] = useState(() => !footage || prefersReducedMotion());
  const section = useRef(null);
  const frame = useRef(null);
  const media = useRef(null);
  const chrome = useRef(null);
  const [ready, setReady] = useState(false);
  const still = docked || !footage;

  useEffect(() => {
    if (still) return undefined;
    const turn = { x: 0, v: 0 };
    let raf = 0;
    let last = 0;
    let idle = 0;
    let touching = false;
    let turning = true;
    const runway = () => Math.max(1, section.current.offsetHeight - window.innerHeight);
    const draw = (now) => {
      const el = media.current;
      const travel = runway();
      const width = frame.current.offsetWidth;
      const height = window.innerHeight;
      const stackHeight = chrome.current.offsetHeight;
      const p = clamp((window.scrollY - section.current.offsetTop) / travel);
      const sideways = footage.sideways && width < 960;
      const target = sideways ? easeInOut(clamp(p / 0.86)) : 0;
      Object.assign(turn, springStep(turn, target, (now - (last || now)) / 1000));
      last = now;
      const q = easeOut(p);
      const dockedHeight = stackHeight + Math.round(Math.min(width * 9 / 16, (height - stackHeight) * 0.82));
      const top = stackHeight * q;
      const bottom = height + (Math.min(height, dockedHeight + UNDERLAP) - height) * p;
      const theta = (-Math.PI / 2) * turn.x;
      const naturalW = el.naturalWidth || el.videoWidth || width;
      const naturalH = el.naturalHeight || el.videoHeight || height;
      const scale = coverScale(width, bottom - top, naturalW, naturalH, theta) * 1.01;
      el.style.width = `${naturalW}px`;
      el.style.height = `${naturalH}px`;
      el.style.transform = `translate(-50%, -50%) translateY(${(top + bottom) / 2 - height / 2}px) rotate(${theta}rad) scale(${scale})`;
      frame.current.style.clipPath = `inset(${top}px 0 ${Math.max(0, height - bottom)}px 0)`;
      chrome.current.style.transform = `translateY(${-stackHeight * (1 - q)}px)`;
      turning = !settled(turn, target);
      raf = turning ? requestAnimationFrame(draw) : 0;
      if (!raf) last = 0;
    };
    const render = () => { if (!raf) raf = requestAnimationFrame(draw); };
    const rest = () => {
      clearTimeout(idle);
      idle = setTimeout(() => {
        const travel = runway();
        const y = window.scrollY - section.current.offsetTop;
        if (!canLock({ scrollY: y, travel, touching, turning })) {
          if (turning || touching) rest();
          return;
        }
        // Shift the scroll by exactly the runway that is removed, so nothing moves on screen.
        setDocked(true);
        requestAnimationFrame(() => window.scrollTo({ top: Math.max(0, window.scrollY - travel), behavior: 'instant' }));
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
    return (
      <div data-testid="showcase" data-docked="true" className={className}>
        {stack}
        {footage && <img src={footage.src} alt={footage.alt || ''} className="aspect-video max-h-[70vh] w-full object-cover" />}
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
      {/* Focusing the hidden header docks it, so focus never lands off screen. */}
      <div ref={chrome} onFocus={() => setDocked(true)} className="fixed inset-x-0 top-0 z-(--z-chrome) -translate-y-full">{stack}</div>
      <div className="relative z-(--z-content) bg-surface-page">{children}</div>
    </div>
  );
}
