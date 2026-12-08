/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { cn } from '../../utils/cn';

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea,[tabindex]:not([tabindex="-1"])';

// One panel over the page: full screen on phones, anchored right from tablet width. Focus moves in, stays in,
// and returns to the opener; Escape and the backdrop close it. The page behind does not scroll.
export function Sheet({ id, label, open, onClose, children, className }) {
  const panel = useRef(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; }, [onClose]);
  useEffect(() => {
    if (!open) return undefined;
    const opener = document.activeElement;
    const overflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    const items = () => [...panel.current.querySelectorAll(FOCUSABLE)];
    (items().find((el) => !el.dataset.sheetClose) ?? items()[0])?.focus();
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
      opener?.focus?.();
    };
  }, [open]);
  if (!open) return null;
  return createPortal(
    <div className="sl-root fixed inset-0 z-(--z-chrome) flex justify-end">
      <div aria-hidden="true" data-testid="sheet-backdrop" className="absolute inset-0 bg-black/60" onClick={onClose} />
      <div ref={panel} id={id} role="dialog" aria-modal="true" aria-label={label}
        className={cn('relative flex h-full w-full flex-col gap-4 overflow-y-auto overscroll-contain bg-surface-sheet pl-[max(20px,env(safe-area-inset-left))] pr-[max(20px,env(safe-area-inset-right))] pb-[calc(40px+env(safe-area-inset-bottom))] pt-[max(12px,env(safe-area-inset-top))] sm:max-w-[480px] sm:border-l sm:border-outline', className)}>
        <button type="button" data-sheet-close="true" aria-label="Close" onClick={onClose}
          className="grid size-target shrink-0 place-items-center self-end rounded-pill text-fg hover:bg-surface-row-hover">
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
