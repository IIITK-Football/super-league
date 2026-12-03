/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useState } from 'react';
import FutCard from '../../components/players/FutCard';
import { hasCelebrated, markCelebrated } from '../../components/celebrate/once';

export const SIGN_MS = 2400;

// The card follows the viewer's width: 168px on phones, the full 260px from a laptop.
function useCardSize() {
  const query = '(min-width: 960px)';
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia?.(query).matches);
  useEffect(() => {
    const media = window.matchMedia?.(query);
    if (!media) return undefined;
    const on = () => setWide(media.matches);
    media.addEventListener('change', on);
    return () => media.removeEventListener('change', on);
  }, []);
  return wide ? 260 : 168;
}

// The applicant's own card. It starts blank and fills in as they answer; a returning player sees their real card.
export function SigningCard({ player, position }) {
  const size = useCardSize();
  return <div className="laptop:sticky laptop:top-24"><FutCard player={player} position={position} size={size} /></div>;
}

// The one authored moment of registration (owner, 2026-12-03): when an application is confirmed the card lands and the
// word "Signed" settles under it. About two seconds, once for this registration, a tap ends it, and with reduced motion
// the same words are simply shown.
export function SigningMoment({ id, player, position, line, onDone }) {
  const [open, setOpen] = useState(() => Boolean(id) && !hasCelebrated(id));
  useEffect(() => {
    if (!open) return undefined;
    markCelebrated(id);
    const timer = setTimeout(() => { setOpen(false); onDone?.(); }, SIGN_MS);
    return () => clearTimeout(timer);
  }, [open, id, onDone]);
  if (!open) return null;
  const close = () => { setOpen(false); onDone?.(); };
  return (
    <div role="status" aria-label="Signed" className="fixed inset-0 z-(--z-chrome) grid place-items-center overflow-hidden bg-black/95 motion-safe:animate-fade-in">
      <button type="button" onClick={close} className="relative grid justify-items-center gap-5 px-6 text-center">
        <span className="motion-safe:animate-sign-card"><FutCard player={player} position={position} size={220} /></span>
        <span className="display-italic text-h1 leading-none text-accent motion-safe:animate-sign-word laptop:text-h1-lg">Signed</span>
        {line && <span className="text-base font-bold uppercase text-fg-secondary motion-safe:animate-sign-word">{line}</span>}
      </button>
    </div>
  );
}
