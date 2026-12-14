/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useState } from 'react';
import { clockAt, clockFields, serverNow, startServerTimeSync, untilNextSecond } from '../../lib/matchClock';
import { cn } from '../../utils/cn';

// The match clock as a timer (SL-122): the time is computed from the match's period fields and the server's time at
// every tick, and each tick lands on the second boundary, so every screen shows the same second and none drifts.
export function useMatchClock(row) {
  const [now, setNow] = useState(serverNow);
  const fields = clockFields(row);
  useEffect(() => { startServerTimeSync(); }, []);
  useEffect(() => {
    setNow(serverNow());
    if (fields.startedAt === null && (fields.deadline === null || fields.deadline <= serverNow())) return undefined;
    const wait = () => Math.max(1, Math.min((untilNextSecond(fields) ?? Infinity) + 5, (fields.deadline ?? Infinity) - serverNow()));
    let timer;
    const tick = () => { setNow(serverNow()); if (fields.deadline === null || serverNow() < fields.deadline) timer = setTimeout(tick, wait()); };
    timer = setTimeout(tick, wait());
    return () => clearTimeout(timer);
    // Only the fields that move the clock: a fresh read of the same match changes the object, not these.
  }, [fields.startedAt, fields.elapsed, fields.period, fields.deadline]); // eslint-disable-line react-hooks/exhaustive-deps
  return clockAt(row, now);
}

/** What a screen reader hears for a clock: the period and the minute, never every second. */
export function clockSpoken(clock) {
  if (clock.expired) return 'Awaiting result';
  if (!clock.playing) return clock.label;
  const minute = clock.added ? `${clock.minute} plus ${clock.added}` : `${clock.minute}`;
  return `${clock.label}, minute ${minute}${clock.running ? '' : ', clock stopped'}`;
}

// The ticking time, with tabular figures so the digits do not jump; a break shows its short name (HT, FT, Pens).
export function LiveClock({ match, className, showPeriod = false }) {
  const clock = useMatchClock(match);
  const shown = clock.playing ? clock.display : clock.short;
  if (!shown) return null;
  return (
    <span className={cn('inline-flex items-baseline gap-1.5', className)}>
      <span className="sr-only">{clockSpoken(clock)}</span>
      {showPeriod && clock.playing && <span aria-hidden="true" className="text-fg-secondary">{clock.short}</span>}
      <time aria-hidden="true" data-testid="live-clock" className={cn('tabular-nums', !clock.running && clock.playing && 'opacity-70')}>{shown}</time>
    </span>
  );
}
