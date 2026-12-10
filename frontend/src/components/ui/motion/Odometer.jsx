/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { DURATION, EASE_OUT, useLessMotion } from './presets';

// A figure whose digits roll when it changes: up when it rises, down when it falls. Each digit rolls inside its own
// clipped slot, so nothing ever moves over the text around it. Only the current text is in the page.
export function Odometer({ value, className, label }) {
  const text = value == null ? '' : String(value);
  const reduce = useLessMotion();
  const last = useRef(text);
  const now = Number.parseFloat(text);
  const before = Number.parseFloat(last.current);
  const direction = Number.isFinite(now) && Number.isFinite(before) && now < before ? -1 : 1;
  last.current = text;
  if (reduce) return <span className={className} aria-label={label}>{text}</span>;
  const chars = [...text];
  return (
    <span className={className} aria-label={label ?? text} style={{ display: 'inline-flex' }}>
      {chars.map((char, i) => {
        // Slots are keyed from the right, so the ones digit stays the ones digit when the figure gains a digit.
        const slot = chars.length - i;
        return (
          <span key={slot} aria-hidden={label ? true : undefined} style={{ position: 'relative', display: 'inline-block', overflow: 'hidden', verticalAlign: 'top' }}>
            <AnimatePresence initial={false} mode="popLayout" custom={direction}>
              <motion.span key={char} custom={direction} style={{ display: 'inline-block' }}
                variants={{
                  enter: (d) => ({ y: `${d * 100}%`, opacity: 0 }),
                  center: { y: '0%', opacity: 1 },
                  exit: (d) => ({ y: `${d * -100}%`, opacity: 0 }),
                }}
                initial="enter" animate="center" exit="exit" transition={{ duration: DURATION.slow, ease: EASE_OUT }}>
                {char === ' ' ? ' ' : char}
              </motion.span>
            </AnimatePresence>
          </span>
        );
      })}
    </span>
  );
}
