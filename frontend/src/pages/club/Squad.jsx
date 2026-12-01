/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useId, useState } from 'react';
import { EmptyState } from '../../components/ui';
import PlayerStage from '../../components/players/PlayerStage';
import PlayerProfile from '../../components/PlayerProfile';
import { expandInPlace, expandKey } from '../../lib/expandInPlace';
import { shortPosition } from '../../lib/playerCard';
import { squadOrder } from './squadGroups';

// The squad as plain rows: number, name, position, goals and assists. The first player is open to begin with, and any
// row opens in place into that player's card and numbers; one is open at a time.
export function Squad({ players, club, playerId }) {
  const id = useId();
  const squad = squadOrder(players);
  const [open, setOpen] = useState(undefined);
  const asked = squad.find((p) => p.id === playerId)?.id; // a link to one player opens theirs
  const shown = open === undefined ? asked ?? squad[0]?.id : open;
  // Brought into view once, when the squad has arrived.
  useEffect(() => {
    if (asked) document.querySelector(`[data-expands="${expandKey(id, asked)}"]`)?.scrollIntoView?.({ block: 'start' });
  }, [asked, id]);
  if (!squad.length) return <EmptyState body="No players registered yet." />;
  const choose = (player, next) => expandInPlace(expandKey(id, player), () => setOpen(next));
  return (
    <div className="rounded-card bg-surface-card p-2">
      <div aria-hidden="true" className="grid grid-cols-[36px_1fr_48px_40px_40px] items-center gap-2 px-2 py-2 text-label font-bold uppercase text-fg-secondary">
        <span className="text-center">#</span><span>Player</span><span>Pos</span><span className="text-center">G</span><span className="text-center">A</span>
      </div>
      <ul className="m-0 list-none p-0">
        {squad.map((player) => (
          <li key={player.id} data-expands={expandKey(id, player.id)} className="scroll-mt-20">
            {player.id === shown ? (
              <PlayerStage player={player} position={player.position} club={club} label={`Close ${player.name}`} onClose={() => choose(player.id, null)} wide>
                <PlayerProfile playerId={player.id} summary={player} />
              </PlayerStage>
            ) : (
              <button type="button" aria-expanded="false" onClick={() => choose(player.id, player.id)}
                aria-label={`${player.name}, ${player.jersey_number != null ? `number ${player.jersey_number}, ` : ''}${player.position || 'no position'}, ${player.goals ?? 0} goals, ${player.assists ?? 0} assists`}
                className="row-hover grid min-h-[52px] w-full grid-cols-[36px_1fr_48px_40px_40px] items-center gap-2 border-b border-row-line px-2 text-left text-fg">
                <span aria-hidden="true" className="display text-center text-label text-fg-secondary">{player.jersey_number ?? '–'}</span>
                <b aria-hidden="true" className="truncate text-name">{player.name}</b>
                <span aria-hidden="true" className="text-label font-bold text-fg-secondary">{shortPosition(player.position) || '–'}</span>
                <span aria-hidden="true" className="display-italic text-center text-base text-accent">{player.goals ?? 0}</span>
                <span aria-hidden="true" className="display-italic text-center text-base text-accent">{player.assists ?? 0}</span>
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
