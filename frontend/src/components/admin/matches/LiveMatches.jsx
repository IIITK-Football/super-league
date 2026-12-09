/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// Scoring from the dashboard: the season's live and coming matches, and the scorer's own phone workspace for the one
// chosen, so a dictator and a scorer score the same way.
import { useState } from 'react';
import { EmptyState, ErrorState, Skeleton } from '../../ui';
import { Badge, Row, RowList, Section } from '../kit';
import { useDashboardScope } from '../kit/scope';
import { ScorerMatch } from '../../scorer/ScorerMatch';
import { teamName, useSeasonMatches } from './useSeasonMatches';

export default function LiveMatches() {
  const { season } = useDashboardScope();
  const { status, matches, error, reload } = useSeasonMatches(season.id);
  const [chosen, setChosen] = useState(null);

  if (chosen) {
    return (
      <div className="mx-auto grid w-full max-w-[480px] grid-cols-[minmax(0,1fr)]">
        <ScorerMatch key={chosen} matchId={chosen} back={{ label: 'All matches', onClick: () => { setChosen(null); reload(); } }} />
      </div>
    );
  }
  const live = matches.filter((m) => m.status === 'live');
  const coming = matches.filter((m) => m.status === 'scheduled');
  const row = (m) => <Row key={m.id} title={`${teamName(m.home)} vs ${teamName(m.away)}`} label={`Score ${teamName(m.home)} v ${teamName(m.away)}`}
    meta={m.date ? new Date(m.date).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : 'Date to come'}
    aside={m.status === 'live' ? <Badge tone="good">{`Live ${m.home_score ?? 0}–${m.away_score ?? 0}`}</Badge> : undefined} onOpen={() => setChosen(m.id)} />;
  return (
    <div className="grid min-w-0 gap-6">
      {status === 'loading' ? <Skeleton shape="row" count={3} label="Loading matches" />
        : status === 'error' ? <ErrorState thing="the matches" problem={error} onRetry={reload} />
          : live.length + coming.length === 0 ? <EmptyState body="Nothing is live or coming up in this season." /> : <>
            {live.length > 0 && <Section title="Live now"><RowList label="Live matches">{live.map(row)}</RowList></Section>}
            {coming.length > 0 && <Section title="Coming up"><RowList label="Coming matches">{coming.map(row)}</RowList></Section>}
          </>}
    </div>
  );
}
