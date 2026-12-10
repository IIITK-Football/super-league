import { useCallback } from 'react';
import { useLeague } from '../context/LeagueContext';
import { supabase } from '../lib/supabase';
import { ErrorState, MatchDays, Skeleton, StaleNote } from '../components/ui';
import { staleClass } from '../components/ui/useStaleWhileLoading';
import { PageHead } from '../components/site/PageHead';
import { useLiveRead } from '../hooks/useLiveRead';
import { shapeMatches, teamIndex } from './home/divisionData';

// Every match of the season, one match day at a time, opening on the live or next day.
export function Matches() {
  const { seasonScope } = useLeague();
  const seasonId = seasonScope.season?.id;

  const load = useCallback(async (signal) => {
    const { data, error } = await supabase
      .from('matches')
      .select('id, status, date, home_score, away_score, home_penalties, away_penalties, minute, home_team_id, away_team_id, season_id, home:teams!home_team_id(name, short_name, logo_url), away:teams!away_team_id(name, short_name, logo_url)')
      .eq('season_id', seasonId)
      .order('date', { ascending: true }).abortSignal(signal);
    if (error) throw error;
    return data ?? [];
  }, [seasonId]);
  const { data, loading, failure, refetch, refreshing, staleSince } = useLiveRead(seasonId, load);

  let body;
  if (!seasonScope.ready || (loading && !data)) body = <Skeleton shape="card" label="Loading fixtures" />;
  else if (failure && !data) body = <ErrorState thing="fixtures" onRetry={refetch} />;
  else body = <div className={`grid gap-4 ${staleClass(refreshing)}`}>
    {staleSince && <StaleNote since={staleSince} />}
    <MatchDays matches={shapeMatches(data ?? [], teamIndex([], []))} scope={seasonId} />
  </div>;
  return (
    <>
      <PageHead title={seasonScope.sections?.find((s) => s.key === 'fixtures')?.label ?? 'Fixtures'} season />
      {body}
    </>
  );
}
