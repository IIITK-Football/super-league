/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { cn } from '../../utils/cn';
import { LiveDot } from './LiveDot';

// The dot, the word and a tinted ground; grey when the live data is stale.
export function LiveBadge({ children, stale = false, className }) {
  return (
    <span className={cn('inline-flex items-center gap-2 rounded-pill px-2.5 py-0.5', stale ? 'bg-surface-card-2 text-fg-secondary' : 'bg-live-bg text-live-fg', className)}>
      <LiveDot stale={stale} />{children}
    </span>
  );
}
