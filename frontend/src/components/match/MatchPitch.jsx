/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// Both starting XIs on one pitch (SL-124): the away side in the top half with its goalkeeper at the top, the home side
// in the bottom half with its goalkeeper at the bottom, each player a FUT chip with what they did pinned on it. Each
// side's rating (the XI's average) sits in its corner. A chip opens the player's card. The pitch is drawn in grey
// hairlines on the page's dark ground; nothing scrolls sideways at 320px.
import { pitchRows } from '../lineup/formation';
import { CardChip } from '../ui/CardChip';
import { xiRating } from './badges';

function Half({ team, formation, slots, badges, onOpen, flip }) {
  const bySlot = new Map((slots ?? []).map((s) => [s.slot, s]));
  const rows = pitchRows(formation);
  const ordered = flip ? [...rows].reverse() : rows;
  return (
    <div role="group" aria-label={`${team.name}${formation ? `, ${formation.key}` : ''}`} className="relative grid min-h-[44%] content-evenly gap-3 py-4">
      {ordered.map((row) => (
        <div key={row.name + row.slots[0]} className="flex min-w-0 justify-evenly gap-1 px-1">
          {row.slots.map((slot) => {
            const s = bySlot.get(slot);
            if (!s) return <span key={slot} aria-hidden="true" className="w-[3.75rem] sm:w-[4.5rem]" />;
            const player = { id: s.player_id, name: s.name, overall_rating: s.overall_rating, position: s.position, jersey_number: s.jersey_number, image_url: s.image_url, attributes: s.attributes };
            return <CardChip key={slot} player={player} badges={badges.get(s.player_id) ?? []} onOpen={onOpen} />;
          })}
        </div>
      ))}
    </div>
  );
}

function Rating({ team, value, className }) {
  if (value === null) return null;
  return (
    <p className={`absolute z-10 m-0 grid justify-items-center leading-none ${className}`} aria-label={`${team.name} rating ${value}`}>
      <span aria-hidden="true" className="display-italic text-xl tabular-nums text-fg">{value}</span>
      <span aria-hidden="true" className="text-[10px] font-bold uppercase tracking-[0.04em] text-fg-secondary">{team.short}</span>
    </p>
  );
}

// `sides`: { home, away }, each { team: { name, short }, formation, slots } with slots from the line-ups read.
export function MatchPitch({ sides, badges, onOpen }) {
  const { home, away } = sides;
  return (
    <section aria-label="Line-ups on the pitch" className="relative overflow-hidden rounded-card border border-rule bg-surface-card">
      {/* The markings: touchlines, halfway line, centre circle and both penalty areas, as hairlines. */}
      <svg aria-hidden="true" viewBox="0 0 100 150" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 size-full text-rule">
        <g fill="none" stroke="currentColor" strokeWidth="0.4" vectorEffect="non-scaling-stroke">
          <rect x="3" y="3" width="94" height="144" />
          <line x1="3" y1="75" x2="97" y2="75" />
          <ellipse cx="50" cy="75" rx="13" ry="9" />
          <rect x="22" y="3" width="56" height="20" />
          <rect x="36" y="3" width="28" height="7" />
          <rect x="22" y="127" width="56" height="20" />
          <rect x="36" y="140" width="28" height="7" />
        </g>
      </svg>
      <Rating team={away.team} value={xiRating(away.slots)} className="right-3 top-3" />
      <Rating team={home.team} value={xiRating(home.slots)} className="bottom-3 left-3" />
      <div className="relative grid min-h-[34rem] content-between sm:min-h-[40rem]">
        <Half team={away.team} formation={away.formation} slots={away.slots} badges={badges} onOpen={onOpen} flip />
        <Half team={home.team} formation={home.formation} slots={home.slots} badges={badges} onOpen={onOpen} />
      </div>
    </section>
  );
}

// The one-line legend under the pitch.
export function PitchLegend() {
  return (
    <p className="m-0 flex flex-wrap items-center gap-x-4 gap-y-1 text-note text-fg-secondary">
      <span>Tap a player for their card.</span>
      <span>Goals, cards and substitutions are pinned on the player.</span>
    </p>
  );
}
