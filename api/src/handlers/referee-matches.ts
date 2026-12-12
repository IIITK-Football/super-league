import { handleError } from '../lib/errorHandler';
import { requestClient } from '../lib/supabase/clients';
import { MATCH_COLUMNS, shapeMatch } from './scorer-matches';

// The referee's matches (SL-125): every match of their live referee assignments, one match or a whole season, across
// divisions. The database decides through my_refereed_matches; anyone without a referee assignment gets an empty list,
// a signed-out caller a 401.
export async function GET(request: Request) {
  try {
    const supabase = await requestClient(request);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw { status: 401, message: 'Unauthorized: Please log in.' };

    const { data, error } = await supabase.rpc('my_refereed_matches').select(MATCH_COLUMNS).order('date', { ascending: true });
    if (error) throw error;
    return Response.json({ success: true, data: ((data ?? []) as Record<string, unknown>[]).map(shapeMatch) });
  } catch (error) {
    return handleError(error, 'Referee Matches');
  }
}
