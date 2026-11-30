/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useRef, useState } from 'react';
import { hasCelebrated, markCelebrated } from './once';

export const BURST_MS = 3200;
const isGoal = (event) => event.kind === 'goal' || event.kind === 'own_goal';

// A goal that arrives while the live match is being watched takes the screen for a moment: once for that event, never
// for goals already there when the page opened, and never again when its scorer or assist is corrected. With reduced
// motion the same words appear without moving. `events` carry playerName and the running score.
export function GoalBurst({ events, home, away, live }) {
  const known = useRef(null);
  const [shown, setShown] = useState(null);
  useEffect(() => {
    const goals = events.filter(isGoal);
    if (known.current === null) {
      known.current = new Set(goals.map((g) => g.id));
      return;
    }
    const fresh = goals.filter((g) => !known.current.has(g.id));
    fresh.forEach((g) => known.current.add(g.id));
    const latest = fresh.at(-1);
    if (!live || !latest || hasCelebrated(latest.id)) return;
    markCelebrated(latest.id);
    setShown(latest);
  }, [events, live]);
  useEffect(() => {
    if (!shown) return undefined;
    const timer = setTimeout(() => setShown(null), BURST_MS);
    return () => clearTimeout(timer);
  }, [shown]);

  // The event as it reads now, so a correction made during the moment is shown and a removed goal ends it.
  const goal = shown && events.find((e) => e.id === shown.id);
  if (!goal) return null;
  const own = goal.kind === 'own_goal';
  const scored = (goal.team_id === home.id) !== own ? home : away;
  return (
    <div role="status" className="pointer-events-none fixed inset-0 z-(--z-chrome) grid place-items-center overflow-hidden bg-black/95 motion-safe:animate-burst-veil">
      <span aria-hidden="true" className="absolute size-[60vmin] rounded-full border-2 border-accent opacity-0 motion-safe:animate-burst-ring" />
      <span aria-hidden="true" className="absolute size-[60vmin] rounded-full border border-accent opacity-0 motion-safe:animate-burst-ring [animation-delay:220ms]" />
      <button type="button" onClick={() => setShown(null)} className="pointer-events-auto relative grid justify-items-center gap-3 px-6 text-center motion-safe:animate-burst-word">
        <span className="display-italic text-[18vw] leading-none text-accent laptop:text-[160px]">{own ? 'Own goal' : 'Goal'}</span>
        <span className="display text-2xl text-fg">{goal.playerName}</span>
        <span className="text-base font-bold uppercase text-fg-secondary">{scored.name} · {goal.runningHome} - {goal.runningAway}</span>
      </button>
    </div>
  );
}
