/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import FutCard from '../../components/players/FutCard';
import { hasCelebrated, markCelebrated } from '../../components/celebrate/once';
import { EASE_OUT, SOFT_SPRING, Tilt, useLessMotion } from '../../components/ui/motion';

export const SIGN_MS = 3200;

// The moment an application is confirmed: the card turns in and settles, the light runs across it and one line settles
// beneath it. About three seconds, once for this registration; a tap
// ends it. With less motion the same words and card are simply shown.
export function SigningMoment({ id, player, position, line, onDone, title = 'See you on the pitch.', team }) {
  const less = useLessMotion();
  const [open, setOpen] = useState(() => Boolean(id) && !hasCelebrated(id));
  // The close time is fixed when the moment opens, so a re-render of the page never holds it open longer.
  const [closesAt] = useState(() => Date.now() + SIGN_MS);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    if (!open) return undefined;
    markCelebrated(id);
    const timer = setTimeout(() => { setOpen(false); done.current?.(); }, Math.max(0, closesAt - Date.now()));
    return () => clearTimeout(timer);
  }, [open, id, closesAt]);
  if (!open) return null;
  const close = () => { setOpen(false); onDone?.(); };
  const still = less;
  const later = (delay, from) => (still ? {} : { initial: from, animate: { opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }, transition: { duration: 0.6, ease: EASE_OUT, delay } });
  return (
    <div role="status" aria-label={team ? 'Signed' : 'Registered'} className="fixed inset-0 z-(--z-chrome) grid place-items-center overflow-hidden bg-black/95 motion-safe:animate-fade-in">
      <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 size-[min(120vw,900px)] -translate-x-1/2 -translate-y-1/2 rounded-full blur-3xl"
        style={{ background: 'radial-gradient(closest-side, color-mix(in srgb, var(--color-accent) 26%, transparent), transparent)' }} />
      <button type="button" onClick={close} className="relative grid justify-items-center gap-4 px-6 text-center">
        <motion.span {...(still ? {} : { initial: { rotateY: 540, scale: 0.6, opacity: 0 }, animate: { rotateY: 0, scale: 1, opacity: 1 }, transition: { ...SOFT_SPRING, stiffness: 90, damping: 16 } })}
          style={{ transformPerspective: 1200, display: 'block' }}>
          <Tilt pulse={still ? undefined : 'signed'} max={8}>
            <FutCard player={player} position={position} size={220} foil />
          </Tilt>
        </motion.span>
        <motion.span className="display-italic max-w-[14ch] text-prompt leading-[0.95] text-fg [text-wrap:balance] laptop:text-h1" {...later(1.05, { opacity: 0, scale: 1.6, filter: 'blur(10px)' })}>{title}</motion.span>
        {(team || line) && <motion.span className="text-base font-bold uppercase text-fg-secondary" {...later(1.3, { opacity: 0, y: 12 })}>{team ?? line}</motion.span>}
      </button>
    </div>
  );
}
