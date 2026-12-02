/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useRef, useState } from 'react';

const LENGTH = 900;

// A figure that counts up the first time it is scrolled into view. Nothing moves or changes size, so it can never
// run over what is around it. A figure already in view, less motion or an older browser shows it as it is.
export function CountUp({ value, className }) {
  const box = useRef(null);
  const [counted, setCounted] = useState(null);

  useEffect(() => {
    setCounted(null);
    const whole = Number.isInteger(value) && value > 0;
    if (!whole || !window.IntersectionObserver || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    let frame = 0;
    let waiting = false;
    const watch = new window.IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) { waiting = true; setCounted(0); return; }
      watch.disconnect();
      if (!waiting) return;
      let from = null;
      const step = (now) => {
        from ??= now;
        const t = Math.min(1, (now - from) / LENGTH);
        setCounted(Math.round(value * (1 - (1 - t) ** 3)));
        if (t < 1) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    }, { threshold: 0.6 });
    watch.observe(box.current);
    return () => { watch.disconnect(); cancelAnimationFrame(frame); };
  }, [value]);

  return <span ref={box} className={className}>{counted ?? value}</span>;
}
