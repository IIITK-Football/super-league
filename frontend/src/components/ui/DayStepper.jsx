/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../../utils/cn';
import { openingDay } from './matchDays';

// The ends stay focusable (aria-disabled), so a keyboard never loses its place at the first or last day.
const arrow = 'press grid size-target place-items-center rounded-pill text-fg hover:bg-surface-row-hover aria-disabled:text-fg-secondary aria-disabled:opacity-40 aria-disabled:hover:bg-transparent';

// days: [{ label, note }]; value is the index of the shown day.
export function DayStepper({ days, value, onChange, unit = 'match day', className }) {
  if (!days?.length) return null;
  const index = value ?? openingDay(days);
  const day = days[index];
  return (
    <div className={cn('font-body mx-auto flex w-full max-w-[420px] items-center gap-2 rounded-tray border border-outline bg-surface-page p-1', className)}>
      <button type="button" className={arrow} aria-label={`Previous ${unit}`} aria-disabled={index === 0 || undefined} onClick={() => index > 0 && onChange(index - 1)}>
        <ChevronLeft aria-hidden="true" className="size-5" />
      </button>
      <p className="m-0 grid flex-1 justify-items-center rounded-tray bg-accent px-3 py-1 text-fg-on-accent">
        <span aria-live="polite" className="display text-base">{day.label}</span>
        {day.note && <span className="text-note font-bold uppercase">{day.note}</span>}
      </p>
      <button type="button" className={arrow} aria-label={`Next ${unit}`} aria-disabled={index === days.length - 1 || undefined} onClick={() => index < days.length - 1 && onChange(index + 1)}>
        <ChevronRight aria-hidden="true" className="size-5" />
      </button>
    </div>
  );
}
