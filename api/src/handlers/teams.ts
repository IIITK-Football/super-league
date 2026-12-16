import { requestClient } from '../lib/supabase/clients';
import { handleError } from '../lib/errorHandler';
import { registrationScope, seasonTeamIds } from '../lib/scope';

export async function GET(request: Request) {
  const supabase = requestClient(request);
  try {
    const { searchParams } = new URL(request.url);

    const scope = await registrationScope(supabase, { division: searchParams.get('division'), season: searchParams.get('season') }, 'teams');
    const { data, error } = await supabase
      .from('teams')
      .select('id, name, logo_url, team_color')
      .in('id', await seasonTeamIds(supabase, scope.season.id))
      .order('name', { ascending: true });

    if (error) throw error;

    return Response.json({ success: true, data: data || [] });
  } catch (error) {
    return handleError(error, 'Fetch Teams');
  }
}