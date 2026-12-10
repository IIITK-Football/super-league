/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useState } from 'react';
import { Odometer } from '../../components/ui/motion';
import { countdown } from '../../lib/registrationAnswers';
import { cn } from '../../utils/cn';

function useNow(active) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

// The window in one chip: open with the time left, opening soon, or closed.
export function WindowChip({ window: w }) {
  const target = w.phase === 'open' ? w.closes_at : w.phase === 'upcoming' ? w.opens_at : null;
  const now = useNow(Boolean(target));
  const left = target ? countdown(target, now) : null;
  const word = { open: 'Closes in', upcoming: 'Opens in', closed: 'Closed' }[w.phase];
  return (
    <p role="status" aria-label={left ? `${word} ${left.days} days and ${left.clock}` : word}
      className="m-0 inline-flex min-h-target items-center gap-3 rounded-pill border border-rule bg-surface-card px-4 text-pill shadow-(--elevation-1)">
      <span aria-hidden="true" className={cn('size-2 rounded-full', w.phase === 'open' ? 'bg-accent motion-safe:animate-pulse' : 'bg-fg-muted')} />
      <span className="display text-fg-secondary">{word}</span>
      {left && (
        <span aria-hidden="true" className="display-italic flex items-baseline tabular-nums text-fg">
          {left.days > 0 && <><Odometer value={left.days} label="" /><span className="mr-1 text-fg-secondary">D</span></>}
          <Odometer value={left.clock} label="" />
        </span>
      )}
    </p>
  );
}
