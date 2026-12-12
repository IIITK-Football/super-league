/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useState } from 'react';
import { Button, EmptyState, ErrorState, PillTabs, Skeleton } from '../../components/ui';
import { MatchLink } from '../../components/ui/EntityLink';
import { Panel } from './Panel';

const SHOWN = 5;
const signed = (n) => (n > 0 ? `+${n}` : String(n));

function Prediction({ prediction }) {
  const match = prediction.matches;
  const graded = prediction.status === 'graded';
  const points = prediction.points_awarded || 0;
  const hasScore = prediction.predicted_home_score != null;
  const call = hasScore ? `${prediction.predicted_home_score} - ${prediction.predicted_away_score}`
    : { home: `${match.home_team_name} to win`, draw: 'a draw', away: `${match.away_team_name} to win` }[prediction.predicted_outcome] ?? '';
  const exact = graded && hasScore && prediction.predicted_home_score === match.home_score && prediction.predicted_away_score === match.away_score;
  return (
    <li className="grid gap-2 border-b border-row-line px-2 py-3">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <div className="min-w-0">
          <p className="display m-0 text-name">
            <MatchLink match={prediction.match_id}>{match.home_team_name} <span className="text-fg-secondary">v</span> {match.away_team_name}</MatchLink>
          </p>
          <p className="m-0 text-label text-fg-secondary">
            {new Date(match.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} · Your call {call}
            {graded && ` · Result ${match.home_score} - ${match.away_score}`}
            {exact && <span className="text-accent"> · Exact score</span>}
          </p>
        </div>
        {graded
          ? <span className={`display-italic text-score ${points < 0 ? 'text-danger' : 'text-accent'}`}>{signed(points)}</span>
          : <span className="text-label font-bold uppercase text-fg-secondary">Pending</span>}
      </div>
      {graded && prediction.breakdown?.length > 0 && (
        <details>
          <summary className="flex min-h-target cursor-pointer items-center text-label font-bold uppercase text-fg-secondary hover:text-fg">Points breakdown</summary>
          <ul className="m-0 list-none p-0">
            {prediction.breakdown.map((item, i) => (
              <li key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 border-t border-row-line py-2 text-cell">
                <span><b className="block">{item.label}</b><span className="text-fg-muted">{item.detail}</span></span>
                <span className={`font-bold tabular-nums ${item.points < 0 ? 'text-danger' : item.points > 0 ? 'text-accent' : 'text-fg-secondary'}`}>{signed(item.points)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}

// Your predictions this season: waiting for a result, and graded with their points.
export function History({ history, archive }) {
  const [tab, setTab] = useState(archive ? 'graded' : 'pending');
  const [all, setAll] = useState(false);
  const rows = history.rows.filter((p) => p.matches);
  const graded = rows.filter((p) => p.status === 'graded');
  const list = tab === 'graded' ? graded : rows.filter((p) => p.status === 'pending');
  const total = graded.reduce((sum, p) => sum + (p.points_awarded || 0), 0);

  let body;
  if (history.loading) body = <Skeleton shape="row" count={3} label="Loading your predictions" />;
  else if (history.failed) body = <ErrorState thing="your predictions" onRetry={history.reload} />;
  else if (!list.length) {
    const message = archive
      ? (tab === 'graded' ? 'No graded predictions for this season.' : 'No pending predictions for this season.')
      : (tab === 'graded' ? 'Nothing graded yet. Points appear here after the final whistle.' : 'No prediction is waiting. Pick a match above to make one.');
    body = <EmptyState body={message} />;
  }
  else {
    body = (
      <>
        <ul className="m-0 list-none p-0">{(all ? list : list.slice(0, SHOWN)).map((p) => <Prediction key={p.id} prediction={p} />)}</ul>
        {list.length > SHOWN && <Button className="mt-3" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${list.length}`}</Button>}
      </>
    );
  }
  return (
    <Panel title="Your history" action={graded.length > 0 && <p className="m-0 text-label font-bold uppercase text-fg-secondary">{graded.length} graded · <span className="text-accent">{total} points</span></p>}>
      <PillTabs tabs={[{ key: 'pending', label: 'Pending' }, { key: 'graded', label: 'Graded' }]} value={tab} onChange={(v) => { setTab(v); setAll(false); }} label="Your predictions" idPrefix="history" className="mb-3 px-2" />
      <div role="tabpanel" id={`history-panel-${tab}`} aria-labelledby={`history-tab-${tab}`}>{body}</div>
    </Panel>
  );
}
