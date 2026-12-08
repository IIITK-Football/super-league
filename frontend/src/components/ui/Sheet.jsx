/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { cn } from '../../utils/cn';
import { DURATION, reducedMotion } from './motion/presets';

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea,[tabindex]:not([tabindex="-1"])';
const CLOSE_MS = DURATION.close * 1000;

// Whether the visitor last used the keyboard: a sheet opened or closed from the keyboard appears and goes at once.
let fromKeyboard = false;
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', () => { fromKeyboard = true; }, true);
  window.addEventListener('pointerdown', () => { fromKeyboard = false; }, true);
}
const moves = () => !fromKeyboard && !reducedMotion();

// One panel over the page, anchored right from tablet width. On phones it is full screen, or with `underBar` it opens
// under the site's bar, whose menu cell (now an X) closes it. It fades in with a small drop (from tablet width it
// slides in from the right) and fades out a little faster. Focus moves in, stays in, and returns to the opener; Escape
// and the backdrop close it. The page behind does not scroll.
export function Sheet({ id, label, open, onClose, underBar = false, children, className }) {
  const panel = useRef(null);
  const close = useRef(onClose);
  const [leaving, setLeaving] = useState(false);
  const [shown, setShown] = useState(false);
  const [barBottom, setBarBottom] = useState(null);
  const wasOpen = useRef(open);
  useEffect(() => { close.current = onClose; }, [onClose]);

  // Enter: drawn closed for one frame, then open, so the change is seen. Leave: kept a moment while it fades.
  useEffect(() => {
    const was = wasOpen.current;
    wasOpen.current = open;
    if (open) {
      setLeaving(false);
      // Under the bar means under wherever the bar is now (a band may sit above it), measured as it opens.
      if (underBar) setBarBottom(document.querySelector('[data-chrome-bar]')?.getBoundingClientRect().bottom ?? null);
      if (!moves()) { setShown(true); return undefined; }
      const frame = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
      return () => cancelAnimationFrame(frame);
    }
    setShown(false);
    if (!was || !moves()) return undefined;
    setLeaving(true);
    const timer = setTimeout(() => setLeaving(false), CLOSE_MS);
    return () => clearTimeout(timer);
  }, [open, underBar]);

  useEffect(() => {
    if (!open) return undefined;
    const opener = document.activeElement;
    const overflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    const items = () => [...panel.current.querySelectorAll(FOCUSABLE)];
    (items().find((el) => !el.dataset.sheetClose) ?? items()[0])?.focus({ preventScroll: true });
    const onKey = (event) => {
      if (event.key === 'Escape') close.current();
      if (event.key !== 'Tab') return;
      const all = items();
      const edge = event.shiftKey ? all[0] : all.at(-1);
      if (document.activeElement !== edge && panel.current.contains(document.activeElement)) return;
      event.preventDefault();
      (event.shiftKey ? all.at(-1) : all[0])?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.documentElement.style.overflow = overflow;
      opener?.focus?.({ preventScroll: true });
    };
  }, [open]);

  if (!open && !leaving) return null;
  const state = open && shown ? 'open' : 'closed';
  const speed = { transitionDuration: `${open ? DURATION.open * 1000 : CLOSE_MS}ms` };
  return createPortal(
    <div data-state={state} inert={open ? undefined : true}
      style={underBar ? { '--sheet-top': barBottom != null ? `${Math.max(0, Math.round(barBottom))}px` : 'calc(56px + env(safe-area-inset-top))' } : undefined}
      className={cn('sl-root fixed inset-x-0 bottom-0 flex justify-end',
        underBar ? 'top-(--sheet-top) z-(--z-sheet) sm:top-0 sm:z-(--z-chrome)' : 'top-0 z-(--z-chrome)')}>
      <div aria-hidden="true" data-testid={open ? 'sheet-backdrop' : undefined} style={speed}
        className="absolute inset-0 bg-black/60 transition-opacity ease-(--ease-out) in-data-[state=closed]:opacity-0" onClick={onClose} />
      <div ref={panel} id={open ? id : undefined} role={open ? 'dialog' : undefined} aria-modal={open ? 'true' : undefined} aria-label={open ? label : undefined} style={speed}
        className={cn('relative flex h-full w-full flex-col gap-4 overflow-y-auto overscroll-contain bg-surface-sheet pl-[max(20px,env(safe-area-inset-left))] pr-[max(20px,env(safe-area-inset-right))] pb-[calc(40px+env(safe-area-inset-bottom))] sm:max-w-[480px] sm:border-l sm:border-outline',
          'transition-[opacity,translate] ease-(--ease-out) in-data-[state=closed]:-translate-y-2 in-data-[state=closed]:opacity-0 sm:in-data-[state=closed]:translate-x-full sm:in-data-[state=closed]:translate-y-0 sm:in-data-[state=closed]:opacity-100',
          underBar ? 'pt-3 sm:pt-[max(12px,env(safe-area-inset-top))]' : 'pt-[max(12px,env(safe-area-inset-top))]', className)}>
        {/* Under the bar on a phone the bar's own X closes the sheet; this one is there for the keyboard. */}
        <button type="button" data-sheet-close="true" aria-label="Close" onClick={onClose}
          className={cn('grid size-target shrink-0 place-items-center self-end rounded-pill text-fg hover:bg-surface-row-hover',
            underBar && 'max-sm:sr-only max-sm:focus:not-sr-only')}>
          <X aria-hidden="true" className="size-6" />
        </button>
        {children}
      </div>
    </div>,
    document.body,
  );
}

// The large links of the menu and account sheets.
export const sheetLink = 'display-italic flex min-h-target items-center py-2 text-xl text-fg no-underline hover:text-accent aria-[current=page]:text-accent';
