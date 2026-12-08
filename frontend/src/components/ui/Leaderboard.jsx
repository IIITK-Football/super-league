/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { cn } from '../../utils/cn';
import { competitionRanks, rankLabel, rankText } from './rankLabel';

// One ranked row. Rows never open; a row with `href` is a link.
export function LeaderRow({ rank, tied = false, title, sub, stat, statLabel, crest, href, mine = false }) {
  const body = (
    <>
      <span aria-hidden="true" className="display text-center text-label text-fg-secondary">{rankText({ rank, tied })}</span>
      <span aria-hidden="true" className="grid justify-items-center">{crest}</span>
      <span aria-hidden="true" className="min-w-0">
        <b className="block truncate text-name">{title}</b>
        {sub && <span className="block truncate text-label text-fg-secondary group-hover:text-fg-muted">{sub}</span>}
      </span>
      <span aria-hidden="true" className={cn('display-italic min-w-[3ch] text-right text-accent tabular-nums', rank === 1 ? 'text-score' : 'text-xl')}>{stat}</span>
    </>
  );
  // `mine` marks the viewer's own row, as the league table marks their club.
  const classes = cn('group row-hover grid min-h-[56px] grid-cols-[26px_44px_1fr_auto] items-center gap-2 border-b border-row-line px-2 text-fg no-underline laptop:min-h-[62px]',
    mine && 'bg-surface-row-hover shadow-[inset_0_-1px_var(--color-accent)]');
  const label = rankLabel({ rank, tied, title, sub, stat, statLabel });
  return (
    <li>
      {href ? <Link to={href} className={classes} aria-label={label}>{body}</Link>
        : <div className={classes} aria-current={mine ? 'true' : undefined}><span className="sr-only">{label}</span>{body}</div>}
    </li>
  );
}

export function LeaderCard({ title, titleAs: Heading = 'h3', more, className, children }) {
  return (
    <article className={cn('font-body rounded-card bg-surface-card p-4', className)}>
      <Heading className="display m-0 px-2 pb-2 pt-1 text-card-title text-fg">{title}</Heading>
      {children}
      {more && (
        <Link to={more.href} className="mt-2 inline-flex min-h-target items-center gap-1 px-2 text-label font-bold uppercase text-fg-secondary no-underline hover:text-fg">
          {more.label || 'Show more'}<ArrowRight aria-hidden="true" className="size-4" />
        </Link>
      )}
    </article>
  );
}

// rows: [{ key, title, sub, stat, crest, href }]
export function Leaderboard({ title, titleAs, rows, statLabel, more, empty = 'Nothing recorded yet.', className }) {
  return (
    <LeaderCard title={title} titleAs={titleAs} more={more} className={className}>
      {rows?.length
        ? <ol className="m-0 list-none p-0">{(() => { const ranks = competitionRanks(rows); return rows.map((row, i) => <LeaderRow {...row} key={row.key} {...ranks[i]} statLabel={statLabel} />); })()}</ol>
        : <p className="m-0 px-2 py-4 text-cell text-fg-muted">{empty}</p>}
    </LeaderCard>
  );
}
