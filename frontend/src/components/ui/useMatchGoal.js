import { useEffect, useRef, useState } from 'react';
import { minuteLabel } from './matchSummary';

const GOAL_MS = 60_000;

// Start from the first snapshot of this match. Only increases between live snapshots announce a goal.
export function useMatchGoal({ id, status, homeScore, awayScore, home, away, minute }) {
  const last = useRef(null);
  const [goal, setGoal] = useState(null);
  const homeName = home.name;
  const awayName = away.name;

  useEffect(() => {
    const before = last.current;
    last.current = { id, status, homeScore, awayScore };
    if (status !== 'live' || before?.status !== 'live' || before.id !== id) {
      setGoal(null);
      return;
    }

    const homeScored = homeScore > before.homeScore;
    const awayScored = awayScore > before.awayScore;
    const totalIncreased = homeScore + awayScore > before.homeScore + before.awayScore;
    if (totalIncreased && (homeScored || awayScored)) {
      const time = minuteLabel(minute);
      setGoal({ id, home: homeScored, away: awayScored, text: `Goal, ${homeName} ${homeScore}–${awayScore} ${awayName}${time ? `, ${time}` : ''}` });
    } else if (homeScore !== before.homeScore || awayScore !== before.awayScore) {
      setGoal(null);
    }
  }, [id, status, homeScore, awayScore, homeName, awayName, minute]);

  useEffect(() => {
    if (!goal) return undefined;
    const timer = setTimeout(() => setGoal(null), GOAL_MS);
    return () => clearTimeout(timer);
  }, [goal]);

  return status === 'live' && goal?.id === id ? goal : null;
}
