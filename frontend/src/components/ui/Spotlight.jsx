/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { expandInPlace, expandKey } from '../../lib/expandInPlace';
import PlayerStage from '../players/PlayerStage';
import { cn } from '../../utils/cn';
import { CountUp } from './CountUp';
import { EntityLink } from './EntityLink';
import { LeaderCard } from './Leaderboard';
import { competitionRanks, rankLabel, rankText } from './rankLabel';

// The open row: the shared player stage with rank, name and the board's number.
function Stage({ row, rank, tied, player, label, statLabel, onClose }) {
  // With somewhere to go, the card, the name and the figure all lead to the player; otherwise the card closes.
  const Words = row.href ? Link : 'div';
  return (
    <PlayerStage player={player} position={player?.position} club={row.club} label={label} href={row.href} onClose={onClose} fallback={row.crest}>
      <Words {...(row.href ? { to: row.href, tabIndex: -1, 'aria-hidden': true, className: 'block text-fg no-underline' } : { 'aria-hidden': true })}>
        <span className="display block text-label text-fg-secondary">{rankText({ rank, tied })}</span>
        <b className="display block break-words text-xl">{row.title}</b>
        {row.sub && <span className="block text-label text-fg-muted">{row.sub}</span>}
        <CountUp value={row.stat} className={cn('display-italic block py-1 leading-[0.85] text-accent', String(row.stat).length > 2 ? 'text-h1-lg' : 'text-giant')} />
        {statLabel && <span className="display block pt-1 text-label text-fg-secondary">{statLabel}</span>}
      </Words>
    </PlayerStage>
  );
}

// A ranked list of players where any row opens in place into the player's card; the leader starts open and one is open
// at a time. rows: [{ key, title, sub, stat, crest, club, href, player }]. A row without `player` is read with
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
  const ranks = competitionRanks(list);
  const choose = (key, next) => expandInPlace(expandKey(id, key), () => setOpen(next));
  return (
    <LeaderCard title={title} titleAs={titleAs} more={more} className={className}>
      <ol className="m-0 list-none p-0">
        {list.map((row, i) => {
          const on = row.key === shown;
          const place = ranks[i];
          const label = rankLabel({ ...row, ...place, statLabel });
          const player = row.player !== undefined ? row.player : loadPlayer ? loaded[row.key] : null;
          return (
            <li key={row.key} data-expands={expandKey(id, row.key)}>
              {on ? <Stage row={row} {...place} player={player} label={label} statLabel={statLabel} onClose={() => choose(row.key, null)} /> : row.href ? (
                <div className="group row-hover relative grid min-h-[56px] grid-cols-[26px_44px_1fr_auto] items-center gap-2 border-b border-row-line px-2 text-fg laptop:min-h-[62px]">
                  <button type="button" aria-label={`Preview ${label}`} aria-expanded="false" onClick={() => choose(row.key, row.key)}
                    className="absolute inset-0 rounded-sm" />
                  <span aria-hidden="true" className="pointer-events-none display text-center text-label text-fg-secondary">{rankText(place)}</span>
                  <span aria-hidden="true" className="pointer-events-none grid justify-items-center">{row.crest}</span>
                  <span className="pointer-events-none relative min-w-0">
                    <EntityLink to={row.href} className="pointer-events-auto block truncate text-name font-bold">{row.title}</EntityLink>
                    {row.sub && <span className="block truncate text-label text-fg-secondary">{row.sub}</span>}
                  </span>
                  <span aria-hidden="true" className="pointer-events-none display-italic min-w-[3ch] text-right text-xl text-accent tabular-nums">{row.stat}</span>
                </div>
              ) : (
                <button type="button" aria-expanded="false" onClick={() => choose(row.key, row.key)}
                  className="group row-hover grid min-h-[56px] w-full grid-cols-[26px_44px_1fr_auto] items-center gap-2 border-b border-row-line px-2 text-left text-fg laptop:min-h-[62px]">
                  <span className="sr-only">{label}</span>
                  <span aria-hidden="true" className="display text-center text-label text-fg-secondary">{rankText(place)}</span>
                  <span aria-hidden="true" className="grid justify-items-center">{row.crest}</span>
                  <span aria-hidden="true" className="min-w-0">
                    <b className="block truncate text-name">{row.title}</b>
                    {row.sub && <span className="block truncate text-label text-fg-secondary group-hover:text-fg-muted">{row.sub}</span>}
                  </span>
                  <span aria-hidden="true" className="display-italic min-w-[3ch] text-right text-xl text-accent tabular-nums">{row.stat}</span>
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </LeaderCard>
  );
}
