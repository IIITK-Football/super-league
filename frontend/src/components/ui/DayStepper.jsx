/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../../utils/cn';
import { openingDay } from './matchDays';

const arrow = 'grid size-target place-items-center rounded-pill text-fg hover:bg-surface-row-hover disabled:text-fg-secondary disabled:opacity-40 disabled:hover:bg-transparent';

// days: [{ label, note }]; value is the index of the shown day.
export function DayStepper({ days, value, onChange, className }) {
  if (!days?.length) return null;
  const index = value ?? openingDay(days);
  const day = days[index];
  return (
    <div className={cn('font-body mx-auto flex w-full max-w-[420px] items-center gap-2 rounded-tray border border-outline bg-surface-page p-1', className)}>
      <button type="button" className={arrow} aria-label="Previous match day" disabled={index === 0} onClick={() => onChange(index - 1)}>
        <ChevronLeft aria-hidden="true" className="size-5" />
      </button>
      <p aria-live="polite" className="m-0 grid flex-1 justify-items-center rounded-tray bg-accent px-3 py-1 text-fg-on-accent">
        <span className="display text-base">{day.label}</span>
        {day.note && <span className="text-note font-bold uppercase">{day.note}</span>}
      </p>
      <button type="button" className={arrow} aria-label="Next match day" disabled={index === days.length - 1} onClick={() => onChange(index + 1)}>
        <ChevronRight aria-hidden="true" className="size-5" />
      </button>
    </div>
  );
}
