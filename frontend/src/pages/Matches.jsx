import { useCallback, useEffect, useState } from 'react';
import { useLeague } from '../context/LeagueContext';
import { supabase } from '../lib/supabase';
import { ErrorState, MatchDays, Skeleton } from '../components/ui';
import { PageHead } from '../components/site/PageHead';
import { shapeMatches, teamIndex } from './home/divisionData';

// Every match of the season, one match day at a time, opening on the live or next day.
export function Matches() {
  const { seasonScope } = useLeague();
  const seasonId = seasonScope.season?.id;
  const [state, setState] = useState({ season: null, rows: [], error: false });

  const load = useCallback(async () => {
    if (!seasonId) return;
    const { data, error } = await supabase
      .from('matches')
      .select('id, status, date, home_score, away_score, home_penalties, away_penalties, minute, home_team_id, away_team_id, season_id, home:teams!home_team_id(name, short_name, logo_url), away:teams!away_team_id(name, short_name, logo_url)')
      .eq('season_id', seasonId)
      .order('date', { ascending: true });
    setState({ season: seasonId, rows: data || [], error: Boolean(error) });
  }, [seasonId]);
  useEffect(() => { load(); }, [load]);

  const loading = !seasonScope.ready || (seasonId && state.season !== seasonId);

  let body;
  if (loading) body = <Skeleton shape="card" label="Loading fixtures" />;
  else if (state.error) body = <ErrorState thing="fixtures" onRetry={load} />;
  else body = <MatchDays matches={shapeMatches(state.rows, teamIndex([], []))} scope={seasonId} />;
  return (
    <>
      <PageHead title={seasonScope.sections?.find((s) => s.key === 'fixtures')?.label ?? 'Fixtures'} season />
      {body}
    </>
  );
}
