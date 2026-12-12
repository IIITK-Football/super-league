/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// A player as a small FUT card, wherever a player appears in a match (the pitch, the timeline rows): the card's tier
// behind the portrait, the rating and position in the corner, the number and surname under it. What the player did in
// the match is pinned on the chip as badges: goals, an own goal, cards, and coming off or on with the minute.
// With `onOpen` the chip is a button that opens the player's card in place.
import { ArrowDown, ArrowUp } from 'lucide-react';
import { shortPosition } from '../../lib/playerCard';
import { cn } from '../../utils/cn';
import { INK, TIERS, surname, tierOf } from './cardChipText';
import { badgesSpoken } from './cardChipText';

const initials = (name) => String(name || '').trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase();

// A football, drawn: a circle with the centre panel and its seams.
export function BallGlyph({ className }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className={cn('size-3.5', className)}>
      <circle cx="8" cy="8" r="7" fill="white" stroke="currentColor" strokeWidth="1.2" />
      <path d="M8 4.6 11 6.8 9.9 10.3H6.1L5 6.8Z" fill="currentColor" />
      <path d="M8 4.6V1.2M11 6.8l3.1-1M9.9 10.3l1.9 2.8M6.1 10.3l-1.9 2.8M5 6.8l-3.1-1" stroke="currentColor" strokeWidth="1" fill="none" />
    </svg>
  );
}
export function CardGlyph({ kind, className }) {
  return <span aria-hidden="true" className={cn('inline-block h-3.5 w-2.5 rounded-[2px] ring-1 ring-black/40', kind === 'red' ? 'bg-danger' : 'bg-card-yellow', className)} />;
}

function Badges({ badges }) {
  const goals = badges.filter((b) => b.kind === 'goal').length;
  const own = badges.filter((b) => b.kind === 'own_goal').length;
  const red = badges.some((b) => b.kind === 'red');
  const yellow = !red && badges.some((b) => b.kind === 'yellow');
  const off = badges.find((b) => b.kind === 'off');
  const on = badges.find((b) => b.kind === 'on');
  return (
    <>
      {(goals > 0 || own > 0) && (
        <span aria-hidden="true" className="absolute -right-1.5 -top-1.5 z-10 flex items-center gap-0.5 rounded-pill bg-surface-page px-1 py-0.5 text-fg shadow-[0_1px_3px_rgb(0_0_0/0.5)]">
          <BallGlyph className={own && !goals ? 'text-danger' : 'text-black'} />
          {goals + own > 1 && <span className="text-[11px] font-bold leading-none tabular-nums">{goals + own}</span>}
        </span>
      )}
      {(red || yellow) && <span aria-hidden="true" className="absolute -left-1 -top-1.5 z-10"><CardGlyph kind={red ? 'red' : 'yellow'} /></span>}
      {(off || on) && (
        <span aria-hidden="true" className={cn('absolute -bottom-1.5 -right-1.5 z-10 flex items-center rounded-pill px-1 py-0.5 text-[11px] font-bold leading-none tabular-nums shadow-[0_1px_3px_rgb(0_0_0/0.5)]',
          off ? 'bg-surface-page text-fg-secondary' : 'bg-accent text-fg-on-accent')}>
          {off ? <ArrowDown className="size-3" strokeWidth={3} /> : <ArrowUp className="size-3" strokeWidth={3} />}
          {(off ?? on).minute}
        </span>
      )}
    </>
  );
}

// `player`: { name, overall_rating, position, jersey_number, image_url }. `badges`: [{ kind, minute }].
export function CardChip({ player, badges = [], onOpen, className }) {
  const tier = tierOf(player.overall_rating);
  const spoken = badgesSpoken(badges);
  const label = [player.jersey_number != null && `${player.jersey_number}`, player.name, player.overall_rating != null && `rated ${player.overall_rating}`, spoken].filter(Boolean).join(', ');
  const Tag = onOpen ? 'button' : 'div';
  return (
    <Tag type={onOpen ? 'button' : undefined} onClick={onOpen ? () => onOpen(player) : undefined} aria-label={onOpen ? `${label}. Open the card` : label}
      role={onOpen ? undefined : 'img'}
      className={cn('press group relative grid w-[3.75rem] min-w-0 justify-items-center gap-1 bg-transparent p-0 text-fg sm:w-[4.5rem]', onOpen && 'cursor-pointer', className)}>
      <span className={cn('relative grid aspect-[4/5] w-full place-items-end overflow-visible rounded-[10px] bg-surface-card-2 bg-cover bg-center ring-1 ring-black/30 transition-transform duration-200 ease-out group-hover:-translate-y-0.5',
        tier ? INK[tier] : 'text-fg')} style={tier ? { backgroundImage: TIERS[tier] } : undefined}>
        <span className="absolute left-1 top-0.5 grid justify-items-center leading-none">
          <span className="display-italic text-[0.95rem] tabular-nums sm:text-base">{player.overall_rating ?? '–'}</span>
          {player.position && <span className="text-[9px] font-bold uppercase sm:text-[10px]">{shortPosition(player.position)}</span>}
        </span>
        <span className="mx-auto h-[78%] w-[78%] overflow-hidden">
          {player.image_url
            ? <img src={player.image_url} alt="" loading="lazy" className="size-full object-cover object-top" />
            : <span className="grid size-full place-items-end justify-center pb-1 text-base font-bold opacity-70">{initials(player.name)}</span>}
        </span>
        <Badges badges={badges} />
      </span>
      <span className="flex w-full min-w-0 items-baseline justify-center gap-1 text-[11px] font-semibold leading-tight sm:text-note">
        {player.jersey_number != null && <span className="tabular-nums text-fg-secondary">{player.jersey_number}</span>}
        <span className="min-w-0 truncate">{surname(player.name)}</span>
      </span>
    </Tag>
  );
}
