/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useId } from 'react';
import { Link } from 'react-router-dom';
import { matchPath } from '../../lib/routes';
import { EntityLink } from './EntityLink';
import { ArrowRight } from 'lucide-react';
import { cn } from '../../utils/cn';
import { Crest } from './Crest';
import { LiveClock, useMatchClock } from './LiveClock';
import { LiveDot } from './LiveDot';
import { StaleNote, Skeleton } from './states';
import { dayLabel } from './matchDays';
import { matchSummary } from './matchSummary';
import { GoalLabel, MatchScore } from './MatchScore';
import { useMatchGoal } from './useMatchGoal';
import { staleClass } from './useStaleWhileLoading';

const HEADINGS = { live: () => 'Live now', next: (day) => `Up next · ${day}`, latest: (day) => `Latest result · ${day}` };

function NowMatch({ match, href, className }) {
  const { live, awaiting, scheduled, minute, time, label, winner, clock } = matchSummary(match);
  const goal = useMatchGoal(match);
  const side = (key) => {
    const team = match[key];
    const shortName = match.home.shortName === match.away.shortName ? team.name : team.shortName || team.name;
    return (
      // On a phone the crest sits above the name, so the name has the side's whole width (side by side it was cut to a
      // letter or two at 320px).
      <span className={cn('flex min-w-0 flex-col items-center gap-1 sm:flex-row sm:gap-2', key === 'home' && 'sm:flex-row-reverse')}>
        <Crest {...team} size={28} />
        <span className={cn('grid min-w-0 max-w-full justify-items-center', key === 'home' ? 'sm:justify-items-end' : 'sm:justify-items-start')}>
          <b className={cn('display max-w-full break-words text-label sm:text-cell', winner === key && 'font-black', winner && winner !== key && 'font-medium text-fg-secondary')}>{shortName}</b>
          {goal?.[key] && <GoalLabel />}
        </span>
      </span>
    );
  };
  return (
    <li className={className}>
      <EntityLink to={href} label={label} className="row-hover grid min-h-target grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-card px-2 py-1 text-fg no-underline">
        {side('home')}
        <span className="grid justify-items-center">
          {scheduled ? <b className="display-italic text-lg text-fg">{time}</b>
            : <MatchScore home={match.homeScore} away={match.awayScore} className="text-score leading-none min-[360px]:text-livescore" />}
          <small className="text-note font-bold uppercase text-fg-secondary empty:hidden">{scheduled ? dayLabel(match.date) : live ? !goal && (clock ? <LiveClock match={match.clock} /> : minute) : awaiting ? 'Awaiting result' : 'FT'}</small>
        </span>
        {side('away')}
      </EntityLink>
      {live && <span role="status" aria-atomic="true" className="sr-only">{goal?.text}</span>}
    </li>
  );
}

// The live, next or latest matches. Matches have the ResultCard shape. Hidden when there are none.
export function NowBar({ kind, matches, allHref, matchHref = (match) => matchPath(match.id), staleSince, loading, refreshing, className }) {
  const heading = useId();
  const clock = useMatchClock({ live_deadline_at: kind === 'live' ? matches?.[0]?.clock?.live_deadline_at : null });
  if (kind === 'live' && clock.expired) return null;
  if (loading) return <Skeleton shape="nowbar" className={className} label="Loading matches" />;
  if (!kind || !matches?.length) return null;
  return (
    <section aria-labelledby={heading} className={cn('font-body grid min-h-nowbar grid-cols-[1fr_auto] items-center gap-x-4 border-b-2 border-accent bg-surface-page px-gutter py-2 sm:grid-cols-[auto_minmax(0,1fr)_auto] laptop:px-gutter-lg', className)}>
      <h2 id={heading} className="display-italic m-0 flex items-center gap-2 text-pill text-accent sm:text-base">
        {kind === 'live' && <LiveDot stale={Boolean(staleSince)} />}{HEADINGS[kind](dayLabel(matches[0].date))}
      </h2>
      <ul className={cn('order-3 col-span-2 m-0 grid min-w-0 list-none gap-1 p-0 sm:order-none sm:col-span-1 sm:grid-cols-2', staleClass(refreshing))}>
        {matches.slice(0, 2).map((match) => (
          <NowMatch key={match.id} match={match} href={matchHref(match)} className={cn('min-w-0 sm:border-l sm:border-outline', matches.length === 1 && 'sm:col-span-2')} />
        ))}
      </ul>
      <Link to={allHref} className="display inline-flex min-h-target items-center gap-1 justify-self-end text-note text-fg-secondary no-underline hover:text-fg">
        All fixtures<ArrowRight aria-hidden="true" className="size-4" />
      </Link>
      {staleSince && <StaleNote since={staleSince} className="order-4 col-span-full" />}
    </section>
  );
}
