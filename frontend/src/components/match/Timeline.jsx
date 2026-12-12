/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The Timeline tab (owner's pick, 2026-12-12: the match bar with the halves as chapters). On top, the match bar: every
// moment as a mark on the line from kick-off to full time, home above and away below; a mark jumps to its moment.
// Under it, one chapter per half (and extra time), each headed with the score it ended on. Down the middle runs the
// minute line; each moment sits on its team's side (home left, away right) with what happened, the full names as
// links, and the players in it as their full-size FUT cards carrying the same badges as on the pitch (the scorer and
// the assist maker, the player on and the one off, the player booked). While live, the current half and its newest
// moment come first. The shoot-out follows, round by round.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import { playerPath } from '../../lib/routes';
import { BallGlyph, CardChip, CardGlyph } from '../ui/CardChip';
import { PlayerLink } from '../ui/EntityLink';
import { useMatchClock } from '../ui/LiveClock';
import { cn } from '../../utils/cn';
import { KickMark } from './KickMark';
import { goalTags, minuteText } from './matchStory';

const HOW = { penalty: 'pen', free_kick: 'free kick', header: 'header' };
const isScoring = (e) => e.kind === 'goal' || e.kind === 'own_goal';
export const eventWord = (e) => ({ yellow: 'Yellow card', red: 'Red card', sub: 'Substitution', penalty_miss: 'Missed penalty', own_goal: 'Own goal' }[e.kind] ?? 'Goal');

function Glyph({ event, className }) {
  if (event.kind === 'yellow' || event.kind === 'red') return <CardGlyph kind={event.kind} className={className} />;
  if (event.kind === 'sub') return null;
  if (event.kind === 'penalty_miss') return <X aria-hidden="true" className={cn('size-3.5 text-danger', className)} strokeWidth={3} />;
  return <BallGlyph className={cn(event.kind === 'own_goal' ? 'text-danger' : 'text-black', className)} />;
}

// The players in a moment as cards, each with the badge for what they did in it. The assist maker has no badge.
function cast(event, preview) {
  const minute = minuteText(event);
  if (event.kind === 'sub') return [[event.assist_player_id, event.assistName, [{ kind: 'on', minute }]], [event.player_id, event.playerName, [{ kind: 'off', minute }]]];
  const kind = event.kind === 'penalty_miss' ? 'miss' : event.kind;
  return [[event.player_id, event.playerName, [{ kind, minute }]], ...(event.kind === 'goal' ? [[event.assist_player_id, event.assistName, preview ? [{ kind: 'assist' }] : []]] : [])];
}

function Row({ event, atHome, ctx, refFor, highlight }) {
  const link = (id, name) => <PlayerLink scope={ctx.scope} team={event.team_id} player={id}>{name}</PlayerLink>;
  const tags = ctx.tags.get(event.id) ?? [];
  const what = [eventWord(event), event.kind === 'goal' && HOW[event.detail]].filter(Boolean).join(' · ');
  const preview = ctx.previewLayout;
  const castMembers = cast(event, preview);
  const people = castMembers.filter(([id]) => id);
  const unnamed = castMembers.filter(([id, name]) => !id && name);
  const side = (
    <div className={cn('grid min-w-0 content-start gap-1.5', atHome ? 'justify-items-end text-right' : 'justify-items-start text-left')}>
      <p className={cn('m-0 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1', atHome && 'flex-row-reverse')}>
        {!preview && <Glyph event={event} className="shrink-0" />}
        {!preview && event.kind === 'sub' && <span aria-hidden="true" className="flex shrink-0 text-fg-secondary"><ArrowUp className="size-3.5 text-accent" strokeWidth={3} /><ArrowDown className="-ml-1 size-3.5 text-danger" strokeWidth={3} /></span>}
        <span className="text-label font-bold uppercase text-fg-secondary">{what}</span>
      </p>
      {tags.length > 0 && <p className="m-0 text-label font-bold uppercase text-accent">{tags.join(' · ')}</p>}
      {!preview && <p className="m-0 grid min-w-0 gap-0.5">
        {event.kind === 'sub' ? (
          <>
            <span className="text-cell font-semibold text-fg [overflow-wrap:anywhere]"><span className="sr-only">On: </span>{link(event.assist_player_id, event.assistName)}</span>
            <span className="text-note text-fg-secondary [overflow-wrap:anywhere]"><span className="sr-only">Off: </span>for {link(event.player_id, event.playerName)}</span>
          </>
        ) : (
          <>
            <span className="text-cell font-semibold text-fg [overflow-wrap:anywhere]">{event.player_id ? link(event.player_id, event.playerName) : event.playerName}</span>
            {event.kind === 'goal' && event.assistName && <span className="text-note text-fg-secondary [overflow-wrap:anywhere]">assist {link(event.assist_player_id, event.assistName)}</span>}
          </>
        )}
      </p>}
      {preview && unnamed.map(([, name], index) => (
        <p key={index} className="m-0 text-cell [overflow-wrap:anywhere]">{name}</p>
      ))}
      {people.length > 0 && (
        <div className={cn('flex flex-wrap gap-2 pt-1', preview === 'stacked' && 'flex-col', atHome ? 'items-end justify-end' : 'items-start justify-start')}>
          {people.map(([id, name, badges]) => {
            const card = ctx.cards?.[id];
            return (
              <CardChip key={id} badges={badges} href={playerPath(ctx.scope?.division, ctx.scope?.season, event.team_id, id)}
                player={{ name, overall_rating: card?.overall_rating, position: card?.position, jersey_number: card?.jersey_number ?? (id === event.player_id ? event.playerNumber : undefined), image_url: card?.image_url, attributes: card?.attributes }} />
            );
          })}
        </div>
      )}
    </div>
  );
  return (
    <li ref={refFor} data-testid={isScoring(event) ? 'timeline-goal' : event.kind === 'yellow' || event.kind === 'red' ? 'timeline-card' : 'timeline-event'}
      className={cn('relative scroll-mt-24 rounded-[10px] transition-colors duration-500', highlight && 'bg-accent/10')}>
      <div className="grid grid-cols-[minmax(0,1fr)_3rem_minmax(0,1fr)] items-start gap-2 py-3">
        {atHome ? side : <span />}
        <span className="relative z-[1] grid justify-items-center gap-0.5 rounded-pill bg-surface-card py-1 ring-1 ring-rule">
          <span className="display-italic whitespace-nowrap text-note tabular-nums text-fg-secondary">{minuteText(event)}</span>
          {isScoring(event) && <span className="display-italic whitespace-nowrap text-cell tabular-nums text-accent">{event.runningHome}-{event.runningAway}</span>}
        </span>
        {atHome ? <span /> : side}
      </div>
    </li>
  );
}

function LiveLabel({ match }) {
  const clock = useMatchClock(match);
  return <>Live · {match.period && match.period !== 'not_started' ? clock.label : `${String(match.minute ?? '').replace(/['′]$/, '')}′`}</>;
}

// The match bar: every moment at its minute, home above the line and away below.
function MatchBar({ moments, home, away, half, length, onPick }) {
  const x = (e) => `${Math.min(97, Math.max(3, ((Math.min(e.minute ?? 0, length) + (e.added_minute ? 0.6 : 0)) / length) * 100))}%`;
  const dot = (e) => (isScoring(e) ? 'size-2.5 rounded-full bg-accent'
    : e.kind === 'red' ? 'h-3 w-2 rounded-[2px] bg-danger' : e.kind === 'yellow' ? 'h-3 w-2 rounded-[2px] bg-card-yellow'
      : e.kind === 'penalty_miss' ? 'size-2.5 rounded-full border-2 border-danger' : 'size-2 rounded-full bg-fg-muted');
  return (
    <div aria-label="The match at a glance" role="group" className="grid gap-1 px-1">
      <div className="relative h-16">
        <span aria-hidden="true" className="absolute inset-x-0 top-1/2 h-px bg-rule" />
        <span aria-hidden="true" className="absolute top-1/2 h-2.5 w-px -translate-y-1/2 bg-fg-muted" style={{ left: `${(half / length) * 100}%` }} />
        {length > 2 * half && <span aria-hidden="true" className="absolute top-1/2 h-2.5 w-px -translate-y-1/2 bg-fg-muted" style={{ left: `${((2 * half) / length) * 100}%` }} />}
        {moments.map((e) => (
          <button key={e.id} type="button" onClick={() => onPick(e)} style={{ left: x(e) }}
            aria-label={`${minuteText(e)}, ${eventWord(e)}, ${e.kind === 'sub' ? e.assistName : e.playerName}`}
            className={cn('press absolute grid size-7 -translate-x-1/2 place-items-center rounded-full', e.team_id === home.id ? 'top-0' : 'bottom-0')}>
            <span aria-hidden="true" className={cn('block', dot(e))} />
          </button>
        ))}
      </div>
      <div aria-hidden="true" className="grid grid-cols-3 text-note font-bold uppercase text-fg-muted">
        <span>{home.short || home.name} ↑</span>
        <span className="text-center tabular-nums">{half}′</span>
        <span className="text-right">{away.short || away.name} ↓</span>
      </div>
    </div>
  );
}

// The shoot-out kick by kick: each round's two takers side by side, with the mark and the linked name.
function Shootout({ kicks, home, away, scope }) {
  const homeKicks = kicks.filter((k) => k.team_id === home.id);
  const awayKicks = kicks.filter((k) => k.team_id === away.id);
  const rounds = Math.max(homeKicks.length, awayKicks.length);
  const scored = (list) => list.filter((k) => k.kick_scored).length;
  const taker = (k, team, atHome) => (k ? (
    <span className={cn('flex min-w-0 items-center gap-2', atHome && 'flex-row-reverse text-right')}>
      <KickMark scored={k.kick_scored} className="size-6 shrink-0" />
      <span className="min-w-0 text-cell [overflow-wrap:anywhere]">
        <PlayerLink scope={scope} team={team.id} player={k.player_id}>{k.playerName}</PlayerLink>
        <span className="sr-only">, {k.kick_scored ? 'scored' : 'missed'}</span>
      </span>
    </span>
  ) : <span />);
  return (
    <section aria-label="Shoot-out" data-testid="timeline-shootout" className="grid gap-1">
      <Chapter title="Shoot-out" score={`${scored(homeKicks)} - ${scored(awayKicks)}`} />
      <ol className="m-0 grid list-none p-0">
        {Array.from({ length: rounds }, (_, i) => (
          <li key={i} className="grid grid-cols-[minmax(0,1fr)_3.5rem_minmax(0,1fr)] items-center gap-2 py-1.5">
            {taker(homeKicks[i], home, true)}
            <span className="display-italic text-center text-note tabular-nums text-fg-muted">{i + 1}</span>
            {taker(awayKicks[i], away, false)}
          </li>
        ))}
      </ol>
    </section>
  );
}

function Chapter({ title, score, live = false }) {
  return (
    <h2 className="m-0 flex items-baseline justify-between gap-3 border-b border-row-line px-1 pb-2 pt-3">
      <span className={cn('text-label font-bold uppercase', live ? 'text-accent' : 'text-fg-secondary')}>{title}</span>
      {score && <span className="display-italic text-base tabular-nums text-fg">{score}</span>}
    </h2>
  );
}

// `cards`: the match's player cards by id. `scope`: { division, season } for the links.
export function Timeline({ events, kicks = [], home, away, match, scope, cards = {}, previewLayout }) {
  const live = match.status === 'live';
  const over = match.status === 'completed';
  const tags = useMemo(() => goalTags(events, { home: home.id, away: away.id, over }), [events, home.id, away.id, over]);
  const [lit, setLit] = useState(null);
  const rows = useRef(new Map());
  useEffect(() => { if (!lit) return undefined; const t = setTimeout(() => setLit(null), 1600); return () => clearTimeout(t); }, [lit]);

  const half = match.half_minutes || 45;
  const moments = events.filter((e) => e.kind !== 'half_time');
  const extra = moments.some((e) => (e.minute ?? 0) > 2 * half);
  const length = 2 * half + (extra ? 2 * (match.extra_half_minutes || 15) : 0);
  const chapters = [
    { name: 'First half', test: (e) => (e.minute ?? 0) <= half },
    { name: 'Second half', test: (e) => (e.minute ?? 0) > half && (e.minute ?? 0) <= 2 * half },
    { name: 'Extra time', test: (e) => (e.minute ?? 0) > 2 * half },
  ].map((c) => ({ ...c, events: moments.filter(c.test) })).filter((c) => c.events.length);
  const shown = live ? [...chapters].reverse() : chapters;
  const ctx = { scope, cards, tags, previewLayout: ['paired', 'stacked'].includes(previewLayout) ? previewLayout : null };
  const pick = (e) => {
    setLit(e.id);
    rows.current.get(e.id)?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  };

  return (
    <div data-timeline-preview={ctx.previewLayout ?? undefined} className="grid gap-3 rounded-card bg-surface-card px-3 py-3 sm:px-5">
      {moments.length > 0 && <MatchBar moments={moments} home={home} away={away} half={half} length={length} onPick={pick} />}
      {shown.map((c, i) => {
        const last = c.events[c.events.length - 1];
        const current = live && i === 0;
        const list = current ? [...c.events].reverse() : c.events;
        return (
          <section key={c.name} aria-label={c.name} className="grid">
            <Chapter title={current ? <LiveLabel match={match} /> : c.name} score={current ? null : `${last.runningHome} - ${last.runningAway}`} live={current} />
            <ol className="relative m-0 grid list-none p-0 before:absolute before:inset-y-0 before:left-1/2 before:w-px before:-translate-x-1/2 before:bg-rule">
              {list.map((e) => (
                <Row key={e.id} event={e} atHome={e.team_id === home.id} ctx={ctx} highlight={lit === e.id}
                  refFor={(el) => (el ? rows.current.set(e.id, el) : rows.current.delete(e.id))} />
              ))}
            </ol>
          </section>
        );
      })}
      {kicks.length > 0 && <Shootout kicks={kicks} home={home} away={away} scope={scope} />}
    </div>
  );
}
