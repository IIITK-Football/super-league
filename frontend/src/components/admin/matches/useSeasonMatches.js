// The season's matches, read for the dashboard's Matches page (public data, so the ordinary Data API read). The page
// follows the one season chosen in the bar.
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../../lib/supabase';

const COLUMNS = 'id, date, venue, status, home_score, away_score, result_kind, home_team_id, away_team_id, home:teams!home_team_id(id, name, logo_url, team_color), away:teams!away_team_id(id, name, logo_url, team_color), share_image_url, poster_stale, poster_needed';

export function useSeasonMatches(seasonId) {
  const [state, setState] = useState({ status: 'loading', matches: [], error: '' });
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('matches').select(COLUMNS).eq('season_id', seasonId)
      .order('date', { ascending: true, nullsFirst: false });
    setState(error ? { status: 'error', matches: [], error: error.message } : { status: 'ready', matches: data ?? [], error: '' });
  }, [seasonId]);
  useEffect(() => { setState({ status: 'loading', matches: [], error: '' }); load(); }, [load]);
  return { ...state, reload: load };
}

// Matches by day, in date order; matches without a date come last.
export function byDay(matches) {
  const days = new Map();
  for (const match of matches) {
    const key = match.date ? new Date(match.date).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }) : 'Date to come';
    if (!days.has(key)) days.set(key, []);
    days.get(key).push(match);
  }
  return [...days].map(([day, list]) => ({ day, list }));
}

export const teamName = (team) => team?.name ?? 'Unknown team';
