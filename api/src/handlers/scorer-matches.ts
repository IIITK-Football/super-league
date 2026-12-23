import { handleError } from '../lib/errorHandler';
import { requestClient } from '../lib/supabase/clients';

// The scorer workspace's match list: every match the caller may score, across divisions and seasons (a dictator: the
// matches of each division's current season; a scorer: those of their live assignments, one match or a whole season).
// The database decides through my_scorable_matches, the same rule as can_score; a normal account or a captain gets an
// empty list, a signed-out caller a 401. The client groups them (live, upcoming, recent).
export const MATCH_COLUMNS = `
  id, status, date, venue, minute, period, half_minutes, extra_half_minutes, after_level, added_minutes,
  period_started_at, period_elapsed_seconds, live_deadline_at, kickoff_undone_at, home_score, away_score, home_penalties,
  away_penalties, result_kind, result_reason, events_version, season_id, home_team_id, away_team_id,
  share_image_url, poster_stale, poster_needed,
  home:teams!home_team_id ( id, name, short_name, logo_url, team_color ),
  away:teams!away_team_id ( id, name, short_name, logo_url, team_color ),
  season:seasons ( id, slug, name, division:divisions ( slug, name ) )`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Embedded = Record<string, any>;
const one = <T,>(value: T | T[] | null): T | null => (Array.isArray(value) ? value[0] ?? null : value);

/** One match as the workspace reads it: teams and season flattened, the division named. */
export function shapeMatch(row: Embedded): Embedded {
  const season = one(row.season);
  const division = one(season?.division ?? null);
  return {
    ...row,
    home: one(row.home),
    away: one(row.away),
    season: season ? { id: season.id, slug: season.slug, name: season.name } : null,
    division: division ? { slug: division.slug, name: division.name } : null,
  };
}

export async function GET(request: Request) {
  try {
    const supabase = await requestClient(request);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw { status: 401, message: 'Unauthorized: Please log in.' };

    const { data, error } = await supabase.rpc('my_scorable_matches').select(MATCH_COLUMNS).order('date', { ascending: true });
    if (error) throw error;
    return Response.json({ success: true, data: ((data ?? []) as Embedded[]).map(shapeMatch) });
  } catch (error) {
    return handleError(error, 'Scorer Matches');
  }
}
