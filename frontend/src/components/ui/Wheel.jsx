/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// A picker wheel, after the iOS drum. At rest it is one line: the chosen value, with its neighbours faded and tilted
// above and below as the sign that there are more. At rest it never takes the page's scroll, so a thumb scrolling the
// page cannot turn it by accident. A tap opens the drum in place, anchored to the control (no sheet, no new page, no
// dimmed page): turn it, then tap a row, tap anywhere outside or press Enter to choose; Escape keeps the old value.
// On the closed control the arrow keys step straight to the neighbour.
// options: [{ value, label, note }]. With one option it is plain text.
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { cn } from '../../utils/cn';
import { DURATION, EASE_OUT, useLessMotion } from './motion/presets';

const ROW = 44;
const SHOWN = 5;
// Rows fade out away from the chosen band, wherever the band sits in the drum.
const mask = (band, height) => {
  const from = Math.max(0, band - ROW), to = Math.min(height, band + 2 * ROW);
  const image = `linear-gradient(to bottom, ${from ? 'transparent' : '#000'} 0, #000 ${from}px, #000 ${to}px, ${to < height ? 'transparent' : '#000'} ${height}px)`;
  return { maskImage: image, WebkitMaskImage: image };
};

// Where the open drum goes: its chosen row exactly over the control, so the value stays where it was and the other
// choices appear around it; when that would leave the screen (the bar at the top), it hangs just below the control.
function place(rect, band, height) {
  const width = Math.min(Math.max(rect.width, 240), window.innerWidth - 16);
  const left = Math.min(Math.max(rect.left, 8), window.innerWidth - width - 8);
  let top = rect.top + rect.height / 2 - band - ROW / 2;
  if (top < 8 || top + height > window.innerHeight - 8) top = rect.bottom + 4;
  top = Math.max(8, Math.min(top, window.innerHeight - height - 8));
  return { top, left, width };
}

function Drum({ id, label, options, start, anchor, onChoose, onCancel }) {
  const less = useLessMotion();
  const list = useRef(null);
  const settle = useRef(0);
  const [at, setAt] = useState(start);
  // As many rows as there are choices, up to five; the chosen band as high as the choices above it allow (at most the
  // middle), so the first choice opens at the top instead of under empty rows.
  const height = Math.min(SHOWN, options.length) * ROW;
  const [band] = useState(() => Math.min(start, Math.floor((SHOWN - 1) / 2), options.length - 1) * ROW);
  const [box, setBox] = useState(() => place(anchor.getBoundingClientRect(), band, height));

  // Tilt and fade each row by its distance from the middle, as the drum turns.
  const shape = useCallback(() => {
    const el = list.current;
    if (!el) return;
    el.querySelectorAll('[role=option]').forEach((row, i) => {
      const d = i - el.scrollTop / ROW;
      row.style.opacity = String(Math.max(0.25, 1 - Math.abs(d) * 0.3));
      row.style.transform = less ? '' : `rotateX(${Math.max(-60, Math.min(60, -d * 20))}deg)`;
    });
  }, [less]);
  useEffect(() => () => clearTimeout(settle.current), []);

  useLayoutEffect(() => {
    list.current.scrollTop = start * ROW;
    shape();
    list.current.focus({ preventScroll: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const follow = () => setBox(place(anchor.getBoundingClientRect(), band, height));
    window.addEventListener('resize', follow);
    window.addEventListener('scroll', follow, true);
    return () => { window.removeEventListener('resize', follow); window.removeEventListener('scroll', follow, true); };
  }, [anchor, band, height]);

  const onScroll = () => {
    requestAnimationFrame(shape);
    clearTimeout(settle.current);
    // WebKit has no scrollend: the drum has settled once it has not moved for a moment.
    settle.current = setTimeout(() => {
      const el = list.current;
      if (el) setAt(Math.max(0, Math.min(options.length - 1, Math.round(el.scrollTop / ROW))));
    }, 120);
  };
  const turnTo = (i) => {
    const to = Math.max(0, Math.min(options.length - 1, i));
    setAt(to);
    const el = list.current;
    if (el.scrollTo) el.scrollTo({ top: to * ROW, behavior: less ? 'auto' : 'smooth' });
    else el.scrollTop = to * ROW;
    shape();
  };
  const onKeyDown = (event) => {
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: SHOWN - 1, PageUp: 1 - SHOWN }[event.key];
    if (step) { event.preventDefault(); turnTo(at + step); return; }
    if (event.key === 'Home' || event.key === 'End') { event.preventDefault(); turnTo(event.key === 'Home' ? 0 : options.length - 1); return; }
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onChoose(at); return; }
    if (event.key === 'Escape') { event.preventDefault(); onCancel(); return; }
    if (event.key === 'Tab') onChoose(at);
  };

  return createPortal(
    <div className="sl-root fixed inset-0 z-(--z-chrome)" onPointerDown={(event) => { if (event.target === event.currentTarget) onChoose(at); }}>
      <motion.div initial={less ? false : { opacity: 0, scaleY: 0.92 }} animate={{ opacity: 1, scaleY: 1 }}
        transition={{ duration: DURATION.fast, ease: EASE_OUT }}
        style={{ top: box.top, left: box.left, width: box.width, height, transformOrigin: `50% ${band + ROW / 2}px` }}
        className="absolute overflow-hidden rounded-card border border-rule bg-surface-sheet">
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-2 border-y border-accent" style={{ top: band, height: ROW }} />
        <ul ref={list} id={id} role="listbox" tabIndex={0} aria-label={label} aria-activedescendant={`${id}-${at}`}
          onScroll={onScroll} onKeyDown={onKeyDown}
          style={{ paddingTop: band, paddingBottom: height - band - ROW, scrollPaddingTop: band, perspective: 400, ...mask(band, height) }}
          className="m-0 h-full list-none snap-y snap-mandatory overflow-y-auto overscroll-contain p-0 outline-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {options.map((option, i) => (
            <li key={option.value} id={`${id}-${i}`} role="option" aria-selected={i === at}
              onClick={() => onChoose(i)}
              style={{ height: ROW }}
              className={cn('flex cursor-pointer snap-start items-center justify-center gap-2 px-4 text-center [backface-visibility:hidden]',
                i === at ? 'text-fg' : 'text-fg-secondary')}>
              <span className="min-w-0 truncate text-base font-semibold">{option.label}</span>
              {option.note && <span className="shrink-0 text-note font-bold uppercase text-accent">{option.note}</span>}
            </li>
          ))}
        </ul>
      </motion.div>
    </div>,
    document.body,
  );
}

export function Wheel({ label, options, value, onChange, tone = 'page', className }) {
  const id = useId().replace(/:/g, '');
  const button = useRef(null);
  const [open, setOpen] = useState(false);
  const at = Math.max(0, options.findIndex((o) => o.value === value));
  const current = options[at];
  const onChrome = tone === 'chrome';
  if (!current) return null;
  if (options.length === 1) {
    return <span aria-label={`${label}: ${current.label}`} className={cn('flex min-w-0 items-center truncate px-3 text-base font-semibold', onChrome ? 'text-fg-on-chrome' : 'text-fg', className)}>{current.label}</span>;
  }
  const choose = (i) => {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
    if (i !== at) onChange(options[i].value);
  };
  const onKeyDown = (event) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const to = at + step;
    if (to >= 0 && to < options.length) onChange(options[to].value);
  };
  // As wide as its text, so the tilt stays a slight lean even when the control spans the bar.
  const peek = 'pointer-events-none block w-fit max-w-full truncate text-note leading-none opacity-55';
  return (
    <>
      <button ref={button} type="button" aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? id : undefined}
        aria-label={`${label}: ${current.label}`} onClick={() => setOpen(true)} onKeyDown={onKeyDown}
        className={cn('relative grid min-h-[52px] min-w-0 content-center overflow-hidden px-3 text-left [touch-action:pan-y]',
          onChrome ? 'bg-surface-chrome text-fg-on-chrome hover:bg-surface-chrome-hover' : 'rounded-input text-fg hover:bg-surface-row-hover', className)}>
        <span aria-hidden="true" className={cn(peek, '[transform:perspective(120px)_rotateX(25deg)] origin-bottom')}>{options[at - 1]?.label ?? ' '}</span>
        <span className="block truncate py-0.5 text-base font-semibold leading-tight">
          {current.label}{current.note && <span className="ml-2 text-note font-bold uppercase text-accent">{current.note}</span>}
        </span>
        <span aria-hidden="true" className={cn(peek, '[transform:perspective(120px)_rotateX(-25deg)] origin-top')}>{options[at + 1]?.label ?? ' '}</span>
      </button>
      {open && <Drum id={id} label={label} options={options} start={at} anchor={button.current}
        onChoose={choose} onCancel={() => { setOpen(false); button.current?.focus({ preventScroll: true }); }} />}
    </>
  );
}
