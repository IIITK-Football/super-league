/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { matchPath } from '../../lib/routes';
import { EntityLink } from './EntityLink';
import { cn } from '../../utils/cn';
import { Crest } from './Crest';
import { LiveClock, useMatchClock } from './LiveClock';
import { LiveDot } from './LiveDot';
import { GoalLabel, MatchScore } from './MatchScore';
import { matchSummary } from './matchSummary';
import { useMatchGoal } from './useMatchGoal';

// match: { status, date, minute, home: { name, shortName, logoUrl }, away, homeScore, awayScore }.
// A link when it has `href`; a toggle button (for pickers) when it has `onSelect`.
export function ResultCard({ match, href, onSelect, selected, announceGoals = true, className }) {
  const deadline = useMatchClock({ live_deadline_at: match.status === 'live' ? match.clock?.live_deadline_at : null });
  const effective = match.status === 'live' && deadline.expired ? { ...match, status: 'awaiting_result' } : match;
  const { live, scheduled, time, label, winner, clock } = matchSummary(effective);
  const goal = useMatchGoal(match);
  const side = (key) => {
    const team = match[key];
    const shortName = match.home.shortName === match.away.shortName ? team.name : team.shortName || team.name;
    const end = key === 'away';
    return (
      // On a phone the crest sits above the name (as in the live bar), so the name has the side's whole width; side by
      // side at 320px it was cut to a letter.
      <span className={cn('flex min-w-0 flex-col-reverse items-center gap-1 sm:flex-row sm:justify-end sm:gap-2', end && 'sm:flex-row-reverse')}>
        <span className={cn('grid min-w-0 max-w-full justify-items-center', !end ? 'sm:justify-items-end' : 'sm:justify-items-start')}>
          <span className={cn('display min-w-0 max-w-full break-words text-label leading-tight sm:text-cell laptop:text-lg', winner === key && 'font-black', winner && winner !== key && 'font-medium text-fg-secondary')}>
            <span className="laptop:hidden">{shortName}</span><span className="hidden laptop:inline">{team.name}</span>
          </span>
          {goal?.[key] && <GoalLabel />}
        </span>
        <Crest name={team.name} logoUrl={team.logoUrl} color={team.color} size={40} />
      </span>
    );
  };
  const body = (
    <>
      <span className={cn('flex items-center justify-center gap-2 text-label font-bold laptop:absolute laptop:left-5 laptop:top-1/2 laptop:-translate-y-1/2', live ? 'text-fg' : 'text-fg-secondary')}>
        {live && <LiveDot />}{live && goal ? 'Live' : clock ? <>Live <LiveClock match={match.clock} /></> : time}
      </span>
      <span className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 laptop:px-24">
        {side('home')}
        {scheduled
          ? <span className="display text-label text-fg-secondary">vs</span>
          : <MatchScore home={match.homeScore} away={match.awayScore} className="text-score" />}
        {side('away')}
      </span>
    </>
  );
  // The result is read as one sentence; the figures drawn in the grid are for the eye only.
  const named = <><span className="sr-only">{label}</span><span aria-hidden="true" className="contents">{body}</span></>;
  const classes = cn('font-body row-hover relative grid w-full gap-2 rounded-card bg-surface-card-2 px-4 py-4 text-fg no-underline laptop:min-h-[72px] laptop:content-center',
    selected && 'bg-surface-row-hover shadow-[inset_0_-2px_var(--color-accent)]', className);
  return <>
    {onSelect ? <button type="button" className={classes} aria-expanded={Boolean(selected)} onClick={onSelect}>{named}</button>
      : <EntityLink to={href ?? matchPath(match.id)} className={classes}>{named}</EntityLink>}
    {live && announceGoals && <span role="status" aria-atomic="true" className="sr-only">{goal?.text}</span>}
  </>;
}
