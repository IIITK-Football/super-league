import { publicClient, requestClient } from '../lib/supabase/clients';
import { ScopeError } from '../lib/scope';
import { handleError } from '../lib/errorHandler';
import { effectiveSettings } from '../lib/grading';

// The caller's client (D-04): publishable key plus their token, so RLS decides.
async function getSupabaseClient(request: Request) {
  return requestClient(request);
}

// The match's season and whether picks are open: fantasy is on, the season is current, and the match has neither passed
// its kickoff nor gone live (the earlier of the two locks it; a late kickoff does not reopen it). A switched-off
// season stays readable here so a person can still open the picks they saved.
async function matchFantasy(matchId: string) {
  const { data, error } = await publicClient().from('matches')
    .select('status, date, kickoff_undone_at, season_id, season:seasons!inner(section_flags,is_current)').eq('id', matchId).maybeSingle();
  if (error) throw error;
  const season = data?.season as unknown as { section_flags?: Record<string, boolean>; is_current: boolean } | undefined;
  if (!data || !season) throw new ScopeError(404, 'This match is not available');
  const on = season.section_flags?.fantasy === true;
  const locked = Boolean(data.kickoff_undone_at) || data.status !== 'scheduled' || new Date(data.date).getTime() <= Date.now();
  return { seasonId: data.season_id as string, on, current: season.is_current, locked };
}

// ==========================================
// GET: Fetch existing prediction for a match
// ==========================================
export async function GET(
  request: Request,
  { params }: { params: Promise<{ match_id: string }> } 
) {
  try {
    const { match_id } = await params;
    
    // Use the helper so it knows who is asking!
    const supabase = await getSupabaseClient(request);

    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) throw { status: 401, message: "Unauthorized" };

    const fantasy = await matchFantasy(match_id);
    const { data, error } = await supabase
      .from('predictions')
      .select('*')
      .eq('user_id', user.id)
      .eq('match_id', match_id)
      .maybeSingle(); 

    if (error) throw error;
    if (!fantasy.on && !data) throw new ScopeError(404, 'This section is not available for this season');
    const { data: stored, error: settingsError } = await supabase.rpc('fantasy_settings', { p_season: fantasy.seasonId });
    if (settingsError) throw settingsError;

    return Response.json({ 
      success: true, 
      has_predicted: !!data,
      data: data || null,
      open: fantasy.on && fantasy.current && !fantasy.locked,
      settings: effectiveSettings(stored),
    });

  } catch (error) {
    return handleError(error, "Fetch User Prediction");
  }
}
// ==========================================
// POST: Save a prediction for a match, or change the one already saved, until kickoff or the match going live
// ==========================================
const OUTCOMES = ['home', 'draw', 'away'];
const goals = (value: unknown) => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 20;

export async function POST(
  request: Request,
  { params }: { params: Promise<{ match_id: string }> }
) {
  try {
    const { match_id } = await params;
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') throw { status: 400 };

    const supabase = await getSupabaseClient(request);
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      throw { status: 401, message: 'Unauthorized: You must be logged in to predict.' };
    }

    const [fantasy, { data: existing, error: existingError }] = await Promise.all([
      matchFantasy(match_id),
      supabase.from('predictions').select('id').eq('user_id', user.id).eq('match_id', match_id).maybeSingle(),
    ]);
    if (existingError) throw existingError;
    if (!fantasy.on) throw new ScopeError(409, 'Fantasy is switched off for this season.');
    if (!fantasy.current) throw new ScopeError(409, 'Predictions are closed for this season.');
    if (fantasy.locked) throw new ScopeError(409, 'This match has started, so predictions are closed.');

    const { data: stored, error: settingsError } = await supabase.rpc('fantasy_settings', { p_season: fantasy.seasonId });
    if (settingsError) throw settingsError;
    const settings = effectiveSettings(stored);

    // The call depends on the season's prediction type: a scoreline (with optional scorers and assists), or a
    // win, draw or loss. The database repeats these checks and is the one that locks.
    const call = settings.scoreline_enabled
      ? { predicted_home_score: body.predicted_home_score, predicted_away_score: body.predicted_away_score, predicted_outcome: null,
          predicted_scorers: Array.isArray(body.predicted_scorers) ? body.predicted_scorers : [], predicted_assists: Array.isArray(body.predicted_assists) ? body.predicted_assists : [] }
      : { predicted_home_score: null, predicted_away_score: null, predicted_outcome: body.predicted_outcome, predicted_scorers: [], predicted_assists: [] };
    if (settings.scoreline_enabled ? !goals(call.predicted_home_score) || !goals(call.predicted_away_score) : !OUTCOMES.includes(call.predicted_outcome)) {
      throw new ScopeError(400, settings.scoreline_enabled ? 'Predict both scores, from 0 to 20 goals each.' : 'Pick a home win, a draw or an away win.');
    }

    const query = existing
      ? supabase.from('predictions').update(call).eq('id', existing.id)
      : supabase.from('predictions').insert([{ user_id: user.id, match_id, ...call, status: 'pending' }]);
    const { data, error } = await query.select().single();
    if (error) throw error;

    return Response.json({ success: true, message: existing ? 'Prediction updated.' : 'Prediction locked in!', updated: Boolean(existing), data });

  } catch (error) {
    return handleError(error, "Submit Prediction");
  }
}
