/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import CardShowcase from '../../components/players/CardShowcase';
import { SOFT_SPRING, useLessMotion } from '../../components/ui/motion';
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
      <motion.div initial={opening ? { rotateY: -100, y: 40, opacity: 0 } : false} animate={{ rotateY: 0, y: 0, opacity: 1 }}
        transition={{ ...SOFT_SPRING, delay: 0.2 }} style={{ transformPerspective: 1200 }}>
        <CardShowcase idle pulse={pulse} size={size} player={player} position={position} live jersey={jersey ?? ''} foot={foot ?? ''} />
      </motion.div>
      {chip && <div className="relative mt-6">{chip}</div>}
    </div>
  );
}
