/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { cn } from '../../utils/cn';
import { rankLabel } from './rankLabel';

// One ranked row. Rows never open; a row with `href` is a link.
// `tone="highlight"` colours a board that is not about the pitch (fantasy).
export function LeaderRow({ rank, title, sub, stat, statLabel, crest, href, tone }) {
  const body = (
    <>
      <span aria-hidden="true" className={cn('display grid size-6 place-items-center rounded-[min(var(--radius-pill),12px)] text-label', rank === 1 ? 'bg-highlight-fill text-fg-on-chrome' : 'text-fg-secondary')}>{rank}</span>
      <span aria-hidden="true" className="grid justify-items-center">{crest}</span>
      <span aria-hidden="true" className="min-w-0">
        <b className="block truncate text-name">{title}</b>
        {sub && <span className="block truncate text-label text-fg-secondary group-hover:text-fg-muted">{sub}</span>}
      </span>
      <span aria-hidden="true" className={cn('display-italic text-right text-xl', tone === 'highlight' ? 'text-highlight' : 'text-accent-text')}>{stat}</span>
    </>
  );
  const classes = 'group row-hover grid min-h-[56px] grid-cols-[26px_44px_1fr_auto] items-center gap-2 border-b border-row-line px-2 text-fg no-underline laptop:min-h-[62px]';
  const label = rankLabel({ rank, title, sub, stat, statLabel });
  return (
    <li>
      {href ? <Link to={href} className={classes} aria-label={label}>{body}</Link>
        : <div className={classes}><span className="sr-only">{label}</span>{body}</div>}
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
          {more.label || 'Show more'}<ChevronRight aria-hidden="true" className="size-4" />
        </Link>
      )}
    </article>
  );
}

// rows: [{ key, title, sub, stat, crest, href }]
export function Leaderboard({ title, titleAs, rows, statLabel, tone, more, empty = 'Nothing recorded yet.', className }) {
  return (
    <LeaderCard title={title} titleAs={titleAs} more={more} className={className}>
      {rows?.length
        ? <ol className="m-0 list-none p-0">{rows.map((row, i) => <LeaderRow {...row} key={row.key} rank={i + 1} statLabel={statLabel} tone={tone} />)}</ol>
        : <p className="m-0 px-2 py-4 text-cell text-fg-muted">{empty}</p>}
    </LeaderCard>
  );
}
