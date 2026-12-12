/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { matchPath } from '../../lib/routes';
import { useState } from 'react';
import { DayStepper } from './DayStepper';
import { ResultCard } from './ResultCard';
import { matchDays, openingDay } from './matchDays';
import { EmptyState } from './states';

// The one way matches are listed anywhere on the site: a match day at a time, opening on the live or next day.
// `scope` names what is listed (a season, a club's season), so the shown day starts again when it changes.
export function MatchDays({ matches, scope, quietGoals, empty = 'No fixtures this season.', matchHref = (match) => matchPath(match.id) }) {
  const [day, setDay] = useState({ scope: null, at: null });
  const days = matchDays(matches);
  if (!days.length) return <EmptyState body={empty} />;
  const at = day.scope === scope && day.at !== null && day.at < days.length ? day.at : openingDay(days);
  return (
    <div className="grid gap-4">
      <DayStepper days={days} value={at} onChange={(next) => setDay({ scope, at: next })} />
      {days[at]?.matches.map((match) => <ResultCard key={match.id} match={match} href={matchHref(match)} announceGoals={!quietGoals?.includes(match.id)} />)}
    </div>
  );
}
