/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { EntityLink } from './EntityLink';
import { cn } from '../../utils/cn';
import { Crest } from './Crest';
import { EmptyState } from './states';

const FORM = { W: ['Won', 'font-bold text-fg'], D: ['Drawn', 'text-fg-secondary'], L: ['Lost', 'text-fg-secondary'] };

// The latest five results, oldest first. The letter carries the meaning; the colour helps the eye.
const Form = ({ results }) => (
  <span className="flex justify-center gap-1">
    {results.slice(-5).map((result, i) => (
      <abbr key={i} title={FORM[result]?.[0]} className={cn('w-4 text-center text-label no-underline', FORM[result]?.[1])}>{result}</abbr>
    ))}
  </span>
);

const played = ['P', 'Played', (s) => s.matchesPlayed];
const difference = ['GD', 'Goal difference', (s) => (s.goalDifference > 0 ? `+${s.goalDifference}` : s.goalDifference)];
const record = 'hidden @min-[380px]:table-cell';
const results = [['W', 'Won', (s) => s.won, record], ['D', 'Drawn', (s) => s.drawn, record], ['L', 'Lost', (s) => s.lost, record]];
const GOALS = [
  ['GF', 'Goals for', (s) => s.goalsFor, 'hidden sm:table-cell'], ['GA', 'Goals against', (s) => s.goalsAgainst, 'hidden sm:table-cell'],
];
const cell = 'px-1.5 py-0 text-center sm:px-3';

// rows: the standings endpoint's rows. `cut` is the last qualifying rank, drawn only when the season says how many
// qualify (no guessed line); `mine` is the viewer's club id, or several ids (the two teams of a match).
export function LeagueTable({ rows, cut = null, mine, compact = false, goals = false, sticky = false, href, empty = 'No completed matches yet.', caption = 'League table', className, pointsPerGame = false }) {
  if (!rows?.length) return <EmptyState body={empty} />;
  // `goals` adds goals for and against (the standings page), from tablet width.
  const columns = compact ? [] : [played, ...results, ...(goals ? GOALS : []), difference];
  const withForm = !compact && rows.some((row) => row.form?.length);
  return (
    <div className={cn('font-body @container rounded-card bg-surface-card laptop:p-5', className)}>
      <table className="w-full border-collapse text-cell text-fg">
        <caption className="sr-only">{caption}</caption>
        <thead className={cn(sticky && 'sticky top-(--chrome-y,56px) z-(--z-content)')}>
          <tr className="h-[42px] border-b border-rule bg-surface-card-2 text-label font-bold uppercase text-fg-secondary">
            <th scope="col" className={cell}>#</th>
            <th scope="col" className="px-1.5 text-left">Club</th>
            {columns.map(([short, long, , extra]) => <th key={short} scope="col" className={cn(cell, extra)}><abbr title={long} className="no-underline">{short}</abbr></th>)}
            <th scope="col" className={cell}><abbr title={pointsPerGame ? 'Points per game' : 'Points'} className="no-underline">{pointsPerGame ? 'PPG' : 'PTS'}</abbr></th>
            {withForm && <th scope="col" className={cn(cell, 'hidden sm:table-cell')}>Form</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const own = Array.isArray(mine) ? mine.includes(row.teamId) : row.teamId === mine;
            const marked = own || (!mine && cut != null && row.rank === cut);
            return (
              <tr key={row.teamId} aria-current={own ? 'true' : undefined} data-cut={!mine && cut != null && row.rank === cut ? 'true' : undefined}
                // Rules are borders: Safari does not paint a shadow on a table row.
                className={cn('group row-hover relative h-[46px] border-b border-rule hover:border-accent hover:shadow-none!', marked && 'border-b-2 border-accent', own && 'bg-surface-row-hover')}>
                <td className={cell}>{row.rank}</td>
                <td className="w-full max-w-0 px-1.5 text-left">
                  <EntityLink to={href?.(row)} className="flex min-h-target min-w-0 items-center gap-2 font-bold text-fg no-underline after:absolute after:inset-0 sm:font-semibold">
                    <Crest name={row.teamName} logoUrl={row.logoUrl} size={26} />
                    <span className="min-w-0 truncate">{row.shortName ? <><span className="sm:hidden" aria-hidden="true">{row.shortName}</span><span className="sr-only sm:not-sr-only">{row.teamName}</span></> : row.teamName}</span>
                  </EntityLink>
                </td>
                {columns.map(([short, , read, extra]) => <td key={short} className={cn(cell, extra)}>{read(row.stats)}</td>)}
                <td className={cn(cell, 'font-bold')}>{pointsPerGame
                  ? row.stats.matchesPlayed ? (row.stats.points / row.stats.matchesPlayed).toFixed(2) : '–'
                  : row.stats.points}</td>
                {withForm && <td className={cn(cell, 'hidden sm:table-cell')}><Form results={row.form ?? []} /></td>}
              </tr>
            );
          })}
        </tbody>
      </table>
      {!mine && cut != null && rows.length > cut && <p className="m-0 px-3 py-3 text-center text-note text-fg-secondary">The blue line marks the top {cut}.</p>}
    </div>
  );
}
