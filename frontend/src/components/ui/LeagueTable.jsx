/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { Link } from 'react-router-dom';
import { cn } from '../../utils/cn';
import { Crest } from './Crest';
import { EmptyState } from './states';

const FULL = [
  ['PLD', 'Played', (s) => s.matchesPlayed], ['W', 'Won', (s) => s.won], ['D', 'Drawn', (s) => s.drawn],
  ['L', 'Lost', (s) => s.lost], ['GD', 'Goal difference', (s) => (s.goalDifference > 0 ? `+${s.goalDifference}` : s.goalDifference)],
];
const cell = 'px-1.5 py-0 text-center sm:px-3';

// rows: the standings endpoint's rows. `cut` is the last qualifying rank; `mine` is the viewer's club id.
export function LeagueTable({ rows, cut = 4, mine, compact = false, href, empty = 'No completed matches yet.', caption = 'League table', className }) {
  if (!rows?.length) return <EmptyState body={empty} />;
  const columns = compact ? [] : FULL;
  return (
    <div className={cn('font-body overflow-x-auto rounded-card bg-surface-card laptop:p-5', className)}>
      <table className="w-full border-collapse text-cell text-fg">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="h-[45px] text-label uppercase text-fg-secondary">
            <th scope="col" className={cell}>#</th>
            <th scope="col" className="px-1.5 text-left">Club</th>
            {columns.map(([short, long]) => <th key={short} scope="col" className={cell}><abbr title={long} className="no-underline">{short}</abbr></th>)}
            <th scope="col" className={cell}><abbr title="Points" className="no-underline">PTS</abbr></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const own = row.teamId === mine;
            const marked = own || (!mine && row.rank === cut);
            return (
              <tr key={row.teamId} aria-current={own ? 'true' : undefined} data-cut={!mine && row.rank === cut ? 'true' : undefined}
                className={cn('group row-hover h-[46px] shadow-[inset_0_-1px_var(--color-rule)]', marked && 'shadow-[inset_0_-2px_var(--color-cut-line)]', own && 'bg-surface-row-hover')}>
                <td className={cell}>{row.rank}</td>
                <td className="px-1.5 text-left">
                  <Link to={href ? href(row) : '#'} className="flex min-h-target items-center gap-2 text-fg no-underline">
                    <Crest name={row.teamName} logoUrl={row.logoUrl} size={24} />
                    {row.shortName ? <><span className="sm:hidden" aria-hidden="true">{row.shortName}</span><span className="sr-only sm:not-sr-only">{row.teamName}</span></> : row.teamName}
                  </Link>
                </td>
                {columns.map(([short, , read]) => <td key={short} className={cn(cell, 'text-fg-secondary group-hover:text-fg-muted')}>{read(row.stats)}</td>)}
                <td className={cn(cell, 'font-bold')}>{row.stats.points}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
