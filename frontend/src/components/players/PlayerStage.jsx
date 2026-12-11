/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { Link } from 'react-router-dom';
import { cn } from '../../utils/cn';
import { Skeleton } from '../ui/states';
import CardShowcase from './CardShowcase';

// One card, shown at the size the place calls for: the box takes the shown size and the card is scaled into it.
const SIZES = {
  compact: { box: 'h-[170px] w-[116px] sm:h-[220px] sm:w-[150px]', scale: 'scale-[0.7733] sm:scale-100', card: 150 },
  large: { box: 'h-[205px] w-[140px] min-[360px]:h-[246px] min-[360px]:w-[168px] sm:h-[322px] sm:w-[220px] laptop:h-[409px] laptop:w-[280px]', scale: 'scale-[0.5385] min-[360px]:scale-[0.6462] sm:scale-[0.8462] laptop:scale-[1.0769]', card: 260 },
};

// The one open form of a player anywhere on the site, on one surface. Choosing the card closes it, or with `href`
// leads to that player. Beside leader boards and the timeline it is compact: the card with what is worth saying about
// them. `wide` is a player in full: a larger card in one contained block; the children are who they are (beside the
// card) and their details (under both on phones, beside the card on laptops). `player` is undefined while it loads and null when there is none (`fallback` stands in).
export default function PlayerStage({ player, position, club, label, href, onClose, fallback = null, wide = false, children }) {
  const Card = href ? Link : 'button';
  const act = href ? { to: href } : { type: 'button', 'aria-expanded': true, onClick: onClose };
  const size = SIZES[wide ? 'large' : 'compact'];
  return (
    <div className={cn('stage grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 rounded-card p-3 shadow-[inset_0_-1px_var(--color-accent)] sm:gap-5 sm:p-4',
      wide && 'mx-auto w-full max-w-[960px] gap-y-4 laptop:gap-x-8 laptop:p-6')}>
      <Card {...act} className={cn('group block w-fit text-left motion-safe:animate-unfold', wide && 'self-center laptop:row-span-2 laptop:self-start')}>
        {/* The name is text inside the control, not an aria-label: the card drawn beside it is for the eye only. */}
        <span className="sr-only">{label}</span>
        <span data-card="" aria-hidden="true" className={cn('block transition-[translate,scale] duration-600 ease-out-expo motion-safe:group-hover:-translate-y-1 motion-safe:group-hover:scale-[1.03]', size.box)}>
          <span className={cn('block origin-top-left', size.scale)}>
            {player === undefined ? <Skeleton shape="fut" delay={0} />
              : player === null ? <span className="grid h-[220px] w-[150px] place-items-center">{fallback}</span>
                : <CardShowcase light={false} player={player} position={position} club={club} size={size.card} />}
          </span>
        </span>
      </Card>
      {wide ? children : <div className="min-w-0 self-center">{children}</div>}
    </div>
  );
}
