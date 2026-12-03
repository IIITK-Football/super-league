/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { motion } from 'motion/react';
import { DURATION, EASE_OUT, useLessMotion } from './presets';

const watchable = () => typeof window !== 'undefined' && 'IntersectionObserver' in window;

// Content rising into place the first time it is scrolled into view: a fade and a 16px rise, once. With `stagger`, its
// RevealItem children follow one another. Less motion, or a browser that cannot watch the viewport, shows it as it is.
export function Reveal({ as = 'div', delay = 0, stagger = 0, amount = 0.15, children, ...rest }) {
  const reduce = useLessMotion();
  if (reduce || !watchable()) {
    const Tag = as;
    return <Tag {...rest}>{children}</Tag>;
  }
  const Tag = motion[as] ?? motion.div;
  return (
    <Tag initial="hidden" whileInView="shown" viewport={{ once: true, amount }} {...rest}
      variants={{
        hidden: { opacity: stagger ? 1 : 0, y: stagger ? 0 : 16 },
        shown: { opacity: 1, y: 0, transition: { duration: DURATION.slow, ease: EASE_OUT, delay, staggerChildren: stagger, delayChildren: delay } },
      }}>
      {children}
    </Tag>
  );
}

// One item of a staggered Reveal.
export function RevealItem({ as = 'div', children, ...rest }) {
  const reduce = useLessMotion();
  if (reduce || !watchable()) {
    const Tag = as;
    return <Tag {...rest}>{children}</Tag>;
  }
  const Tag = motion[as] ?? motion.div;
  return (
    <Tag {...rest} variants={{ hidden: { opacity: 0, y: 16 }, shown: { opacity: 1, y: 0, transition: { duration: DURATION.slow, ease: EASE_OUT } } }}>
      {children}
    </Tag>
  );
}
