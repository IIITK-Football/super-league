/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useId } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { cn } from '../../utils/cn';
import { Crest } from './Crest';
import { LiveDot } from './LiveDot';
import { StaleNote, Skeleton } from './states';
import { dayLabel } from './matchDays';
import { matchSummary } from './matchSummary';

const HEADINGS = { live: () => 'Live now', next: (day) => `Up next · ${day}`, latest: (day) => `Latest result · ${day}` };

// The live, next or latest matches. Matches have the ResultCard shape. Hidden when there are none.
export function NowBar({ kind, matches, allHref, matchHref = () => '#', staleSince, loading, className }) {
  const heading = useId();
  if (loading) return <Skeleton shape="nowbar" className={className} label="Loading matches" />;
  if (!kind || !matches?.length) return null;
  return (
    <section aria-labelledby={heading} className={cn('font-body grid min-h-nowbar grid-cols-[1fr_auto] items-center gap-x-4 border-b-2 border-accent bg-surface-page px-gutter py-2 sm:grid-cols-[auto_minmax(0,1fr)_auto] laptop:px-gutter-lg', className)}>
      <h2 id={heading} className="display-italic m-0 flex items-center gap-2 text-pill text-accent sm:text-base">
        {kind === 'live' && <LiveDot stale={Boolean(staleSince)} />}{HEADINGS[kind](dayLabel(matches[0].date))}
      </h2>
      <ul className="order-3 col-span-2 m-0 grid min-w-0 list-none gap-1 p-0 sm:order-none sm:col-span-1 sm:grid-cols-2">
        {matches.map((match, index) => {
          const { live, scheduled, time, label } = matchSummary(match);
          return (
            // Two at most, so the bar stays short; the rest are one tap away under All fixtures.
            <li key={match.id} className={cn('min-w-0 sm:border-l sm:border-outline', matches.length === 1 && 'sm:col-span-2', index > 1 && 'hidden')}>
              <Link to={matchHref(match)} aria-label={label} className="row-hover grid min-h-target grid-cols-[1fr_auto_1fr] items-center gap-3 rounded-card px-2 py-1 text-fg no-underline">
                <span className="flex min-w-0 items-center justify-end gap-2">
                  <b className="display truncate text-cell">{match.home.shortName || match.home.name}</b><Crest {...match.home} size={28} />
                </span>
                <span className="grid justify-items-center">
                  <b className={cn('display-italic', scheduled ? 'text-lg text-fg' : 'text-livescore leading-none text-accent')}>{scheduled ? time : `${match.homeScore}–${match.awayScore}`}</b>
                  <small className="text-note font-bold uppercase text-fg-secondary">{scheduled ? dayLabel(match.date) : live ? time.replace('Live ', '') : 'FT'}</small>
                </span>
                <span className="flex min-w-0 items-center gap-2">
                  <Crest {...match.away} size={28} /><b className="display truncate text-cell">{match.away.shortName || match.away.name}</b>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      <Link to={allHref} className="display inline-flex min-h-target items-center gap-1 justify-self-end text-note text-fg-secondary no-underline hover:text-fg">
        All fixtures<ArrowRight aria-hidden="true" className="size-4" />
      </Link>
      {staleSince && <StaleNote since={staleSince} className="order-4 col-span-full" />}
    </section>
  );
}
