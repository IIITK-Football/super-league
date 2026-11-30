/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { Link } from 'react-router-dom';
import FutCard from '../players/FutCard';
import { LeaderCard, LeaderRow } from './Leaderboard';
import { rankLabel } from './rankLabel';
import { Skeleton } from './states';

// The leader with their player card and a large gold number, then ranks 2 onwards as rows. It
// looks the same whatever the club's colour. rows[0] also carries `player` (undefined while the card is loading, null when there is none).
export function Spotlight({ title, titleAs, rows, statLabel, more, empty = 'Nothing recorded yet.', className }) {
  const [lead, ...rest] = rows ?? [];
  if (!lead) {
    return <LeaderCard title={title} titleAs={titleAs} className={className}><p className="m-0 px-2 py-4 text-cell text-fg-muted">{empty}</p></LeaderCard>;
  }
  const Lead = lead.href ? Link : 'div';
  const label = rankLabel({ ...lead, rank: 1, statLabel });
  return (
    <LeaderCard title={title} titleAs={titleAs} more={more} className={className}>
      <Lead {...(lead.href ? { to: lead.href, 'aria-label': label } : {})}
        className="group relative block overflow-hidden border-b border-row-line text-fg no-underline hover:bg-surface-row-hover hover:shadow-[inset_0_-1px_var(--color-accent)]">
        {!lead.href && <span className="sr-only">{label}</span>}
        <span aria-hidden="true" className="grid grid-cols-[auto_1fr_auto] items-center gap-3 p-3">
          <span className="block transition-[translate,scale] duration-600 ease-out-expo motion-safe:group-hover:-translate-y-1 motion-safe:group-hover:scale-[1.04]">
            {lead.player ? <FutCard player={lead.player} size={104} />
              : lead.player === undefined ? <Skeleton shape="fut" delay={0} className="w-[104px] [&>span]:h-[152px] [&>span]:w-[104px]" />
                : <span className="block w-[104px]">{lead.crest}</span>}
          </span>
          <span className="min-w-0">
            <span className="display block text-label text-fg-secondary">1</span>
            <b className="display block break-words text-xl">{lead.title}</b>
            {lead.sub && <span className="block text-label text-fg-muted">{lead.sub}</span>}
          </span>
          <span className="display-italic text-stat text-accent">{lead.stat}</span>
        </span>
      </Lead>
      {rest.length > 0 && <ol className="m-0 list-none p-0">{rest.map((row, i) => <LeaderRow {...row} key={row.key} rank={i + 2} statLabel={statLabel} />)}</ol>}
    </LeaderCard>
  );
}
