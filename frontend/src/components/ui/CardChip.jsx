/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The squad FUT card at the match size, with event badges pinned around the art.
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import FutCard from '../players/FutCard';
import { cn } from '../../utils/cn';
import { badgesSpoken } from './cardChipText';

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
function BootGlyph() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 3h5v4l4.5 2a2 2 0 0 1 1.5 2v1H2V9l1-6ZM4 12v2m4-2v2m4-2v2" />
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
  const assist = badges.some((b) => b.kind === 'assist');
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
      {assist && (
        <span aria-hidden="true" className="absolute -right-1 top-[6%] z-10 rounded-pill bg-surface-page p-0.5 text-fg">
          <BootGlyph />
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

export function CardChip({ player, badges = [], onOpen, href, pitch = false, className }) {
  const name = player.display_name || player.name;
  const face = { player: { ...player, display_name: name }, position: player.position, jersey: player.jersey_number, club: player.club };
  const label = [
    player.jersey_number != null && String(player.jersey_number),
    name,
    player.overall_rating != null && `rated ${player.overall_rating}`,
    badgesSpoken(badges),
  ].filter(Boolean).join(', ');
  const Tag = href ? Link : onOpen ? 'button' : 'div';
  return (
    <Tag data-testid="card-chip" type={onOpen && !href ? 'button' : undefined} to={href || undefined} onClick={onOpen && !href ? () => onOpen(player) : undefined}
      aria-label={href ? label : onOpen ? `${label}. Open the card` : label} role={href || onOpen ? undefined : 'img'}
      className={cn('press relative block w-fit shrink-0 bg-transparent p-0 text-fg no-underline', (onOpen || href) && 'cursor-pointer', className)}>
      <span aria-hidden="true" className="block">
        {pitch ? <FutCard {...face} size={50} /> : <FutCard {...face} size={60} />}
        <Badges badges={badges} />
      </span>
    </Tag>
  );
}
