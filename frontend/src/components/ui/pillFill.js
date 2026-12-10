import { useLayoutEffect, useRef } from 'react';
import { PILL_SPRING } from './motion/presets';

const FADE = { duration: 0.12, ease: 'easeOut' };

// How a pill row's fill moves to the newly chosen pill. Along one row it slides; when the pills have wrapped and the new
// one is on another row, sliding would cut diagonally across the others, so the fill fades in where it lands instead.
// list: a ref to the element holding pills marked data-key; selected: the chosen key (or null).
export function usePillFill(list, selected) {
  const tops = useRef({});
  const last = useRef(selected);
  const generation = useRef(0);
  const before = tops.current[last.current];
  const now = tops.current[selected];
  const jumps = last.current !== selected && before !== undefined && now !== undefined && before !== now;
  if (jumps) generation.current += 1;
  useLayoutEffect(() => {
    const pills = list.current ? [...list.current.querySelectorAll('[data-key]')] : [];
    tops.current = Object.fromEntries(pills.map((pill) => [pill.dataset.key, pill.offsetTop]));
    last.current = selected;
  });
  return jumps
    ? { layoutId: `fill-${generation.current}`, initial: { opacity: 0 }, animate: { opacity: 1 }, transition: FADE }
    : { layoutId: `fill-${generation.current}`, initial: false, animate: { opacity: 1 }, transition: PILL_SPRING };
}
