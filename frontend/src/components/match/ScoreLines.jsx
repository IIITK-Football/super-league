/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// Under each side of the score: everyone who mattered, by name, with their minutes, in the order it happened. Goals
// (a penalty marked "pen"), own goals under the side they counted for, missed penalties, red and yellow cards. Each
// name links to the player. Never a bare count.
import { X } from 'lucide-react';
import { BallGlyph, CardGlyph } from '../ui/CardChip';
import { PlayerLink } from '../ui/EntityLink';
import { cn } from '../../utils/cn';
import { creditedTo, minuteText } from './matchStory';

const ORDER = { goal: 0, own_goal: 0, penalty_miss: 1, red: 2, yellow: 3 };
const at = (e) => (e.minute ?? 0) * 100 + (e.added_minute ?? 0);

// One line per player and kind, for the side the event counts for.
export function scoreLines(events, side, { home, away }) {
  const rows = new Map();
  for (const e of [...events].sort((a, b) => at(a) - at(b))) {
    if (!(e.kind in ORDER)) continue;
    const forSide = e.kind === 'goal' || e.kind === 'own_goal' ? creditedTo(e, home, away) : e.team_id;
    if (forSide !== side) continue;
    const key = `${e.kind}:${e.player_id ?? e.playerName}`;
    const row = rows.get(key) ?? { key, kind: e.kind, playerId: e.player_id, teamId: e.team_id, name: e.playerName, minutes: [], first: at(e) };
    row.minutes.push(`${minuteText(e)}${e.kind === 'goal' && e.detail === 'penalty' ? ' pen' : ''}`);
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => a.first - b.first || ORDER[a.kind] - ORDER[b.kind]);
}

const WORD = { goal: 'goal', own_goal: 'own goal', penalty_miss: 'missed penalty', red: 'red card', yellow: 'yellow card' };

function Glyph({ kind }) {
  if (kind === 'goal') return <BallGlyph className="text-black" />;
  if (kind === 'own_goal') return <BallGlyph className="text-danger" />;
  if (kind === 'penalty_miss') return <span aria-hidden="true" className="grid size-3.5 place-items-center rounded-full bg-surface-page text-danger"><X className="size-3" strokeWidth={3.5} /></span>;
  return <CardGlyph kind={kind} />;
}

export function ScoreLines({ events, side, home, away, scope, align = 'start' }) {
  const rows = scoreLines(events, side, { home, away });
  if (!rows.length) return <span />;
  return (
    <ul className={cn('m-0 grid min-w-0 list-none content-start gap-1.5 p-0 text-label text-fg-secondary', align === 'end' && 'justify-items-end text-right')}>
      {rows.map((r) => (
        <li key={r.key} className={cn('flex min-w-0 max-w-full items-start gap-1.5', align === 'end' && 'flex-row-reverse')}>
          <span className="mt-px shrink-0"><Glyph kind={r.kind} /></span>
          <span className="min-w-0 [overflow-wrap:anywhere]">
            <PlayerLink scope={scope} team={r.teamId} player={r.playerId} className="font-semibold text-fg">{r.name}</PlayerLink>
            {' '}<span className="tabular-nums">{r.minutes.join(', ')}</span>
            {r.kind === 'own_goal' && <span> OG</span>}
            <span className="sr-only">, {WORD[r.kind]}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
