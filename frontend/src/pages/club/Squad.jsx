/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { EmptyState } from '../../components/ui';
import FutCard from '../../components/players/FutCard';
import PlayerProfile from '../../components/PlayerProfile';
import { shortPosition } from '../../lib/playerCard';
import { cn } from '../../utils/cn';
import { expandInPlace, expandKey } from '../../lib/expandInPlace';
import { squadOrder } from './squadGroups';

const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

// How many cards a row holds, matching the grid's columns below.
const columnsNow = () => (window.matchMedia?.('(min-width: 60rem)').matches ? 4 : window.matchMedia?.('(min-width: 640px)').matches ? 3 : 2);
function useColumns() {
  const [columns, setColumns] = useState(columnsNow);
  useEffect(() => {
    const update = () => setColumns(columnsNow());
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  return columns;
}

// The open card takes the whole of its own row: it stays where the reader tapped, and the cards beside it move down.
export function openAtRowStart(squad, openId, columns) {
  const at = squad.findIndex((p) => p.id === openId);
  if (at < 0) return squad;
  const rest = squad.filter((p) => p.id !== openId);
  rest.splice(Math.floor(at / columns) * columns, 0, squad[at]);
  return rest;
}

// The squad as cards on their stage, lit faintly in the club's colour. Choosing a card expands that card into the
// player's season and history; one is open at a time, the first to begin with.
export function Squad({ players, club }) {
  const squad = squadOrder(players);
  const columns = useColumns();
  const [open, setOpen] = useState(undefined);
  const shown = open === undefined ? squad[0]?.id : open;
  if (!squad.length) return <EmptyState body="No players registered yet." />;
  const choose = (id, next) => expandInPlace(expandKey('player', id), () => setOpen(next));
  return (
    <ul className="m-0 grid list-none grid-cols-2 gap-3 p-0 sm:grid-cols-3 laptop:grid-cols-4">
      {openAtRowStart(squad, shown, columns).map((player) => {
        const on = player.id === shown;
        const code = shortPosition(player.position);
        return (
          <li key={player.id} data-expands={expandKey('player', player.id)} className={cn('min-w-0', on && 'col-span-full')}>
            {on ? (
              <article aria-label={player.name} className="stage relative grid overflow-hidden rounded-card shadow-[inset_0_-2px_var(--color-accent)] laptop:grid-cols-[320px_minmax(0,1fr)]">
                <button type="button" aria-expanded="true" aria-label={`Close ${player.name}`} onClick={() => choose(player.id, null)} className="group grid place-items-center py-6">
                  <span className="motion-safe:animate-unfold block w-fit">
                    <FutCard player={player} position={player.position} club={club} size={220} />
                  </span>
                </button>
                <PlayerProfile playerId={player.id} summary={player} />
                <button type="button" aria-label="Close" onClick={() => choose(player.id, null)} className="absolute right-2 top-2 grid size-target place-items-center rounded-pill text-fg hover:bg-surface-row-hover">
                  <X aria-hidden="true" className="size-5" />
                </button>
              </article>
            ) : (
              <button type="button" aria-expanded="false" onClick={() => choose(player.id, player.id)} className="group row-hover grid h-full w-full content-start overflow-hidden rounded-card bg-surface-card text-left">
                <span aria-hidden="true" className="stage relative grid h-[240px] w-full place-items-center laptop:h-[280px]">
                  <span className="block transition-[translate,scale] duration-600 ease-out-expo motion-safe:group-hover:-translate-y-1 motion-safe:group-hover:scale-[1.04]">
                    <FutCard player={player} position={player.position} club={club} size={136} />
                  </span>
                  {code && <span className="display absolute right-2 top-2 rounded-card bg-surface-page px-2 py-1 text-note">{code}</span>}
                </span>
                <span className="grid gap-1 p-3">
                  <b className="display truncate text-name">{player.name}</b>
                  <span className="truncate text-label text-fg-secondary">
                    {[player.jersey_number != null && `#${player.jersey_number}`, count(player.goals ?? 0, 'goal'), count(player.assists ?? 0, 'assist')].filter(Boolean).join(' · ')}
                  </span>
                </span>
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
