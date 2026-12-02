/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useId, useState } from 'react';
import { expandInPlace, expandKey } from '../../lib/expandInPlace';
import { cn } from '../../utils/cn';
import PlayerStage from '../players/PlayerStage';

const kindOf = (event) => (event.isCard ? (event.kind === 'red' ? 'Red card' : 'Yellow card') : event.is_own_goal ? 'Own goal' : 'Goal');

// The match as it happened: the home side on the left, the away side on the right, the minute and the score between
// them. A named player opens in place into their card, as everywhere else.
export function Timeline({ events, home, away, seasonId }) {
  const id = useId();
  const [open, setOpen] = useState(null);
  const [players, setPlayers] = useState({});
  const choose = (event, next) => {
    const player = event.player_id;
    if (next && players[player] === undefined) {
      fetch(`/api/players/${player}?season_id=${seasonId}`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
        .then((r) => setPlayers((all) => ({ ...all, [player]: r?.data ?? null })));
    }
    expandInPlace(expandKey(id, event.id), () => setOpen(next));
  };
  return (
    <ol aria-label="Match events" className="m-0 list-none rounded-card bg-surface-card p-2">
      {events.map((event, i) => {
        const atHome = event.team_id === home.id;
        const team = atHome ? home : away;
        const what = kindOf(event);
        const key = event.id ?? i;
        const body = (
          <span className={cn('grid min-w-0 content-center', atHome ? 'justify-items-end text-right' : 'justify-items-start text-left')}>
            <span className="flex items-center gap-2 text-label font-bold uppercase text-fg-secondary">
              {event.isCard && <span aria-hidden="true" className={cn('inline-block h-4 w-3 rounded-[2px]', event.kind === 'red' ? 'bg-danger' : 'bg-card-yellow')} />}
              {what}<span className="sr-only"> · {team.name}</span>
            </span>
            <b className="display max-w-full break-words text-cell sm:text-name">{event.playerName}{!event.isCard && event.playerNumber !== '-' ? ` #${event.playerNumber}` : ''}</b>
            {event.assistName && <span className="max-w-full text-label text-fg-muted">Assist: {event.assistName}</span>}
          </span>
        );
        const middle = (
          <span className="grid content-center justify-items-center">
            <span className="display-italic text-base text-fg-secondary">{`${event.minute ?? '?'}'`}</span>
            {!event.isCard && <span className="display-italic whitespace-nowrap text-xl text-accent">{event.runningHome} - {event.runningAway}</span>}
          </span>
        );
        const row = 'grid min-h-[64px] w-full grid-cols-[minmax(0,1fr)_72px_minmax(0,1fr)] gap-2 px-2 py-2';
        const cells = <>{atHome ? body : <span />}{middle}{atHome ? <span /> : body}</>;
        return (
          <li key={key} data-testid={event.isCard ? 'timeline-card' : 'timeline-goal'} data-expands={expandKey(id, key)} className="border-b border-row-line last:border-0">
            {open === key ? (
              <PlayerStage player={players[event.player_id]} position={players[event.player_id]?.position} club={{ name: team.name, logoUrl: team.logo }}
                label={`Close ${event.playerName}`} onClose={() => choose(event, null)}>
                <p className="m-0 text-label font-bold uppercase text-fg-secondary">{`${event.minute ?? '?'}'`} · {what} · {team.name}</p>
                <p className="display-italic m-0 break-words text-xl sm:text-h1">{event.playerName}</p>
                {event.assistName && <p className="m-0 text-cell text-fg-muted">Assist: {event.assistName}</p>}
                {!event.isCard && <p className="display-italic m-0 text-stat text-accent">{event.runningHome} - {event.runningAway}</p>}
              </PlayerStage>
            ) : event.player_id ? (
              <button type="button" aria-expanded="false" onClick={() => choose(event, key)} className={cn(row, 'row-hover text-fg')}>{cells}</button>
            ) : <div className={row}>{cells}</div>}
          </li>
        );
      })}
    </ol>
  );
}
