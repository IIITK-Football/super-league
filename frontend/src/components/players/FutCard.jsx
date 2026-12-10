import { Shield } from 'lucide-react';
import { CARD_STATS, canonicalAttributes, catalogStyle, shortPosition, statValue } from '../../lib/playerCard';
import { Crest } from '../ui/Crest';
import { Odometer } from '../ui/motion/Odometer';
import { TypeOn } from '../ui/motion/TypeOn';
import styles from '../PlayerProfile.module.css';

// The player's FUT card, shared by the Clubs player page and the dictator's Teams & Rosters forms. It shows the
// reusable player identity (portrait, name, overall rating, card stats, the play style's icon). `position` is
// optional season context for the corner (the Clubs page shows it); the dictator forms show season data beside the
// card instead. `player` may be a saved player or an unsaved draft.
// `details` adds the preferred foot and play style under the card (the dictator forms use it).
// `portrait` previews a picture that is not saved yet: { url, status: 'local' | 'uploading' | 'failed' }.
// Empty values show as a dash: the card never invents a number.
// `foil` lays a sheen over the artwork that catches the light from a surrounding Tilt (--glare-x, --glare-y, --glare).
// `live` rolls the rating and stats when they change and types the name on, for a card that fills in as it is watched.
const PORTRAIT_NOTES = {
  local: 'New picture: not saved yet',
  uploading: 'Uploading the new picture...',
  failed: 'The new picture did not save',
};

export const cardBackground = (rating) => {
  const num = parseInt(rating, 10) || 50;
  if (num >= 85) return "url('/gold.png')";
  if (num >= 70) return "url('/silver.png')";
  return "url('/bronze.png')";
};
const cardTextColor = (rating) => {
  const num = parseInt(rating, 10) || 50;
  if (num >= 85) return 'text-amber-950';
  if (num >= 70) return 'text-zinc-900';
  return 'text-orange-950';
};

/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// Measured from the card artwork (all three): the shield runs from 46 to 353 of the card's 380px, its divider is at
// 241, and it narrows to its point from about 322. The portrait rests on the divider; the name, the numbers and the
// club's mark sit under it.
const DIVIDER = 241;

// `jersey` and `foot` (registration) add the shirt number and the stronger foot under the position.
export default function FutCard({ player, position, portrait, details = false, size, club, foil = false, live = false, jersey, foot }) {
  if (!player) return null;
  const code = shortPosition(position);
  const attributes = canonicalAttributes(player.attributes);
  const rating = player.overall_rating === '' || player.overall_rating == null ? null : Number(player.overall_rating);
  const text = cardTextColor(rating);
  const name = String(player.display_name || player.first_name || player.last_name || '').trim();
  const fullName = String(player.display_name || '').trim() || [player.first_name, player.last_name].map((p) => String(p || '').trim()).filter(Boolean).join(' ') || 'Unnamed player';
  const image = portrait?.url || player.image_url;
  const style = catalogStyle(attributes.playStyle);
  const noDrag = { onContextMenu: (e) => e.preventDefault(), draggable: 'false' };
  const figure = (v) => (live ? <Odometer value={v ?? '—'} /> : v ?? '—');
  const art = cardBackground(rating);

  return (
    <figure aria-label={`FUT card: ${fullName}`} className="m-0 grid justify-items-center gap-2">
      {/* `size` is the shown width in pixels; the card keeps its own 260 by 380 layout and is scaled as a whole. */}
      <div style={size ? { width: size, height: (size * 380) / 260 } : undefined}>
      <div className={`relative w-max ${size && size < 60 ? '' : 'drop-shadow-2xl'}`}
        style={size ? { transform: `scale(${size / 260})`, transformOrigin: 'top left' } : undefined}>
        <div className="relative z-10 h-[380px] w-[260px] select-none overflow-hidden bg-center bg-no-repeat"
          style={{ backgroundImage: art, backgroundSize: '100% 100%', transition: 'background-image 480ms' }}>
          <div className={`absolute left-[16%] top-[22%] z-10 flex flex-col items-start ${text}`}>
            <span className="text-4xl font-black leading-none tabular-nums" data-testid="card-rating">{figure(rating)}</span>
            <span data-slot="position">{code && (live ? <TypeOn key={code} text={code} className="text-sm font-bold uppercase tracking-wider" stagger={0.05} />
              : <span className="text-sm font-bold uppercase tracking-wider">{code}</span>)}</span>
            {jersey !== undefined && <span data-slot="jersey" className="mt-1 text-xs font-black tabular-nums">{jersey ? (live ? <TypeOn key={jersey} text={`#${jersey}`} stagger={0.05} /> : `#${jersey}`) : ''}</span>}
            {foot !== undefined && <span data-slot="foot" className="text-[10px] font-bold uppercase">{foot ? (live ? <TypeOn key={foot} text={`${foot[0]}F`} /> : `${foot[0]}F`) : ''}</span>}
          </div>
          <div className="absolute left-0 top-[68px] flex w-full items-end justify-center" style={{ height: DIVIDER - 68 }}>
            {image
              ? <img src={image} alt={`${fullName} portrait`} loading="lazy" decoding="async" className="h-full w-[176px] select-none object-contain object-bottom" {...noDrag} />
              : <Shield aria-hidden="true" className={`mb-1 h-[140px] w-auto opacity-40 ${text}`} />}
          </div>
          <div className={`absolute left-0 w-full px-8 text-center ${text}`} style={{ top: DIVIDER + 4 }}>
            <div className="truncate text-[15px] font-black uppercase leading-[18px] tracking-wide">{live && name ? <TypeOn text={name} stagger={0.02} /> : name || '—'}</div>
          </div>
          <div className={`absolute left-0 w-full px-8 ${text}`} style={{ top: DIVIDER + 25 }}>
            <dl className={`m-0 text-center ${styles.cardStatsGrid}`}>
              {CARD_STATS.map(({ key, short }) => (
                <div key={key} className="grid grid-rows-2 justify-items-center">
                  <dt className="text-[9px] font-bold opacity-80">{short}</dt>
                  <dd className="m-0 text-[15px] font-black leading-none">{figure(statValue(attributes, key))}</dd>
                </div>
              ))}
            </dl>
          </div>
          {/* The club's small mark under the numbers, in a box that fits a square, tall or wide logo whole. */}
          {club?.name && (
            <span title={club.name} data-testid="card-club" className="absolute left-1/2 grid h-[15px] w-[22px] -translate-x-1/2 place-items-center" style={{ top: DIVIDER + 63 }}>
              {club.logoUrl
                ? <img src={club.logoUrl} alt="" loading="lazy" decoding="async" className="max-h-full max-w-full object-contain" {...noDrag} />
                : <Crest name={club.name} color={club.color} size={15} />}
            </span>
          )}
        </div>
        {/* The foil: a band of light and a glare that follow the hand, cut to the card's own outline. */}
        {foil && <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[15] h-[380px] w-[260px] mix-blend-color-dodge"
          style={{ maskImage: art, WebkitMaskImage: art, maskSize: '100% 100%', WebkitMaskSize: '100% 100%', opacity: 'var(--glare, 0)',
            background: 'radial-gradient(circle at var(--glare-x, 50%) var(--glare-y, 50%), color-mix(in srgb, var(--color-fg) 55%, transparent), transparent 42%), linear-gradient(115deg, transparent 30%, color-mix(in srgb, var(--color-accent) 40%, transparent) 45%, color-mix(in srgb, var(--color-fg) 25%, transparent) 50%, color-mix(in srgb, var(--color-accent) 20%, transparent) 56%, transparent 70%)',
            backgroundSize: '100% 100%, 260% 260%', backgroundPosition: 'center, var(--glare-x, 50%) var(--glare-y, 50%)' }} />}
        {style && <img src={style.imageUrl} alt={style.name}
          className="absolute left-[26px] top-[48%] z-20 h-8 w-8 -translate-x-1/2 -translate-y-1/2 object-contain" {...noDrag} />}
      </div>
      </div>
      {details && <figcaption className="max-w-[260px] text-center text-xs text-zinc-400">
        <span>Preferred foot: {attributes.bio?.preferredFoot || 'not set'}</span><br />
        <span>Play style: {style?.name || 'not set'}</span>
      </figcaption>}
      {portrait?.status && <figcaption className={`text-xs ${portrait.status === 'failed' ? 'text-red-300' : 'text-amber-200'}`}>{PORTRAIT_NOTES[portrait.status]}</figcaption>}
    </figure>
  );
}
/* eslint-enable react/prop-types */
