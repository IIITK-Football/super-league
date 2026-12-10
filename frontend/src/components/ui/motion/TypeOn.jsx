/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { motion } from 'motion/react';
import { DURATION, EASE_OUT, useLessMotion } from './presets';

// Text whose letters arrive one after another. Letters already shown stay put, so typing only animates what is new.
// `stagger` spaces the letters on first appearance (seconds); `appear` false shows the first text at once.
export function TypeOn({ text, className, stagger = 0.03, delay = 0, appear = true }) {
  const reduce = useLessMotion();
  const value = String(text ?? '');
  if (reduce) return <span className={className}>{value}</span>;
  return (
    <span className={className} aria-label={value}>
      {[...value].map((char, i) => (
        <motion.span key={`${i}-${char}`} aria-hidden="true" style={{ display: 'inline-block', whiteSpace: 'pre' }}
          initial={appear ? { opacity: 0, y: '0.45em', filter: 'blur(4px)' } : false}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          transition={{ duration: DURATION.slow, ease: EASE_OUT, delay: delay + i * stagger }}>
          {char}
        </motion.span>
      ))}
    </span>
  );
}
