/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { ChevronDown } from 'lucide-react';
import { cn } from '../../utils/cn';

// Same contract as the older components/SeasonSelect, so a page can swap the import when it adopts the system.
export function SeasonSelect({ seasons, value, onChange, className }) {
  if (!seasons || seasons.length < 2) return null;
  return (
    <label className={cn('font-body relative inline-block', className)}>
      <select aria-label="Season" value={value || ''} onChange={(event) => onChange(event.target.value)}
        className="display min-h-target cursor-pointer appearance-none rounded-pill border border-rule bg-surface-page pl-5 pr-11 text-pill text-fg hover:bg-surface-row-hover laptop:text-base">
        {seasons.map((season) => (
          <option key={season.id} value={season.slug}>{season.name}{season.is_current ? ' (current)' : ''}</option>
        ))}
      </select>
      <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-4 top-1/2 size-4 -translate-y-1/2 text-fg-secondary" />
    </label>
  );
}
