/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import FutCard from '../../components/players/FutCard';
import { SOFT_SPRING, Tilt, useLessMotion } from '../../components/ui/motion';
import { hasCelebrated, markCelebrated } from '../../components/celebrate/once';

// The card follows the viewer's width: the centre of the phone screen, a large stage from a laptop. While questions are
// asked on a phone it stays small so the question fits above it; with nothing to ask (signed out, or registered) it is
// the page's subject and is drawn large enough to read.
export function useCardSize(large = false) {
  const query = '(min-width: 960px)';
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && Boolean(window.matchMedia?.(query).matches));
  useEffect(() => {
    const media = window.matchMedia?.(query);
    if (!media) return undefined;
    const on = () => setWide(media.matches);
    media.addEventListener?.('change', on);
    return () => media.removeEventListener?.('change', on);
  }, []);
  return wide ? 360 : large ? 232 : 156;
}

// The applicant's card on its stage: it is held in the light, leans toward the hand, and lifts each time an answer
// lands on it. The first time someone opens a season's registration it turns in from the side; after that it is
// already there.
export function CardStage({ player, position, jersey, foot, pulse, openingKey, chip, large = false }) {
  const size = useCardSize(large);
  const less = useLessMotion();
  const [opening] = useState(() => Boolean(openingKey) && !less && !hasCelebrated(openingKey));
  useEffect(() => { if (opening) markCelebrated(openingKey); }, [opening, openingKey]);
  return (
    <div className="relative grid justify-items-center laptop:sticky laptop:top-24">
      {/* A slow light drifts behind the card, and brightens for a moment each time an answer lands. */}
      <motion.div aria-hidden="true" className="pointer-events-none absolute inset-x-0 -inset-y-6 rounded-full blur-2xl laptop:-inset-16"
        style={{ background: 'radial-gradient(closest-side, color-mix(in srgb, var(--color-accent) 24%, transparent), transparent)' }}
        animate={less ? { opacity: 0.6 } : { opacity: [0.45, 0.75, 0.45], scale: [0.96, 1.04, 0.96] }}
        transition={less ? { duration: 0 } : { duration: 7, repeat: Infinity, ease: 'easeInOut' }} />
      <motion.div key={pulse} aria-hidden="true" className="pointer-events-none absolute inset-x-0 -inset-y-6 rounded-full blur-3xl laptop:-inset-16"
        style={{ background: 'radial-gradient(closest-side, color-mix(in srgb, var(--color-accent) 30%, transparent), transparent)' }}
        initial={{ opacity: less || !pulse ? 0 : 0.9 }} animate={{ opacity: 0 }} transition={{ duration: 1.1, ease: 'easeOut' }} />
      <motion.div initial={opening ? { rotateY: -100, y: 40, opacity: 0 } : false} animate={{ rotateY: 0, y: 0, opacity: 1 }}
        transition={{ ...SOFT_SPRING, delay: 0.2 }} style={{ transformPerspective: 1200 }}>
        <Tilt idle pulse={pulse} max={size > 200 ? 12 : 8}>
          <FutCard player={player} position={position} size={size} foil live jersey={jersey ?? ''} foot={foot ?? ''} />
        </Tilt>
      </motion.div>
      {chip && <div className="relative mt-6">{chip}</div>}
    </div>
  );
}
