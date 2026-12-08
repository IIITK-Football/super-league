import { publicClient } from '../lib/supabase/clients';
import { scopeFromUrl } from '../lib/scope';
import { handleError } from '../lib/errorHandler';
import { leagueTable } from '../lib/standings';

export async function GET(request: Request) {
  const supabase = publicClient();
  try {
    // ?division=<slug>&season=<slug or id>; without a season, the division's current season.
    const scope = await scopeFromUrl(supabase, request, { section: 'standings' });

    // The season's teams and all its matches, read together (D-04: at most three sequential rounds).
    const [entriesRes, matchesRes] = await Promise.all([
      supabase.from('team_entries').select('team:teams(id, name, short_name, logo_url)').eq('season_id', scope.season.id),
      // All matches, ordered by date: the form needs the order, and the bracket uses the schedule.
      supabase
        .from('matches')
        .select('id, home_team_id, away_team_id, home_score, away_score, home_penalties, away_penalties, status, minute, date, home:teams!home_team_id(name), away:teams!away_team_id(name)')
        .eq('season_id', scope.season.id)
        .order('date', { ascending: true }), // MUST BE ASCENDING FOR CORRECT FORM
    ]);
    if (entriesRes.error) throw entriesRes.error;
    const teams = (entriesRes.data ?? [])
      .map((e: any) => (Array.isArray(e.team) ? e.team[0] : e.team))
      .filter(Boolean) as { id: string; name: string; short_name: string | null; logo_url: string | null }[];
    const { data: allMatches, error: matchesError } = matchesRes;

    if (matchesError) throw matchesError;

    const standingsArray = leagueTable(teams, allMatches ?? []);

    return Response.json({
      success: true,
      message: "Data retrieved successfully",
      data: {
        scope: { division: scope.division, season: scope.season },
        standings: standingsArray,
        bracketMatches: allMatches // <-- WE SEND THE FULL SCHEDULE FOR THE WOMEN'S BRACKET!
      }
    });

  } catch (error) {
    return handleError(error, 'Standings');
  }
}
