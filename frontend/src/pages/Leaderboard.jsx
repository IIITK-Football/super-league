import { useState } from 'react';
import { useLeague } from '../context/LeagueContext';
import { useApi } from '../hooks/useApi';
import { ErrorState, PillTabs, Skeleton } from '../components/ui';
import { PageHead } from '../components/site/PageHead';
import { teamIndex } from './home/divisionData';
import { PlayerBoards, TeamBoards } from './home/sections/boards';

const TABS = [{ key: 'players', label: 'Player stats' }, { key: 'teams', label: 'Team stats' }];

// The season's statistics: the player boards led by their spotlights, and the team boards.
export function Leaderboard() {
  const { seasonScope } = useLeague();
  const leaders = useApi('/leaderboard');
  const standings = useApi('/standings');
  const teams = useApi('/teams');
  const [tab, setTab] = useState('players');
  const table = standings.data?.data?.standings ?? [];
  const clubs = teamIndex(teams.data?.data, table);
  const seasonId = seasonScope.season?.id;
  const query = new URLSearchParams({ division: seasonScope.division, ...(seasonScope.season ? { season: seasonScope.season.slug } : {}) });

  const request = tab === 'players' ? leaders : standings;
  let body;
  if (request.loading) body = <Skeleton shape="row" count={8} label="Loading statistics" />;
  else if (request.failure) body = <ErrorState thing="the statistics" onRetry={request.refetch} />;
  else if (tab === 'players') {
    body = <PlayerBoards titleAs="h2" leaders={leaders.data?.data} seasonId={seasonId} clubs={clubs} limit={10} clubHref={(id) => `/teams?${query}&team=${id}`} />;
  } else {
    body = <TeamBoards titleAs="h2" table={table} seasonId={seasonId} clubs={clubs} href={(id) => `/teams?${query}&team=${id}`} />;
  }
  return (
    <>
      <PageHead season title={seasonScope.sections?.find((s) => s.key === 'stats')?.label ?? 'Statistics'} />
      <PillTabs tabs={TABS} value={tab} onChange={setTab} label="Statistics" idPrefix="stats" className="mb-6" />
      <div role="tabpanel" id={`stats-panel-${tab}`} aria-labelledby={`stats-tab-${tab}`}>{body}</div>
    </>
  );
}
