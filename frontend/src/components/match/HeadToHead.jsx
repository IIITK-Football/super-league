/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The H2H tab (SL-124): the two teams' earlier meetings, in any public season, newest first, with the record across
// them. Each meeting opens its own match page.
import { useEffect, useRef, useState } from 'react';
import { readMeetings, record } from './headToHeadData';
import { EmptyState, ErrorState, ResultCard, Skeleton } from '../ui';

const SIDE = (team) => ({ id: team?.id, name: team?.name ?? 'TBD', shortName: team?.short_name || null, logoUrl: team?.logo_url });

// The earlier meetings, so the page knows whether the tab has anything to show: `given` with the page's own answer,
// read directly (once) only when the page has none.
export function useMeetings(matchId, homeId, awayId, given) {
  const [state, setState] = useState({ meetings: null, failed: false });
  const [retry, setRetry] = useState(0);
  // The last answer given for this match is kept, so one refresh without it does not take the tab away.
  const kept = useRef(null);
  if (given) kept.current = { matchId, meetings: given };
  const held = kept.current && kept.current.matchId === matchId ? kept.current.meetings : null;
  // The first answer (from the page call) stays good while the match is watched.
  const answered = Boolean(given ?? held);
  useEffect(() => {
    if (answered || !matchId || !homeId || !awayId) return undefined;
    const controller = new AbortController();
    readMeetings(matchId, homeId, awayId, controller.signal)
      .then((meetings) => { if (!controller.signal.aborted) setState({ meetings, failed: false }); })
      .catch(() => { if (!controller.signal.aborted) setState((s) => ({ ...s, failed: true })); });
    return () => controller.abort();
  }, [answered, matchId, homeId, awayId, retry]);
  return { ...state, meetings: given ?? held ?? state.meetings, retry: () => setRetry((n) => n + 1) };
}

export function HeadToHead({ home, away, state }) {
  if (state.failed && !state.meetings) return <ErrorState thing="the earlier meetings" onRetry={state.retry} />;
  if (!state.meetings) return <Skeleton shape="row" label="Loading the earlier meetings" />;
  if (!state.meetings.length) return <EmptyState body={`${home.name} and ${away.name} have not met before.`} />;
  const r = record(state.meetings, home.id);
  return (
    <section aria-label="Head to head" className="grid gap-3">
      <p className="m-0 grid grid-cols-3 rounded-card bg-surface-card p-3 text-center">
        {[[r.wins, `${home.name} wins`], [r.draws, r.draws === 1 ? 'Draw' : 'Draws'], [r.losses, `${away.name} wins`]].map(([n, label]) => (
          <span key={label} className="grid min-w-0 gap-1">
            <span className="display-italic text-h1 tabular-nums text-accent">{n}</span>
            <span className="min-w-0 break-words text-label font-bold uppercase text-fg-secondary">{label}</span>
          </span>
        ))}
      </p>
      <ul className="m-0 grid list-none gap-2 p-0">
        {state.meetings.map((m) => (
          <li key={m.id} className="grid gap-1">
            <span className="text-note text-fg-secondary">{[m.season?.division?.name, m.season?.name].filter(Boolean).join(' · ')}</span>
            <ResultCard match={{ ...m, homeScore: m.home_score ?? 0, awayScore: m.away_score ?? 0, homePenalties: m.home_penalties, awayPenalties: m.away_penalties, home: SIDE(m.home), away: SIDE(m.away) }} href={`/matches/${m.id}`} announceGoals={false} />
          </li>
        ))}
      </ul>
    </section>
  );
}
