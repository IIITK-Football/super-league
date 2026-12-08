import { publicClient, requestClient } from '../lib/supabase/clients';
import { ScopeError } from '../lib/scope';
import { handleError } from '../lib/errorHandler'; 

// The caller's client (D-04): publishable key plus their token, so RLS decides.
async function getSupabaseClient(request: Request) {
  return requestClient(request);
}

async function checkFantasySection(matchId: string) {
  const { data, error } = await publicClient().from('matches')
    .select('season:seasons!inner(section_flags,is_current)').eq('id', matchId).maybeSingle();
  if (error) throw error;
  const season = data?.season as unknown as { section_flags?: Record<string, boolean>; is_current: boolean } | undefined;
  if (!season?.section_flags?.fantasy) throw new ScopeError(404, 'This section is not available for this season');
  return season;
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

    await checkFantasySection(match_id);
    const { data, error } = await supabase
      .from('predictions')
      .select('*')
      .eq('user_id', user.id)
      .eq('match_id', match_id)
      .maybeSingle(); 

    if (error) throw error;

    return Response.json({ 
      success: true, 
      has_predicted: !!data,
      data: data || null 
    });

  } catch (error) {
    return handleError(error, "Fetch User Prediction");
  }
}
// ==========================================
// POST: Save a new prediction for a match
// ==========================================
export async function POST(
  request: Request,
  { params }: { params: Promise<{ match_id: string }> }
) {
  try {
    const { match_id } = await params;
    const body = await request.json();
    
    // Use the helper to read the VIP Token!
    const supabase = await getSupabaseClient(request);

    // 1. Verify User is actually logged in
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      throw { status: 401, message: 'Unauthorized: You must be logged in to predict.' };
    }

    // 2. MAGIC FIX: Check if they already predicted this match!
    const [season, { data: existingPrediction, error: existingError }] = await Promise.all([
      checkFantasySection(match_id),
      supabase.from('predictions').select('id').eq('user_id', user.id).eq('match_id', match_id).maybeSingle(),
    ]);
    if (!season.is_current) throw new ScopeError(409, 'Predictions are closed for this season.');
    if (existingError) throw existingError;

    if (existingPrediction) {
      throw { status: 400, message: "Nice try! You have already predicted this match." };
    }

    // 3. Insert the Prediction into the database
    const { data, error } = await supabase
      .from('predictions')
      .insert([{
        user_id: user.id,
        match_id: match_id,
        predicted_home_score: body.predicted_home_score,
        predicted_away_score: body.predicted_away_score,
        predicted_scorers: body.predicted_scorers,
        predicted_assists: body.predicted_assists,
        status: 'pending' 
      }])
      .select()
      .single();

    if (error) throw error;

    return Response.json({ success: true, message: "Prediction locked in!", data });

  } catch (error) {
    return handleError(error, "Submit Prediction");
  }
}
