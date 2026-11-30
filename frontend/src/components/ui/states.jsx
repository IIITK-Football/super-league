/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// Loading, empty, error and stale states. Each lives inside the frame of the component it stands for.
import { useEffect, useState } from 'react';
import { cn } from '../../utils/cn';
import { Button } from './Button';

// The exact boxes of what they replace, so nothing shifts when data arrives.
const SHAPES = {
  row: { box: 'h-[56px]', count: 4 },
  table: { box: 'h-[46px]', count: 9 },
  card: { box: 'h-[92px] laptop:h-[72px]', count: 3 },
  nowbar: { box: 'h-[80px]', count: 1 },
  fut: { box: 'h-[220px] w-[150px]', count: 1 },
};

// Nothing is drawn for the first 300 ms, so a fast answer never flashes a skeleton.
export function Skeleton({ shape = 'row', count, delay = 300, label = 'Loading', className }) {
  const [due, setDue] = useState(delay === 0);
  useEffect(() => {
    if (delay === 0) return undefined;
    const timer = setTimeout(() => setDue(true), delay);
    return () => clearTimeout(timer);
  }, [delay]);
  const { box, count: usual } = SHAPES[shape];
  return (
    <div role="status" aria-label={label} className={cn('font-body grid gap-1', className)}>
      {Array.from({ length: count ?? usual }, (_, i) => (
        <span key={i} data-testid="skeleton-box"
          className={cn('block rounded-card bg-surface-row-hover motion-safe:animate-pulse', box, !due && 'invisible')} />
      ))}
    </div>
  );
}

export function EmptyState({ body, action, className }) {
  return (
    <div className={cn('font-body grid justify-items-start gap-4 rounded-card bg-surface-card p-5', className)}>
      <p className="m-0 max-w-[65ch] text-base text-fg-muted">{body}</p>
      {action}
    </div>
  );
}

// `thing` names what failed ("the table"). Without onRetry (for example "no access") there is no retry.
export function ErrorState({ thing, problem, onRetry, className }) {
  return (
    <div role="alert" className={cn('font-body grid justify-items-start gap-4 rounded-card bg-surface-card p-5', className)}>
      <p className="m-0 flex max-w-[65ch] items-center gap-2 text-base text-fg">
        <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-danger" />{problem ?? `Couldn't load ${thing}.`}
      </p>
      {onRetry && <Button onClick={onRetry}>Try again</Button>}
    </div>
  );
}

export function StaleNote({ since, className }) {
  return (
    <p role="status" className={cn('font-body m-0 flex items-center gap-2 text-note font-bold uppercase text-fg-secondary', className)}>
      <span aria-hidden="true" className="size-2 rounded-full bg-fg-secondary" />
      Offline · last updated {since}
    </p>
  );
}
