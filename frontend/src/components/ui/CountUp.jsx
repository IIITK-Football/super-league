/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useRef, useState } from 'react';
import { cn } from '../../utils/cn';

const VISIBLE_RATIO = 0.6;

// A figure that counts up the first time it is scrolled into view. Nothing moves or changes size, so it can never
// run over what is around it. A figure already in view, less motion or an older browser shows it as it is.
export function CountUp({ value, className }) {
  const box = useRef(null);
  const [counted, setCounted] = useState(null);

  useEffect(() => {
    setCounted(null);
    const canCount = Number.isInteger(value) && value >= 3;
    if (!canCount || !window.IntersectionObserver || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    const duration = value <= 10 ? 600 : 900;
    let frame = 0;
    let waiting = false;
    const watch = new window.IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!waiting && !entry.isIntersecting) {
          waiting = true;
          setCounted(0);
        }
        if (waiting && entry.intersectionRatio < VISIBLE_RATIO) continue;
        watch.disconnect();
        if (!waiting) return;
        let from = null;
        const step = (now) => {
          from ??= now;
          const t = Math.min(1, (now - from) / duration);
          setCounted(Math.round(value * (1 - (1 - t) ** 3)));
          if (t < 1) frame = requestAnimationFrame(step);
        };
        frame = requestAnimationFrame(step);
        return;
      }
    }, { threshold: VISIBLE_RATIO });
    watch.observe(box.current);
    return () => { watch.disconnect(); cancelAnimationFrame(frame); };
  }, [value]);

  return <span ref={box} className={cn('inline-block tabular-nums', className)} style={{ inlineSize: `${String(value ?? '').length}ch` }}>{counted ?? value}</span>;
}
