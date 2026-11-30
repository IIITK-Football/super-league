import { useLeague } from '../context/LeagueContext';
import { useApi } from '../hooks/useApi';
import { Crest, ErrorState, Leaderboard as Board, Skeleton } from '../components/ui';
import { PageHead } from '../components/site/PageHead';

const rows = (list, key) => list.filter((p) => p[key] > 0).map((p) => ({
  key: p.id, title: p.name, sub: p.club, stat: p[key], crest: <Crest name={p.club} size={35} />,
}));

// The season's scorers and assist leaders, every ranked player.
export function Leaderboard() {
  const { seasonScope } = useLeague();
  const { data, loading, failure, refetch } = useApi('/leaderboard');
  const season = seasonScope.season && seasonScope.seasons.length > 1 ? ` ${seasonScope.season.name}` : '';

  let body;
  if (loading) body = <Skeleton shape="row" count={8} label="Loading player statistics" />;
  else if (failure) body = <ErrorState thing="the player statistics" onRetry={refetch} />;
  else {
    body = (
      <div className="grid items-start gap-4 laptop:grid-cols-2">
        <Board title="Goals" titleAs="h2" statLabel="goals" empty="No goals recorded yet." rows={rows(data?.data?.topScorers ?? [], 'goalsScored')} />
        <Board title="Assists" titleAs="h2" statLabel="assists" empty="No assists recorded yet." rows={rows(data?.data?.topAssists ?? [], 'assists')} />
      </div>
    );
  }
  return (
    <>
      <PageHead season title={`${seasonScope.divisionRecord?.name || 'Division'}${season} Player Stats`} />
      {body}
    </>
  );
}
