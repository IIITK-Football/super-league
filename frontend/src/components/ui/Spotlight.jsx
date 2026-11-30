/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { expandInPlace, expandKey } from '../../lib/expandInPlace';
import FutCard from '../players/FutCard';
import { LeaderCard } from './Leaderboard';
import { rankLabel } from './rankLabel';
import { Skeleton } from './states';

// The open player: their card on the stage, rank, name and a large gold number. It looks the same whatever the club.
function Stage({ row, rank, player, label, onClose }) {
  return (
    <div className="stage relative overflow-hidden rounded-card shadow-[inset_0_-1px_var(--color-accent)]">
      <button type="button" aria-expanded="true" aria-label={label} onClick={onClose}
        className="group grid w-full grid-cols-[auto_1fr_auto] items-center gap-3 p-3 text-left text-fg">
        <span aria-hidden="true" className="motion-safe:animate-unfold block transition-[translate,scale] duration-600 ease-out-expo motion-safe:group-hover:-translate-y-1 motion-safe:group-hover:scale-[1.04]">
          {player ? <FutCard player={player} position={player.position} club={row.club} size={104} />
            : player === undefined ? <Skeleton shape="fut" delay={0} className="w-[104px] [&>span]:h-[152px] [&>span]:w-[104px]" />
              : <span className="block w-[104px]">{row.crest}</span>}
        </span>
        <span aria-hidden="true" className="min-w-0">
          <span className="display block text-label text-fg-secondary">{rank}</span>
          <b className="display block break-words text-xl">{row.title}</b>
          {row.sub && <span className="block text-label text-fg-muted">{row.sub}</span>}
        </span>
        <span aria-hidden="true" className="display-italic text-stat text-accent">{row.stat}</span>
      </button>
      {row.link && (
        <Link to={row.link.href} className="absolute bottom-0 right-3 inline-flex min-h-target items-center gap-1 text-label font-bold uppercase text-fg-secondary no-underline hover:text-fg">
          {row.link.label}<ArrowRight aria-hidden="true" className="size-4" />
        </Link>
      )}
    </div>
  );
}

// A ranked list of players where any row opens in place into the player's card; the leader starts open and one is open
// at a time. rows: [{ key, title, sub, stat, crest, club, link, player }]. A row without `player` is read with
// `loadPlayer(key)` when it opens (undefined while loading, null when there is none).
export function Spotlight({ title, titleAs, rows, statLabel, more, loadPlayer, empty = 'Nothing recorded yet.', className }) {
  const id = useId();
  const [open, setOpen] = useState(undefined);
  const [loaded, setLoaded] = useState({});
  const list = rows ?? [];
  const shown = open === undefined ? list[0]?.key : open;
  const current = list.find((r) => r.key === shown);
  const wanted = current && current.player === undefined && loaded[shown] === undefined ? shown : null;

  useEffect(() => {
    if (wanted === null || !loadPlayer) return undefined;
    let cancelled = false;
    loadPlayer(wanted).then((player) => { if (!cancelled) setLoaded((all) => ({ ...all, [wanted]: player ?? null })); });
    return () => { cancelled = true; };
  }, [wanted, loadPlayer]);

  if (!list.length) {
    return <LeaderCard title={title} titleAs={titleAs} className={className}><p className="m-0 px-2 py-4 text-cell text-fg-muted">{empty}</p></LeaderCard>;
  }
  const choose = (key, next) => expandInPlace(expandKey(id, key), () => setOpen(next));
  return (
    <LeaderCard title={title} titleAs={titleAs} more={more} className={className}>
      <ol className="m-0 list-none p-0">
        {list.map((row, i) => {
          const on = row.key === shown;
          const label = rankLabel({ ...row, rank: i + 1, statLabel });
          const player = row.player !== undefined ? row.player : loadPlayer ? loaded[row.key] : null;
          return (
            <li key={row.key} data-expands={expandKey(id, row.key)}>
              {on ? <Stage row={row} rank={i + 1} player={player} label={label} onClose={() => choose(row.key, null)} /> : (
                <button type="button" aria-expanded="false" aria-label={label} onClick={() => choose(row.key, row.key)}
                  className="group row-hover grid min-h-[56px] w-full grid-cols-[26px_44px_1fr_auto] items-center gap-2 border-b border-row-line px-2 text-left text-fg laptop:min-h-[62px]">
                  <span aria-hidden="true" className="display text-center text-label text-fg-secondary">{i + 1}</span>
                  <span aria-hidden="true" className="grid justify-items-center">{row.crest}</span>
                  <span aria-hidden="true" className="min-w-0">
                    <b className="block truncate text-name">{row.title}</b>
                    {row.sub && <span className="block truncate text-label text-fg-secondary group-hover:text-fg-muted">{row.sub}</span>}
                  </span>
                  <span aria-hidden="true" className="display-italic text-right text-xl text-accent">{row.stat}</span>
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </LeaderCard>
  );
}
