/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useId, useRef, useState } from 'react';
import { expandInPlace, expandKey } from '../../lib/expandInPlace';
import { ArrowDown, ArrowLeftRight, ArrowUp, X } from 'lucide-react';
import { cn } from '../../utils/cn';
import PlayerStage from '../players/PlayerStage';
import { CardChip } from '../ui/CardChip';
import { useMatchClock } from '../ui/LiveClock';
import { KickMark } from './KickMark';
import { goalTags, minuteText } from './matchStory';

const HOW = { penalty: 'Penalty', free_kick: 'Free kick', header: 'Header' };
const kindOf = (event) => {
  if (event.isCard) return event.kind === 'red' ? 'Red card' : 'Yellow card';
  if (event.kind === 'sub') return 'Substitution';
  if (event.kind === 'penalty_miss') return 'Missed penalty';
  if (event.is_own_goal || event.kind === 'own_goal') return 'Own goal';
  return event.detail && HOW[event.detail] ? `Goal · ${HOW[event.detail]}` : 'Goal';
};
const scores = (event) => event.kind === 'goal' || event.kind === 'own_goal';

// The shoot-out under its chapter: one row per team, its kicks in the order taken (scored or missed), and its count.
// Each mark opens the taker's card in place, under that team's row.
function Shootout({ kicks, home, away, cardOf }) {
  const [open, setOpen] = useState(null);
  return (
    <li className="grid gap-3 border-b border-row-line px-2 pb-4 last:border-0" data-testid="timeline-shootout">
      {[home, away].map((team) => {
        const taken = kicks.filter((k) => k.team_id === team.id);
        const opened = taken.find((k) => (k.id ?? null) === open);
        return (
          <div key={team.id} className="grid gap-3">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
              <div className="grid min-w-0 gap-1">
                <p className="display m-0 min-w-0 truncate text-cell">{team.name}</p>
                <ol aria-label={`${team.name} kicks`} className="m-0 flex list-none flex-wrap gap-1 p-0">
                  {taken.map((k, i) => {
                    const words = `Kick ${i + 1}, ${k.playerName}, ${k.kick_scored ? 'scored' : 'missed'}`;
                    return (
                      <li key={k.id ?? i} title={`${k.playerName}: ${k.kick_scored ? 'scored' : 'missed'}`}>
                        {k.player_id ? (
                          <button type="button" aria-expanded={open === k.id} onClick={() => setOpen(open === k.id ? null : k.id)}
                            className={cn('press grid min-h-target min-w-target place-items-center rounded-full', open === k.id && 'ring-2 ring-accent')}>
                            <KickMark scored={k.kick_scored} />
                            <span className="sr-only">{words}</span>
                          </button>
                        ) : (
                          <><KickMark scored={k.kick_scored} /><span className="sr-only">{words}</span></>
                        )}
                      </li>
                    );
                  })}
                </ol>
              </div>
              <span className="display-italic text-xl tabular-nums text-accent">{taken.filter((k) => k.kick_scored).length}</span>
            </div>
            {opened && (
              <PlayerStage player={cardOf(opened.player_id)} position={cardOf(opened.player_id)?.position} club={{ name: team.name, logoUrl: team.logo }}
                label={`Close ${opened.playerName}`} onClose={() => setOpen(null)} fallback={<span className="text-note text-fg-secondary">No card yet</span>}>
                <p className="m-0 text-label font-bold uppercase text-fg-secondary">Shoot-out · {opened.kick_scored ? 'Scored' : 'Missed'} · {team.name}</p>
                <p className="display-italic m-0 break-words text-card-title sm:text-h1">{opened.playerName}</p>
              </PlayerStage>
            )}
          </div>
        );
      })}
    </li>
  );
}

// A chapter line across the timeline: kick-off, full time with the score, the shoot-out, or live with the minute.
function Chapter({ children, live = false }) {
  return (
    <li role="none" className="flex items-center gap-3 px-2 py-3">
      <span aria-hidden="true" className="h-px flex-1 bg-row-line" />
      <span className={cn('display-italic whitespace-nowrap text-label uppercase', live ? 'text-accent' : 'text-fg-secondary')}>{children}</span>
      <span aria-hidden="true" className="h-px flex-1 bg-row-line" />
    </li>
  );
}

// The live chapter at the top: the period from the match clock (its ticking time is in the score header above), or the
// stored minute for a match still on the old minute.
function LiveChapter({ match }) {
  const clock = useMatchClock(match);
  if (match.period && match.period !== 'not_started') return <Chapter live>Live · {clock.label}</Chapter>;
  return <Chapter live>{match.minute === 'HT' ? 'Live · half time' : `Live ${String(match.minute ?? '').replace(/['\u2032]$/, '')}\u2032`}</Chapter>;
}

// The match as it happened: the home side on the left, the away side on the right, the minute and the score between
// them, in chapters from kick-off to full time. Each goal says what it meant (Opener, Equaliser, Winner, Brace, Hat-trick).
// While live the newest event is first and a new one fades in once. A named player opens in place into their card.
// `cards`: the match's player cards by id (the one players read), so a name opens at once without its own request.
export function Timeline({ events, kicks = [], home, away, seasonId, match = null, cards = {} }) {
  const id = useId();
  const [open, setOpen] = useState(null);
  const [players, setPlayers] = useState({});
  const live = match?.status === 'live';
  const over = match?.status === 'completed';
  const tags = goalTags(events, { home: home.id, away: away.id, over });
  // Events already on screen: only ones that arrive later fade in.
  const seen = useRef(null);
  const fresh = seen.current ? new Set(events.map((e) => e.id).filter((key) => !seen.current.has(key))) : new Set();
  useEffect(() => { seen.current = new Set(events.map((e) => e.id)); }, [events]);
  const shown = live ? [...events].reverse() : events;
  const shootout = match && match.home_penalties != null && match.away_penalties != null;
  // The shoot-out count: the kicks when they were recorded one by one, otherwise the totals typed in.
  const scoredBy = (team) => kicks.filter((k) => k.team_id === team.id && k.kick_scored).length;
  const penalties = kicks.length ? `${scoredBy(home)} - ${scoredBy(away)}` : shootout ? `${match.home_penalties} - ${match.away_penalties}` : null;
  const cardOf = (playerId) => (cards[playerId] ? { ...cards[playerId], display_name: cards[playerId].name } : undefined);
  const choose = (event, next) => {
    const player = event.player_id;
    if (next && players[player] === undefined && cards[player]) {
      const c = cards[player];
      setPlayers((all) => ({ ...all, [player]: { ...c, display_name: c.name } }));
    } else if (next && players[player] === undefined) {
      fetch(`/api/players/${player}?season_id=${seasonId}`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
        .then((r) => setPlayers((all) => ({ ...all, [player]: r?.data ?? null })));
    }
    expandInPlace(expandKey(id, event.id), () => setOpen(next));
  };
  return (
    <ol aria-label="Match events" className="m-0 list-none rounded-card bg-surface-card p-2">
      {live && <LiveChapter match={match} />}
      {!live && match && <Chapter>Kick-off</Chapter>}
      {shown.map((event, i) => {
        if (event.kind === 'half_time') return <Chapter key={event.id ?? i}>Half time · {event.runningHome} - {event.runningAway}</Chapter>;
        const atHome = event.team_id === home.id;
        const team = atHome ? home : away;
        const what = kindOf(event);
        const key = event.id ?? i;
        const chip = event.player_id ? <CardChip compact player={cardOf(event.player_id) ?? { name: event.playerName }} /> : null;
        const text = (
          <span className={cn('grid min-w-0 content-center', atHome ? 'justify-items-end text-right' : 'justify-items-start text-left')}>
            <span className={cn('flex max-w-full flex-wrap items-center gap-x-2 gap-y-1 text-label font-bold uppercase text-fg-secondary [overflow-wrap:break-word]', atHome && 'justify-end')}>
              {event.isCard && <span aria-hidden="true" className={cn('inline-block h-4 w-3 rounded-[2px]', event.kind === 'red' ? 'bg-danger' : 'bg-card-yellow')} />}
              {event.kind === 'sub' && <ArrowLeftRight aria-hidden="true" className="size-4 text-accent" strokeWidth={2.5} />}
              {event.kind === 'penalty_miss' && <X aria-hidden="true" className="size-4 text-danger" strokeWidth={3} />}
              {event.kind === 'sub' ? <><span aria-hidden="true" className="sm:hidden">Sub</span><span className="sr-only sm:not-sr-only">{what}</span></> : what}<span className="sr-only"> · {team.name}</span>
              {(tags.get(event.id) ?? []).map((tag) => <span key={tag} className="rounded-pill bg-accent/15 px-2 py-0.5 text-note normal-case tracking-normal text-accent">{tag}</span>)}
            </span>
            {event.kind === 'sub' && event.assistName && <b className="display max-w-full [overflow-wrap:break-word] text-cell sm:text-name"><span className="sr-only">On: </span><ArrowUp aria-hidden="true" className="mr-1 inline size-3.5 align-[-0.1em] text-accent" strokeWidth={3} />{event.assistName}</b>}
            <b className={cn('display max-w-full [overflow-wrap:break-word]', event.kind === 'sub' ? 'text-label text-fg-muted' : 'text-cell sm:text-name')}>
              {event.kind === 'sub' && <><span className="sr-only">Off: </span><ArrowDown aria-hidden="true" className="mr-1 inline size-3.5 align-[-0.1em] text-danger" strokeWidth={3} /></>}
              {event.playerName}{scores(event) && event.playerNumber !== '-' ? ` #${event.playerNumber}` : ''}
            </b>
            {event.assistName && event.kind !== 'sub' && <span className="max-w-full text-label text-fg-muted">Assist: {event.assistName}</span>}
          </span>
        );
        // The player's chip sits on the outer side of the words (above them on a phone), so the minute stays central.
        const body = chip ? (
          <span className={cn('flex min-w-0 flex-col gap-1.5 sm:items-center sm:gap-3', atHome ? 'items-end sm:flex-row sm:justify-end' : 'items-start sm:flex-row-reverse sm:justify-end')}>
            {chip}{text}
          </span>
        ) : text;
        const middle = (
          <span className="grid content-center justify-items-center">
            <span className="display-italic text-base text-fg-secondary">{minuteText(event)}</span>
            {scores(event) && <span className="display-italic whitespace-nowrap text-xl text-accent">{event.runningHome} - {event.runningAway}</span>}
          </span>
        );
        const row = 'grid min-h-[64px] w-full grid-cols-[minmax(0,1fr)_56px_minmax(0,1fr)] gap-1.5 px-1 py-2 sm:grid-cols-[minmax(0,1fr)_72px_minmax(0,1fr)] sm:gap-2 sm:px-2';
        const cells = <>{atHome ? body : <span />}{middle}{atHome ? <span /> : body}</>;
        return (
          <li key={key} data-testid={event.isCard ? 'timeline-card' : scores(event) ? 'timeline-goal' : 'timeline-event'} data-expands={expandKey(id, key)} className={cn('border-b border-row-line last:border-0', fresh.has(event.id) && 'motion-safe:animate-fade-in')}>
            {open === key ? (
              <PlayerStage player={players[event.player_id]} position={players[event.player_id]?.position} club={{ name: team.name, logoUrl: team.logo }}
                label={`Close ${event.playerName}`} onClose={() => choose(event, null)}>
                <p className="m-0 text-label font-bold uppercase text-fg-secondary">{minuteText(event)} · {what} · {team.name}{(tags.get(event.id) ?? []).map((tag) => ` · ${tag}`).join('')}</p>
                <p className="display-italic m-0 break-words text-card-title sm:text-h1">{event.playerName}</p>
                {event.assistName && <p className="m-0 text-cell text-fg-muted">{event.kind === 'sub' ? 'On' : 'Assist'}: {event.assistName}</p>}
                {scores(event) && <p className="display-italic m-0 text-stat text-accent">{event.runningHome} - {event.runningAway}</p>}
              </PlayerStage>
            ) : event.player_id ? (
              <button type="button" aria-expanded="false" onClick={() => choose(event, key)} className={cn(row, 'row-hover text-fg')}>{cells}</button>
            ) : <div className={row}>{cells}</div>}
          </li>
        );
      })}
      {over && <Chapter>Full time · {match.home_score ?? 0} - {match.away_score ?? 0}</Chapter>}
      {over && penalties && <Chapter>Penalties · {penalties}</Chapter>}
      {over && kicks.length > 0 && <Shootout kicks={kicks} home={home} away={away} cardOf={(playerId) => cardOf(playerId) ?? null} />}
      {live && <Chapter>Kick-off</Chapter>}
    </ol>
  );
}
