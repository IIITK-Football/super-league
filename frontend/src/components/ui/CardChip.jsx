/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// A player as a small FUT card, wherever a player appears in a match (the pitch, the timeline rows): the card's tier
// behind the portrait, the rating and position in the corner, the number and surname under it. What the player did in
// the match is pinned on the chip as badges: goals, an own goal, cards, and coming off or on with the minute.
// With `href` the chip links to the player's page; with `onOpen` it is a button.
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import { Link } from 'react-router-dom';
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

// The badges sit on the card's own edges (the tier art has transparent margins around the card shape).
function Badges({ badges }) {
  const goals = badges.filter((b) => b.kind === 'goal').length;
  const own = badges.filter((b) => b.kind === 'own_goal').length;
  const red = badges.some((b) => b.kind === 'red');
  const yellow = !red && badges.some((b) => b.kind === 'yellow');
  const missed = badges.some((b) => b.kind === 'miss');
  const off = badges.find((b) => b.kind === 'off');
  const on = badges.find((b) => b.kind === 'on');
  return (
    <>
      {(goals > 0 || own > 0) && (
        <span aria-hidden="true" className="absolute -right-1 top-[6%] z-10 flex items-center gap-0.5 rounded-pill bg-surface-page px-1 py-0.5 text-fg shadow-[0_1px_3px_rgb(0_0_0/0.5)]">
          <BallGlyph className={own && !goals ? 'text-danger' : 'text-black'} />
          {goals + own > 1 && <span className="text-[11px] font-bold leading-none tabular-nums">{goals + own}</span>}
        </span>
      )}
      {(red || yellow) && <span aria-hidden="true" className="absolute -left-0.5 top-[6%] z-10"><CardGlyph kind={red ? 'red' : 'yellow'} /></span>}
      {missed && (
        <span aria-hidden="true" className="absolute -left-1 bottom-[8%] z-10 grid size-4 place-items-center rounded-full bg-surface-page text-danger shadow-[0_1px_3px_rgb(0_0_0/0.5)]">
          <X className="size-3" strokeWidth={3.5} />
        </span>
      )}
      {(off || on) && (
        <span aria-hidden="true" className={cn('absolute -right-1 bottom-[8%] z-10 flex items-center rounded-pill px-1 py-0.5 text-[11px] font-bold leading-none tabular-nums shadow-[0_1px_3px_rgb(0_0_0/0.5)]',
          off ? 'bg-surface-page text-fg-secondary' : 'bg-accent text-fg-on-accent')}>
          {off ? <ArrowDown className="size-3" strokeWidth={3} /> : <ArrowUp className="size-3" strokeWidth={3} />}
          {(off ?? on).minute}
        </span>
      )}
    </>
  );
}

// The card face: the tier art at its own proportions (516 by 716), with the rating and position in the card's top-left
// corner and the portrait in its middle, both inside the card shape. A player with no rating has no tier: a plain
// dark card of the same size.
function Face({ player, tier, small, children }) {
  return (
    <span className={cn('relative block aspect-[516/716] w-full shrink-0', tier ? cn('bg-[length:100%_100%] bg-no-repeat', INK[tier]) : 'rounded-[8px] bg-surface-card-2 text-fg ring-1 ring-rule')}
      style={tier ? { backgroundImage: TIERS[tier] } : undefined}>
      <span className={cn('absolute z-[1] grid justify-items-center leading-none', small ? 'left-[16%] top-[17%]' : 'left-[17%] top-[19%]')}>
        <span className={cn('display-italic tabular-nums', small ? 'text-[0.625rem]' : 'text-[0.85rem] sm:text-[0.95rem]')}>{player.overall_rating ?? (small ? '' : '–')}</span>
        {!small && player.position && <span className="text-[8px] font-bold uppercase sm:text-[9px]">{shortPosition(player.position)}</span>}
      </span>
      <span className={cn('absolute overflow-hidden', small ? 'inset-x-[24%] bottom-[14%] top-[24%]' : 'inset-x-[26%] bottom-[12%] top-[22%]')}>
        {player.image_url
          ? <img src={player.image_url} alt="" loading="lazy" className="size-full object-cover object-top" />
          : <span className={cn('grid size-full place-items-end justify-center font-bold opacity-70', small ? 'text-[0.6rem]' : 'text-sm')}>{initials(player.name)}</span>}
      </span>
      {children}
    </span>
  );
}

// `player`: { name, overall_rating, position, jersey_number, image_url }. `badges`: [{ kind, minute }].
// `compact` draws the face alone, small and decorative, for rows that already name the player (the timeline).
export function CardChip({ player, badges = [], onOpen, href, compact = false, className }) {
  const tier = tierOf(player.overall_rating);
  if (compact) {
    const face = <Face player={player} tier={tier} small />;
    // A compact chip beside a name that already links: the same link, kept out of the reading order.
    if (href) return <Link to={href} tabIndex={-1} aria-hidden="true" data-testid="card-chip" className={cn('press block w-9 shrink-0 sm:w-10', className)}>{face}</Link>;
    return <span aria-hidden="true" data-testid="card-chip" className={cn('block w-9 shrink-0 sm:w-10', className)}>{face}</span>;
  }
  const spoken = badgesSpoken(badges);
  const label = [player.jersey_number != null && `${player.jersey_number}`, player.name, player.overall_rating != null && `rated ${player.overall_rating}`, spoken].filter(Boolean).join(', ');
  const Tag = href ? Link : onOpen ? 'button' : 'div';
  return (
    <Tag data-testid="card-chip" type={onOpen && !href ? 'button' : undefined} to={href || undefined} onClick={onOpen && !href ? () => onOpen(player) : undefined}
      aria-label={href ? label : onOpen ? `${label}. Open the card` : label} role={href || onOpen ? undefined : 'img'}
      className={cn('press group relative grid w-[3.75rem] min-w-0 justify-items-center gap-0.5 bg-transparent p-0 text-fg no-underline sm:w-[4.5rem]', (onOpen || href) && 'cursor-pointer', className)}>
      <span className="block w-full transition-transform duration-200 ease-out group-hover:-translate-y-0.5">
        <Face player={player} tier={tier}><Badges badges={badges} /></Face>
      </span>
      <span className="flex w-full min-w-0 items-baseline justify-center gap-1 text-[11px] font-semibold leading-tight sm:text-note">
        {player.jersey_number != null && <span className="tabular-nums text-fg-secondary">{player.jersey_number}</span>}
        <span className="min-w-0 truncate">{surname(player.name)}</span>
      </span>
    </Tag>
  );
}
