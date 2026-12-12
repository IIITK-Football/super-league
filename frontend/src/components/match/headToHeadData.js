// The H2H tab's data (HeadToHead.jsx): the earlier meetings of two teams and the record across them.
import { supabase } from '../../lib/supabase';

export async function readMeetings(matchId, a, b, signal) {
  const pair = `and(home_team_id.eq.${a},away_team_id.eq.${b}),and(home_team_id.eq.${b},away_team_id.eq.${a})`;
  const { data, error } = await supabase.from('matches')
    .select('id, date, status, home_score, away_score, home_penalties, away_penalties, home_team_id, away_team_id, home:teams!home_team_id(id, name, short_name, logo_url), away:teams!away_team_id(id, name, short_name, logo_url), season:seasons!inner(name, visibility, division:divisions!inner(name, visibility))')
    .or(pair).neq('id', matchId).eq('status', 'completed')
    .eq('season.visibility', 'public').eq('season.division.visibility', 'public')
    .order('date', { ascending: false }).limit(20).abortSignal(signal);
  if (error) throw error;
  return data ?? [];
}

// Wins for each side and draws, counted from the given team's point of view.
export function record(meetings, home) {
  let wins = 0; let losses = 0; let draws = 0;
  for (const m of meetings) {
    const by = (m.home_score ?? 0) - (m.away_score ?? 0) || (m.home_penalties ?? 0) - (m.away_penalties ?? 0);
    if (by === 0) draws += 1;
    else if ((by > 0) === (m.home_team_id === home)) wins += 1;
    else losses += 1;
  }
  return { wins, losses, draws };
}

