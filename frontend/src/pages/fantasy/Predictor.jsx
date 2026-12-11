/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useState } from 'react';
import { DayStepper, EmptyState, ErrorState, ResultCard, Skeleton, matchDays, openingDay } from '../../components/ui';
import { Panel } from './Panel';
import { PredictionForm } from './PredictionForm';

import { DEFAULT_SETTINGS, scoringRows } from './settings';

export function toFixtures(schedule, clubs) {
  const team = (id, name) => clubs.byId.get(id) ?? { id, name: name || 'TBD' };
  return (schedule ?? []).filter((m) => m.status === 'scheduled' || m.status === 'live').map((m) => ({
    id: m.id, date: m.date, status: m.status, homeScore: m.home_score ?? 0, awayScore: m.away_score ?? 0,
    home: { ...team(m.home_team_id, m.home_team), id: m.home_team_id }, away: { ...team(m.away_team_id, m.away_team), id: m.away_team_id },
  }));
}

// Every open match, a match day at a time. Choosing a fixture opens its prediction under it, one at a time.
export function Predictor({ request, clubs, players, onSaved, settings = DEFAULT_SETTINGS }) {
  const [day, setDay] = useState(null);
  const [open, setOpen] = useState(null);
  const days = matchDays(toFixtures(request.data?.data, clubs));
  const at = day !== null && day < days.length ? day : openingDay(days);

  let body;
  if (request.loading) body = <Skeleton shape="card" label="Loading matches" />;
  else if (request.failure) body = <ErrorState thing="matches" onRetry={request.refetch} />;
  else if (!days.length) body = <EmptyState body="No upcoming matches to predict." />;
  else {
    body = (
      <div className="grid gap-3">
        <DayStepper days={days} value={at} onChange={(next) => { setDay(next); setOpen(null); }} />
        {days[at].matches.map((match) => (
          <div key={match.id} className={open === match.id ? 'rounded-card bg-surface-page' : undefined}>
            <ResultCard match={match} selected={open === match.id} onSelect={() => setOpen(open === match.id ? null : match.id)} />
            {open === match.id && <PredictionForm match={match} players={players} onSaved={onSaved} settings={settings} />}
          </div>
        ))}
      </div>
    );
  }
  return (
    <Panel title="Predict">
      {body}
      <details className="group px-2 pt-3">
        <summary className="flex min-h-target cursor-pointer items-center text-label font-bold uppercase text-fg-secondary hover:text-fg">How scoring works</summary>
        <dl className="m-0 grid max-w-[420px] grid-cols-[1fr_auto] gap-x-6">
          {scoringRows(settings).map(([what, points]) => (
            <div key={what} className="contents">
              <dt className="border-t border-row-line py-2 text-cell text-fg-muted">{what}</dt>
              <dd className="display-italic m-0 border-t border-row-line py-2 text-right text-xl text-accent">{points}</dd>
            </div>
          ))}
        </dl>
        {settings.scoreline_enabled && <p className="mb-2 mt-2 text-cell text-fg-secondary">You can pick the same player more than once: totals count, not order.</p>}
        <p className="mb-2 mt-2 text-cell text-fg-secondary">Change a prediction any time before kick-off. Once the match starts it is locked.</p>
      </details>
    </Panel>
  );
}
