/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { Link } from 'react-router-dom';
import { cn } from '../../utils/cn';
import { Crest } from './Crest';
import { LiveDot } from './LiveDot';
import { matchSummary } from './matchSummary';

// match: { status, date, minute, home: { name, shortName, logoUrl }, away, homeScore, awayScore }.
// A link when it has `href`; a toggle button (for pickers) when it has `onSelect`.
export function ResultCard({ match, href, onSelect, selected, className }) {
  const { live, scheduled, time, label } = matchSummary(match);
  const side = (team, end) => (
    <span className={cn('flex min-w-0 items-center gap-2', end ? 'flex-row-reverse justify-end laptop:justify-end' : 'justify-end')}>
      <span className="display line-clamp-2 min-w-0 break-words text-cell leading-tight laptop:text-lg">
        <span className="laptop:hidden">{team.shortName || team.name}</span><span className="hidden laptop:inline">{team.name}</span>
      </span>
      <Crest name={team.name} logoUrl={team.logoUrl} color={team.color} size={40} />
    </span>
  );
  const body = (
    <>
      <span className={cn('flex items-center justify-center gap-2 text-label font-bold laptop:absolute laptop:left-5 laptop:top-1/2 laptop:-translate-y-1/2', live ? 'text-fg' : 'text-fg-secondary')}>
        {live && <LiveDot />}{time}
      </span>
      <span className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 laptop:px-24">
        {side(match.home)}
        {scheduled
          ? <span className="display text-label text-fg-secondary">vs</span>
          : <span className="display-italic text-score text-accent">{match.homeScore} - {match.awayScore}</span>}
        {side(match.away, true)}
      </span>
    </>
  );
  const classes = cn('font-body row-hover relative grid w-full gap-2 rounded-card bg-surface-card-2 px-4 py-4 text-fg no-underline laptop:min-h-[72px] laptop:content-center',
    selected && 'bg-surface-row-hover shadow-[inset_0_-2px_var(--color-accent)]', className);
  if (onSelect) return <button type="button" className={classes} aria-expanded={Boolean(selected)} aria-label={label} onClick={onSelect}>{body}</button>;
  return <Link to={href || '#'} className={classes} aria-label={label}>{body}</Link>;
}
