/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { Link } from 'react-router-dom';
import { Skeleton } from '../ui/states';
import FutCard from './FutCard';

// The one open form of a player anywhere on the site: their card beside what is worth saying about them, on one
// surface, side by side on every screen so it never grows tall. Choosing the card closes it.
// `player` is undefined while it loads and null when there is none (`fallback` stands in).
// With `href` the card is a link to that player instead.
export default function PlayerStage({ player, position, club, label, href, onClose, fallback = null, children }) {
  const Card = href ? Link : 'button';
  const act = href ? { to: href } : { type: 'button', 'aria-expanded': true, onClick: onClose };
  return (
    <div className="stage grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 rounded-card p-3 shadow-[inset_0_-1px_var(--color-accent)] sm:gap-5 sm:p-4">
      <Card {...act} aria-label={label} className="group block w-fit text-left motion-safe:animate-unfold">
        {/* One card, shown smaller on phones: the box takes the smaller size and the card is scaled into it. */}
        <span aria-hidden="true" className="block h-[170px] w-[116px] transition-[translate,scale] duration-600 ease-out-expo motion-safe:group-hover:-translate-y-1 motion-safe:group-hover:scale-[1.03] sm:h-[220px] sm:w-[150px]">
          <span className="block origin-top-left scale-[0.7733] sm:scale-100">
            {player === undefined ? <Skeleton shape="fut" delay={0} />
              : player === null ? <span className="grid h-[220px] w-[150px] place-items-center">{fallback}</span>
                : <FutCard player={player} position={position} club={club} size={150} />}
          </span>
        </span>
      </Card>
      <div className="min-w-0 self-center">{children}</div>
    </div>
  );
}
