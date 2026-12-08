/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useRef, useState } from 'react';
import { animate, motion, useAnimationFrame, useMotionValue, useSpring, useTransform } from 'motion/react';
import { EASE_OUT, useLessMotion } from './presets';

// Whether the element is on screen; true where the browser cannot tell.
function useSeen(box) {
  const [seen, setSeen] = useState(true);
  useEffect(() => {
    if (!box.current || typeof window === 'undefined' || !('IntersectionObserver' in window)) return undefined;
    const watch = new window.IntersectionObserver(([entry]) => setSeen(entry.isIntersecting), { rootMargin: '100px' });
    watch.observe(box.current);
    return () => watch.disconnect();
  }, [box]);
  return seen;
}

// A card held in the hand: it leans toward the pointer (or a dragging finger) and springs back when let go. It also
// hands the light's position to what it holds as --glare-x / --glare-y (percent) and its strength as --glare, so a
// foil inside can catch it. `idle` lets it sway slowly on its own while nobody touches it; `pulse` (any changing
// value) gives it a short lift, as when an answer lands on it. It rests while off screen, and stays flat with less
// motion.
export function Tilt({ children, max = 14, idle = false, pulse, className, style }) {
  const box = useRef(null);
  const reduce = useLessMotion();
  const seen = useSeen(box);
  const [held, setHeld] = useState(false);
  const x = useMotionValue(0.5);
  const y = useMotionValue(0.5);
  const sx = useSpring(x, { stiffness: 160, damping: 18 });
  const sy = useSpring(y, { stiffness: 160, damping: 18 });
  const lift = useMotionValue(1);
  const glare = useMotionValue(idle ? 0.35 : 0);
  const rotateY = useTransform(sx, [0, 1], [-max, max]);
  const rotateX = useTransform(sy, [0, 1], [max, -max]);
  const gx = useTransform(sx, (v) => `${(v * 100).toFixed(1)}%`);
  const gy = useTransform(sy, (v) => `${(v * 100).toFixed(1)}%`);

  useAnimationFrame((t) => {
    if (reduce || !idle || held || !seen) return;
    x.set(0.5 + Math.sin(t / 2600) * 0.22);
    y.set(0.5 + Math.cos(t / 3400) * 0.16);
  });

  useEffect(() => {
    if (reduce || pulse === undefined) return undefined;
    const a = animate(lift, [1, 1.045, 1], { duration: 0.6, ease: EASE_OUT });
    const b = animate(glare, [glare.get(), 0.9, idle ? 0.35 : 0], { duration: 0.9 });
    return () => { a.stop(); b.stop(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pulse]);

  if (reduce) return <div className={className} style={style}>{children}</div>;

  const follow = (event) => {
    const r = box.current.getBoundingClientRect();
    x.set(Math.min(1, Math.max(0, (event.clientX - r.left) / r.width)));
    y.set(Math.min(1, Math.max(0, (event.clientY - r.top) / r.height)));
  };
  const enter = (event) => { setHeld(true); animate(glare, 0.8, { duration: 0.3 }); follow(event); };
  const leave = () => { setHeld(false); x.set(0.5); y.set(0.5); animate(glare, idle ? 0.35 : 0, { duration: 0.5 }); };

  return (
    <motion.div ref={box} className={className} onPointerEnter={enter} onPointerMove={follow} onPointerLeave={leave} onPointerCancel={leave}
      style={{ ...style, rotateX, rotateY, scale: lift, transformPerspective: 900, '--glare-x': gx, '--glare-y': gy, '--glare': glare, touchAction: 'pan-y' }}>
      {children}
    </motion.div>
  );
}
