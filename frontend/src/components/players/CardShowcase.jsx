/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { motion } from 'motion/react';
import { Tilt, useLessMotion } from '../ui/motion';
import FutCard from './FutCard';

// A FUT card as the subject of the place it is on: foil catching the light, leaning toward the hand, a slow light
// behind it. Used wherever one large card is shown (a player's page, an opened squad or lineup card, the card editors,
// the registration stage). Small cards in lists stay flat. With less motion the card is simply held still.
// `pulse` lifts the card and brightens the light each time it changes; `idle` lets the card drift on its own;
// `light={false}` leaves out the glow where the surroundings already have one. Every other prop goes to the card.
export default function CardShowcase({ pulse, idle = false, light = true, max, size, className, ...card }) {
  const less = useLessMotion();
  const lean = max ?? ((size ?? 260) > 200 ? 18 : 10);
  return (
    <div className={`relative grid w-fit justify-items-center${className ? ` ${className}` : ''}`}>
      {light && (
        <>
          <motion.div aria-hidden="true" data-card-light="" className="pointer-events-none absolute inset-x-0 -inset-y-6 rounded-full blur-2xl laptop:-inset-y-12"
            style={{ background: 'radial-gradient(closest-side, color-mix(in srgb, var(--color-accent) 24%, transparent), transparent)' }}
            animate={less ? { opacity: 0.6 } : { opacity: [0.45, 0.75, 0.45], scale: [0.96, 1.04, 0.96] }}
            transition={less ? { duration: 0 } : { duration: 7, repeat: Infinity, ease: 'easeInOut' }} />
          {pulse !== undefined && (
            <motion.div key={pulse} aria-hidden="true" className="pointer-events-none absolute inset-x-0 -inset-y-6 rounded-full blur-3xl laptop:-inset-y-12"
              style={{ background: 'radial-gradient(closest-side, color-mix(in srgb, var(--color-accent) 30%, transparent), transparent)' }}
              initial={{ opacity: less || !pulse ? 0 : 0.9 }} animate={{ opacity: 0 }} transition={{ duration: 1.1, ease: 'easeOut' }} />
          )}
        </>
      )}
      <div className="relative">
        <Tilt idle={idle} pulse={pulse} max={max ?? lean}>
          <FutCard size={size} foil {...card} />
        </Tilt>
      </div>
    </div>
  );
}
