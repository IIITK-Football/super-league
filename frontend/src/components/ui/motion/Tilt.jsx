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
// How far the phone must lean (degrees) for the card to lean all the way: small, so ordinary hand movement shows.
const LEAN_DEGREES = 8;
const hasMotionSensor = () => typeof window !== 'undefined' && 'DeviceOrientationEvent' in window
  && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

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
  const gx = useTransform(sx, (v) => `${(v * 100).toFixed(1)}%`);
  const gy = useTransform(sy, (v) => `${(v * 100).toFixed(1)}%`);

  useAnimationFrame((t) => {
    if (reduce || !idle || held || !seen) return;
    x.set(0.5 + Math.sin(t / 2600) * 0.22);
    y.set(0.5 + Math.cos(t / 3400) * 0.16);
  });

  // On a phone the card also follows how the phone is held: the first reading counts as level, and leaning it either way
  // from there leans the card. A finger on the card takes over. iOS asks permission from a tap (see `allowMotion`).
  const [sensing, setSensing] = useState(false);
  // A phone's tilt is a slow, small movement, so the card turns about two and a half times as far sideways as it does for a pointer.
  const reach = sensing ? max * 2.5 : max;
  const rotateY = useTransform(sx, [0, 1], [-reach, reach]);
  const up = sensing ? reach / 2 : reach; // on a phone, up and down turns half as far as side to side
  const rotateX = useTransform(sy, [0, 1], [up, -up]);
  useEffect(() => {
    if (reduce || !seen || !hasMotionSensor()) return undefined;
    setSensing(true); // where permission is needed (iOS) nothing arrives until a tap grants it, which does no harm
    return undefined;
  }, [reduce, seen]);
  useEffect(() => {
    if (!sensing || reduce || !seen) return undefined;
    let level = null;
    const lean = (event) => {
      if (held || event.gamma == null || event.beta == null) return;
      if (!level) level = { gamma: event.gamma, beta: event.beta };
      const part = (now, was) => Math.min(1, Math.max(0, 0.5 + (now - was) / (2 * LEAN_DEGREES)));
      x.set(part(event.gamma, level.gamma));
      y.set(part(event.beta, level.beta));
      glare.set(0.55);
    };
    window.addEventListener('deviceorientation', lean);
    return () => window.removeEventListener('deviceorientation', lean);
  }, [sensing, reduce, seen, held, x, y, glare]);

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
  // iOS only gives motion after a tap that asks for it; elsewhere it is already on.
  const allowMotion = () => {
    const ask = window.DeviceOrientationEvent?.requestPermission;
    if (sensing || typeof ask !== 'function' || !hasMotionSensor()) return;
    ask.call(window.DeviceOrientationEvent).then((answer) => { if (answer === 'granted') setSensing(true); }).catch(() => {});
  };
  const enter = (event) => { setHeld(true); animate(glare, 0.8, { duration: 0.3 }); follow(event); };
  const leave = () => { setHeld(false); x.set(0.5); y.set(0.5); animate(glare, idle ? 0.35 : 0, { duration: 0.5 }); };

  return (
    <motion.div ref={box} className={className} onPointerDown={allowMotion} onPointerEnter={enter} onPointerMove={follow} onPointerLeave={leave} onPointerCancel={leave}
      style={{ ...style, rotateX, rotateY, scale: lift, transformPerspective: sensing ? 600 : 900, '--glare-x': gx, '--glare-y': gy, '--glare': glare, touchAction: 'pan-y' }}>
      {children}
    </motion.div>
  );
}
