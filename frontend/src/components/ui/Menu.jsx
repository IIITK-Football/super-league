/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// One drop-down for choosing among a few values (a division, a season, a part of the page), after the native macOS
// pop-up button and Radix's item-aligned select: the control itself becomes the list. The chosen item stays exactly
// where the control was, its chevron turning into a tick; the other items unfold above and below it, and the list folds
// back into the control when it closes. Nothing is shown twice and nothing detaches. A soft highlight glides to the
// item under the pointer or the keys. Opened or closed from the keyboard, or with less motion asked for, it does not
// animate. No wheel, no loop, no glass.
// The arrow keys, Home and End move; Enter and Space choose; typing letters jumps to the matching item; Escape, Tab and
// a tap outside close it without choosing and return focus to the control.
// options: [{ value, label, note, icon }]. With one option it is plain text.
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '../../utils/cn';
import { DURATION, EASE_OUT_CSS, reducedMotion as reducedMotionNow, useLessMotion } from './motion/presets';

const ROW = 44; // the control's height too, so the chosen row sits exactly on it
const GAP = 2; // between rows
const PAD = 6; // inside the list, all round
const MIN_WIDTH = 160;
const MATCH_UP_TO = 320; // a wide control (the bar's division) keeps a list sized to its items, not to the control
const EDGE = 8;
const OPEN_MS = DURATION.open * 1000;
export const CLOSE_MS = DURATION.close * 1000;
const EASE = EASE_OUT_CSS;

// The chosen row over the control; the list moved only as far as it must to stay on screen. The list is as wide as its
// longest item (CSS sizes it, so a font that arrives late still fits), at least the control's width.
function place(rect, rows, chosen, measuredWidth) {
  const viewport = window.visualViewport;
  const edgeTop = (viewport?.offsetTop ?? 0) + EDGE;
  const edgeLeft = (viewport?.offsetLeft ?? 0) + EDGE;
  const maxWidth = Math.max(0, (viewport?.width ?? window.innerWidth) - 2 * EDGE);
  const maxHeight = Math.max(0, (viewport?.height ?? window.innerHeight) - 2 * EDGE);
  const minWidth = Math.min(maxWidth, Math.max(Math.min(rect.width, MATCH_UP_TO), MIN_WIDTH) + 2 * PAD + 2);
  const width = Math.min(maxWidth, Math.max(minWidth, measuredWidth));
  const contentHeight = rows * ROW + (rows - 1) * GAP + 2 * PAD + 2;
  const rowTop = 1 + PAD + Math.max(chosen, 0) * (ROW + GAP);
  const anchorTop = rect.top + (rect.height - ROW) / 2;
  const edgeBottom = edgeTop + maxHeight;
  const align = contentHeight > maxHeight && anchorTop >= edgeTop && anchorTop + ROW <= edgeBottom;
  const height = align
    ? Math.min(maxHeight, anchorTop - edgeTop + contentHeight - rowTop, edgeBottom - anchorTop + rowTop)
    : Math.min(contentHeight, maxHeight);
  const top = Math.min(Math.max(anchorTop - rowTop, edgeTop), edgeBottom - height);
  // An overflowing list scrolls inside the viewport so its chosen row can still line up with the control.
  const scrollTop = Math.min(Math.max(top + rowTop - anchorTop, 0), contentHeight - height);
  const wantTop = anchorTop - rowTop + scrollTop;
  const wantLeft = rect.left - PAD - 1;
  const left = Math.min(Math.max(wantLeft, edgeLeft), edgeLeft + maxWidth - width);
  return {
    top, left, height, minWidth, maxWidth, scrollTop,
    shift: { x: wantLeft - left, y: wantTop - top },
    // Where the control sits inside the list before it slides: the list starts clipped to it and opens out from there.
    from: { top: rect.top - wantTop, left: rect.left - wantLeft, width: rect.width, height: rect.height },
  };
}

function List({ id, label, options, chosen, anchor, chrome, animate, leaving, onChoose, onClose, optionClassName }) {
  const less = useLessMotion();
  const still = less || !animate;
  const items = useRef([]);
  const panel = useRef(null);
  const typed = useRef({ text: '', at: 0 });
  const [box, setBox] = useState(() => place(anchor.getBoundingClientRect(), options.length, chosen, MIN_WIDTH));
  const [grown, setGrown] = useState(still);
  const [lit, setLit] = useState(Math.max(chosen, 0));

  useLayoutEffect(() => { if (!leaving) items.current[Math.max(0, chosen)]?.focus({ preventScroll: true }); }, [leaving]); // eslint-disable-line react-hooks/exhaustive-deps
  // Start as the control, then grow on the next frame (the change of clip is the motion); fold back when leaving.
  useEffect(() => {
    if (leaving) { setGrown(false); return undefined; }
    if (still) { setGrown(true); return undefined; }
    const frame = requestAnimationFrame(() => setGrown(true));
    return () => cancelAnimationFrame(frame);
  }, [leaving, still]);
  // Place it again whenever the page moves or the list's own size changes.
  useLayoutEffect(() => {
    const viewport = window.visualViewport;
    const follow = () => setBox(place(anchor.getBoundingClientRect(), options.length, chosen, panel.current?.offsetWidth ?? MIN_WIDTH));
    const followPageScroll = (event) => {
      if (!(event.target instanceof Node) || !panel.current?.contains(event.target)) follow();
    };
    follow();
    window.addEventListener('resize', follow);
    window.addEventListener('scroll', followPageScroll, true);
    viewport?.addEventListener('resize', follow);
    viewport?.addEventListener('scroll', follow);
    const sized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(follow);
    if (sized && panel.current) sized.observe(panel.current);
    return () => {
      window.removeEventListener('resize', follow);
      window.removeEventListener('scroll', followPageScroll, true);
      viewport?.removeEventListener('resize', follow);
      viewport?.removeEventListener('scroll', follow);
      sized?.disconnect();
    };
  }, [anchor, options.length, chosen]);
  useLayoutEffect(() => { panel.current.scrollTop = box.scrollTop; }, [box.scrollTop, chosen, leaving]);

  const focusAt = (i) => { const n = (i + options.length) % options.length; items.current[n]?.focus(); setLit(n); };
  const onKeyDown = (event) => {
    const at = items.current.indexOf(document.activeElement);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); focusAt(at + (event.key === 'ArrowDown' ? 1 : -1)); return; }
    if (event.key === 'Home' || event.key === 'End') { event.preventDefault(); focusAt(event.key === 'Home' ? 0 : options.length - 1); return; }
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); if (at >= 0) onChoose(at, true); return; }
    if (event.key === 'Escape' || event.key === 'Tab') { event.preventDefault(); onClose(true); return; }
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

  const { from } = box;
  const shut = `inset(${from.top}px calc(100% - ${from.left + from.width}px) calc(100% - ${from.top + from.height}px) ${from.left}px round ${chrome ? 0 : from.height / 2}px)`;
  const ms = leaving ? CLOSE_MS : OPEN_MS;
  const motionOn = !still;

  return createPortal(
    <div className="sl-root fixed inset-0 z-(--z-chrome)" data-testid={leaving ? undefined : 'menu-backdrop'}
      style={leaving ? { pointerEvents: 'none' } : undefined}
      onPointerDown={(event) => { if (event.target === event.currentTarget) { event.preventDefault(); onClose(); } }}>
      <div ref={panel} inert={leaving}
        style={{
          top: box.top, left: box.left, width: 'max-content', minWidth: box.minWidth, maxWidth: box.maxWidth, maxHeight: box.height,
          clipPath: grown ? `inset(0px 0px 0px 0px round ${chrome ? 6 : 16}px)` : shut,
          transform: grown ? 'none' : `translate(${box.shift.x}px, ${box.shift.y}px)`,
          transition: motionOn ? `clip-path ${ms}ms ${EASE}, transform ${ms}ms ${EASE}, box-shadow ${ms}ms linear` : 'none',
        }}
        className={cn('absolute overflow-y-auto overscroll-contain border',
          chrome ? 'rounded-card border-chrome-rule bg-surface-chrome text-fg-on-chrome' : 'rounded-[16px] border-rule bg-surface-card text-fg',
          grown ? 'shadow-(--elevation-3)' : 'shadow-none')}>
        <ul id={leaving ? undefined : id} role={leaving ? undefined : 'menu'} aria-label={leaving ? undefined : label} onKeyDown={onKeyDown}
          className="relative m-0 grid list-none" style={{ gap: GAP, padding: PAD }}>
          {options.map((option, i) => {
            const on = i === chosen;
            // The others unfold outward from the chosen row, nearest first.
            const away = i - Math.max(chosen, 0);
            const delay = Math.min(Math.abs(away), 4) * 30;
            const hidden = motionOn && !grown && !on;
            return (
              <li key={option.value} role={leaving ? undefined : 'none'} className="relative">
                {lit === i && (
                  <motion.span layoutId={`${id}-lit`} aria-hidden="true" transition={motionOn ? { type: 'spring', stiffness: 520, damping: 42 } : { duration: 0 }}
                    className={cn('absolute inset-0 rounded-[10px]', chrome ? 'bg-surface-chrome-hover' : 'bg-surface-row-hover')} />
                )}
                <button ref={(el) => { items.current[i] = el; }} type="button" role={leaving ? undefined : 'menuitemradio'} aria-checked={leaving ? undefined : on}
                  tabIndex={-1} onClick={() => onChoose(i)} onPointerEnter={() => setLit(i)} onFocus={() => setLit(i)}
                  style={{
                    minHeight: ROW,
                    opacity: hidden ? 0 : 1,
                    filter: hidden ? 'blur(2px)' : 'blur(0px)',
                    transform: hidden ? `translateY(${Math.sign(away) * -6}px)` : 'none',
                    transition: motionOn ? `opacity ${leaving ? 90 : 200}ms ${EASE} ${leaving ? 0 : 30 + delay}ms, filter 200ms ${EASE} ${leaving ? 0 : 30 + delay}ms, transform ${OPEN_MS}ms ${EASE} ${leaving ? 0 : delay}ms` : 'none',
                  }}
                  className={cn('relative flex w-full items-center gap-2 bg-transparent text-left text-base outline-none',
                    chrome ? 'px-3' : 'pl-[calc(1rem-1px)] pr-3',
                    on ? (chrome ? 'font-bold' : 'text-accent') : '')}>
                  {option.icon}
                  <span className={cn('min-w-0 flex-1 truncate font-semibold', optionClassName)}>{option.label}</span>
                  {/* The note and the tick arrive once the list is open, so the control's shape holds only its label. */}
                  {option.note && <span style={{ opacity: grown ? 1 : 0, transition: motionOn ? `opacity 160ms ${EASE} ${grown ? 80 : 0}ms` : 'none' }}
                    className={cn('shrink-0 pl-3 text-note', chrome ? 'text-fg-on-chrome/70' : 'text-fg-secondary')}>{option.note}</span>}
                  <span aria-hidden="true" style={{ opacity: grown ? 1 : 0, filter: grown ? 'blur(0px)' : 'blur(2px)', transition: motionOn ? `opacity 160ms ${EASE} ${grown ? 80 : 0}ms, filter 160ms ${EASE}` : 'none' }}
                    className="relative grid size-4 shrink-0 place-items-center">
                    {on && <Check className="size-4" strokeWidth={2.5} />}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>,
    document.body,
  );
}

export function Menu({ label, options, value, onChange, tone = 'page', className, iconOnButton = true, placeholder, disabled = false, invalid = false, describedBy, onBlur, required = false, arrowBeside = false, optionClassName }) {
  const id = useId().replace(/:/g, '');
  const button = useRef(null);
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [animate, setAnimate] = useState(true); // opened with the pointer: animate; from the keyboard: not
  const timer = useRef(0);
  const restoreFocus = useRef(false);
  useEffect(() => () => clearTimeout(timer.current), []);
  useLayoutEffect(() => {
    if (open || leaving || !restoreFocus.current) return;
    restoreFocus.current = false;
    if (document.activeElement === document.body) button.current?.focus({ preventScroll: true });
  }, [open, leaving]);
  const at = options.findIndex((o) => o.value === value);
  const current = options[at];
  const onChrome = tone === 'chrome';
  if (!current && !placeholder) return null;
  const face = (
    <>
      {iconOnButton && current?.icon}
      <span className={cn('min-w-0 truncate font-semibold', !current && 'text-fg-secondary')}>{current?.label ?? placeholder}</span>
    </>
  );
  if (options.length === 1 && current && !disabled) {
    return (
      <span aria-label={`${label}: ${current.label}`}
        className={cn('flex min-h-target min-w-0 items-center gap-2 px-3 text-base', onChrome ? 'text-fg-on-chrome' : 'text-fg', className)}>
        {face}
      </span>
    );
  }
  // Closing folds the list back into the control (only when it opened with motion); the menu is gone at once for
  // assistive technology and the keys, and its folding copy takes no input.
  const close = (byKey = false) => {
    restoreFocus.current = true;
    setOpen(false);
    onBlur?.();
    if (byKey || !animate || reducedMotionNow()) return;
    setLeaving(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setLeaving(false), CLOSE_MS);
  };
  const choose = (i, byKey) => { close(byKey); if (i !== at) onChange(options[i].value); };
  const openWith = (byKey) => { clearTimeout(timer.current); setLeaving(false); setAnimate(!byKey); setOpen(true); };
  return (
    <>
      <button ref={button} type="button" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined}
        aria-label={current ? `${label}: ${current.label}` : label} disabled={disabled} aria-required={required || undefined} aria-invalid={invalid || undefined} aria-describedby={describedBy}
        onClick={(event) => (open ? close() : openWith(event.detail === 0))}
        onKeyDown={(event) => { if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); openWith(true); } }}
        className={cn('flex min-h-target min-w-0 items-center gap-2 text-left text-base transition-colors duration-(--duration-hover)',
          onChrome ? 'bg-surface-chrome px-3 text-fg-on-chrome hover:bg-surface-chrome-hover'
            : 'rounded-pill border border-rule bg-surface-card px-4 text-fg hover:border-fg-secondary hover:bg-surface-row-hover',
          disabled && 'cursor-not-allowed opacity-55',
          invalid && 'border-danger',
          (open || leaving) && 'invisible', // the list is the control while it is open
          className)}>
        {face}
        <ChevronDown aria-hidden="true" className={cn(!arrowBeside && 'ml-auto', 'size-4 shrink-0', onChrome ? 'text-fg-on-chrome/70' : 'text-fg-secondary')} />
      </button>
      {(open || leaving) && (
        <List id={id} label={label} options={options} chosen={at} anchor={button.current} chrome={onChrome} optionClassName={optionClassName}
          animate={animate} leaving={!open} onChoose={choose} onClose={close} />
      )}
    </>
  );
}
