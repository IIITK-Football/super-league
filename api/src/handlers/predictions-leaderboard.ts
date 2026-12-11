import { requestClient } from '../lib/supabase/clients';
import { handleError } from '../lib/errorHandler';
import { resolveScope } from '../lib/scope';
import { effectiveSettings } from '../lib/grading';

export async function GET(request: Request) {
  try {
    const supabase = requestClient(request);

    // The division whose flair is shown (?division=<slug>; default Super League).
    const { searchParams } = new URL(request.url);
    const scope = await resolveScope(supabase, { division: searchParams.get('division'), season: searchParams.get('season') }, { section: 'fantasy', allowOff: true });

    // 1. The season's top 100 users by fantasy points (graded predictions on this season's matches), read together with the
    // season's fantasy settings (D-04: at most three rounds). Switched off, the standings stay readable (the page learns the
    // game is off from `fantasy.enabled`).
    const [{ data: ranked, error }, { data: stored, error: settingsError }] = await Promise.all([
      supabase.rpc('season_fantasy_leaderboard', { p_season: scope.season.id, p_limit: 100 }),
      supabase.rpc('fantasy_settings', { p_season: scope.season.id }),
    ]);
    if (error) throw error;
    if (settingsError) throw settingsError;
    const pointsByUser = new Map((ranked ?? []).map((r: any) => [r.user_id, r.points]));
    const rankedIds = (ranked ?? []).map((r: any) => r.user_id);
    // The leaders' profiles and their flair for this division, read together (D-04: at most three rounds).
    const [{ data: profileRows, error: profilesError }, { data: flairs, error: flairsError }] = rankedIds.length
      ? await Promise.all([
          supabase.from('user_profiles').select('id, nickname, real_name').in('id', rankedIds),
          supabase.from('division_flairs').select('user_id, team_name').eq('division_id', scope.division.id).in('user_id', rankedIds),
        ])
      : [{ data: [] as any[], error: null }, { data: [] as { user_id: string; team_name: string }[], error: null }];
    if (profilesError) throw profilesError;
    if (flairsError) throw flairsError;
    const profileById = new Map((profileRows ?? []).map((p: any) => [p.id, p]));
    const profiles = rankedIds.map((id: string) => ({ ...(profileById.get(id) ?? { id }), id, points: pointsByUser.get(id) ?? 0 }));
    const flairByUser = new Map((flairs ?? []).map((f) => [f.user_id, f.team_name]));

    const overall = profiles.map((p: any) => ({
      user_id: p.id,
      username: p.nickname || p.real_name || `Fan_${p.id.substring(0, 5)}`, // never derived from an email
      total_points: p.points || 0,
      flair: flairByUser.get(p.id) || null
    }));

    return Response.json({
      success: true,
      data: {
        scope: { division: scope.division, season: scope.season },
        fantasy: { enabled: scope.section_on !== false, settings: effectiveSettings(stored) },
        overall: overall,
        top_scorers_predictor: [],
        top_assists_predictor: []
      }
    });

  } catch (error) {
    console.error("Leaderboard Fetch Error:", error);
    return handleError(error, "Fetch Leaderboards");
  }
}