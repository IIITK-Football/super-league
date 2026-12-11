import { requestClient } from '../lib/supabase/clients';
import { handleError } from '../lib/errorHandler';
import { resolveScope } from '../lib/scope';
import { actualPlayers, breakdown, effectiveSettings } from '../lib/grading';

async function getSupabaseClient(request: Request) {
  return requestClient(request);
}

export async function GET(request: Request) {
  try {
    const supabase = await getSupabaseClient(request);

    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) throw { status: 401, message: "Unauthorized" };

    // This user's predictions in the selected season (?division=<slug>&season=<slug or id>; default current)
    const { searchParams } = new URL(request.url);
    const scope = await resolveScope(supabase, { division: searchParams.get('division'), season: searchParams.get('season') }, { section: 'fantasy', allowOff: true });

    // Fetch all predictions for this user, joined with match data + team names via FK join
    const predictionsQuery = supabase
      .from('predictions')
      .select(`
        id,
        match_id,
        predicted_home_score,
        predicted_away_score,
        predicted_outcome,
        predicted_scorers,
        predicted_assists,
        points_awarded,
        status,
        created_at,
        matches!inner (
          id,
          season_id,
          home_team_id,
          away_team_id,
          home_score,
          away_score,
          date,
          status,
          match_events(kind, player_id, assist_player_id, voided_at),
          home:teams!home_team_id(id, name),
          away:teams!away_team_id(id, name)
        )
      `)
      .eq('user_id', user.id)
      .eq('matches.season_id', scope.season.id)
      .order('created_at', { ascending: false });

    // Read together with the season's fantasy settings (D-04: at most three rounds). A season with fantasy switched off
    // stays readable for the people who played it.
    const [{ data: stored, error: settingsError }, { data: predictions, error }] = await Promise.all([
      supabase.rpc('fantasy_settings', { p_season: scope.season.id }),
      predictionsQuery,
    ]);
    if (settingsError) throw settingsError;
    if (error) throw error;
    const settings = effectiveSettings(stored);

    // Flatten team names and compute breakdown
    const enriched = (predictions || []).map((pred: any) => {
      const rawMatch = Array.isArray(pred.matches) ? pred.matches[0] : pred.matches;
      if (!rawMatch) return { ...pred, matches: null, breakdown: null };

      const homeData = Array.isArray(rawMatch.home) ? rawMatch.home[0] : rawMatch.home;
      const awayData = Array.isArray(rawMatch.away) ? rawMatch.away[0] : rawMatch.away;

      const match = {
        ...rawMatch,
        home_team_name: homeData?.name || 'Unknown',
        away_team_name: awayData?.name || 'Unknown',
      };

      return {
        ...pred,
        matches: match,
        breakdown: pred.status === 'graded' ? breakdown(pred, match, actualPlayers(rawMatch.match_events ?? []), settings) : null
      };
    });

    return Response.json({
      success: true,
      data: enriched,
      fantasy: { enabled: scope.section_on !== false, settings },
    });

  } catch (error) {
    return handleError(error, "Fetch Prediction History");
  }
}
