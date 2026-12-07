/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// One solid drop-down for choosing among a few values (a division, a season, a part of the page), after the macOS
// pop-up menu: a short list under its control, a tick on the chosen item. No wheel, no loop, no glass.
// The arrow keys, Home and End move; Enter and Space choose; typing letters jumps to the matching item; Escape, Tab and
// a tap outside close it without choosing and return focus to the control.
// options: [{ value, label, note, icon }]. With one option it is plain text.
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '../../utils/cn';
import { DURATION, EASE_OUT, useLessMotion } from './motion/presets';

const ROW = 44;
const MIN_WIDTH = 200;
const GAP = 4;
const EDGE = 8;

// Under the control, on its left edge, kept on screen; above the control only when there is no room below. The menu is
// as wide as its longest item (CSS sizes it, so a font that arrives late still fits), at least the control's width.
function place(rect, rows, width) {
  const left = Math.min(Math.max(rect.left, EDGE), window.innerWidth - width - EDGE);
  const wanted = rows * ROW + 8;
  const below = window.innerHeight - rect.bottom - GAP - EDGE;
  const above = rect.top - GAP - EDGE;
  const up = below < Math.min(wanted, 4 * ROW) && above > below;
  const maxHeight = Math.max(ROW + 8, up ? above : below);
  const top = up ? Math.max(EDGE, rect.top - GAP - Math.min(wanted, maxHeight)) : rect.bottom + GAP;
  return { top, left, maxHeight, up, minWidth: Math.max(rect.width, MIN_WIDTH) };
}

function List({ id, label, options, chosen, anchor, onChoose, onClose }) {
  const less = useLessMotion();
  const items = useRef([]);
  const panel = useRef(null);
  const typed = useRef({ text: '', at: 0 });
  const [box, setBox] = useState(() => place(anchor.getBoundingClientRect(), options.length, MIN_WIDTH));

  useLayoutEffect(() => { items.current[Math.max(0, chosen)]?.focus({ preventScroll: true }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Place it again whenever the page moves or the menu's own size changes.
  useLayoutEffect(() => {
    const follow = () => setBox(place(anchor.getBoundingClientRect(), options.length, panel.current?.offsetWidth ?? MIN_WIDTH));
    follow();
    window.addEventListener('resize', follow);
    window.addEventListener('scroll', follow, true);
    const sized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(follow);
    if (sized && panel.current) sized.observe(panel.current);
    return () => { window.removeEventListener('resize', follow); window.removeEventListener('scroll', follow, true); sized?.disconnect(); };
  }, [anchor, options.length]);

  const focusAt = (i) => items.current[(i + options.length) % options.length]?.focus();
  const onKeyDown = (event) => {
    const at = items.current.indexOf(document.activeElement);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); focusAt(at + (event.key === 'ArrowDown' ? 1 : -1)); return; }
    if (event.key === 'Home' || event.key === 'End') { event.preventDefault(); focusAt(event.key === 'Home' ? 0 : options.length - 1); return; }
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); if (at >= 0) onChoose(at); return; }
    if (event.key === 'Escape' || event.key === 'Tab') { event.preventDefault(); onClose(); return; }
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      // Letters typed within a moment of each other spell one prefix; the same letter again moves to the next match.
      const now = Date.now();
      const text = now - typed.current.at < 600 ? typed.current.text + event.key.toLowerCase() : event.key.toLowerCase();
      typed.current = { text, at: now };
      const same = text.split('').every((c) => c === text[0]);
      const prefix = same ? text[0] : text;
      const from = same ? at + 1 : Math.max(at, 0);
      for (let n = 0; n < options.length; n += 1) {
        const i = (from + n) % options.length;
        if (String(options[i].label).toLowerCase().startsWith(prefix)) { focusAt(i); break; }
      }
    }
  };

  return createPortal(
    <div className="sl-root fixed inset-0 z-(--z-chrome)" data-testid="menu-backdrop"
      onPointerDown={(event) => { if (event.target === event.currentTarget) { event.preventDefault(); onClose(); } }}>
      <motion.div ref={panel} initial={less ? false : { opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: less ? 0 : DURATION.fast, ease: EASE_OUT }}
        style={{ top: box.top, left: box.left, width: 'max-content', minWidth: box.minWidth, maxWidth: `calc(100vw - ${2 * EDGE}px)`, maxHeight: box.maxHeight, transformOrigin: box.up ? 'bottom left' : 'top left' }}
        className="absolute overflow-y-auto overscroll-contain rounded-card border border-rule bg-surface-sheet py-1">
        <ul id={id} role="menu" aria-label={label} onKeyDown={onKeyDown} className="m-0 list-none p-0">
          {options.map((option, i) => (
            <li key={option.value} role="none">
              <button ref={(el) => { items.current[i] = el; }} type="button" role="menuitemradio" aria-checked={i === chosen}
                tabIndex={-1} onClick={() => onChoose(i)} style={{ minHeight: ROW }}
                className="flex w-full items-center gap-3 px-3 text-left text-base text-fg outline-none hover:bg-surface-row-hover focus-visible:bg-surface-row-hover focus:bg-surface-row-hover">
                <span aria-hidden="true" className="grid w-4 shrink-0 place-items-center text-accent">
                  {i === chosen && <Check className="size-4" strokeWidth={2.5} />}
                </span>
                {option.icon}
                <span className="min-w-0 flex-1 truncate font-semibold">{option.label}</span>
                {option.note && <span className="shrink-0 text-note text-fg-secondary">{option.note}</span>}
              </button>
            </li>
          ))}
        </ul>
      </motion.div>
    </div>,
    document.body,
  );
}

export function Menu({ label, options, value, onChange, tone = 'page', className, iconOnButton = true }) {
  const id = useId().replace(/:/g, '');
  const button = useRef(null);
  const [open, setOpen] = useState(false);
  const at = options.findIndex((o) => o.value === value);
  const current = options[at];
  const onChrome = tone === 'chrome';
  if (!current) return null;
  const face = (
    <>
      {iconOnButton && current.icon}
      <span className="min-w-0 truncate font-semibold">{current.label}</span>
    </>
  );
  if (options.length === 1) {
    return (
      <span aria-label={`${label}: ${current.label}`}
        className={cn('flex min-h-target min-w-0 items-center gap-2 px-3 text-base', onChrome ? 'text-fg-on-chrome' : 'text-fg', className)}>
        {face}
      </span>
    );
  }
  const close = () => { setOpen(false); button.current?.focus({ preventScroll: true }); };
  const choose = (i) => { close(); if (i !== at) onChange(options[i].value); };
  return (
    <>
      <button ref={button} type="button" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined}
        aria-label={`${label}: ${current.label}`} onClick={() => setOpen((was) => !was)}
        onKeyDown={(event) => { if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); setOpen(true); } }}
        className={cn('flex min-h-target min-w-0 items-center gap-2 px-3 text-left text-base',
          onChrome ? 'bg-surface-chrome text-fg-on-chrome hover:bg-surface-chrome-hover' : 'rounded-input text-fg hover:bg-surface-row-hover', className)}>
        {face}
        <ChevronDown aria-hidden="true" className={cn('size-4 shrink-0 transition-transform duration-(--duration-fast)', open && 'rotate-180')} />
      </button>
      {open && <List id={id} label={label} options={options} chosen={at} anchor={button.current} onChoose={choose} onClose={close} />}
    </>
  );
}
