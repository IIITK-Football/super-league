import { requestClient } from '../lib/supabase/clients';
import { handleError } from '../lib/errorHandler';
import { registrationScope } from '../lib/scope';

export async function GET(request: Request) {
  const supabase = requestClient(request);
  try {
    const { searchParams } = new URL(request.url);

    const scope = await registrationScope(supabase, { division: searchParams.get('division'), season: searchParams.get('season') }, 'teams');
    const { data, error } = await supabase
      .from('team_entries')
      .select('team:teams!inner(id, name, logo_url, team_color)')
      .eq('season_id', scope.season.id);
    if (error) throw error;

    type Team = { id: string; name: string; logo_url: string | null; team_color: string | null };
    const teams = ((data ?? []) as unknown as { team: Team }[]).map(({ team }) => team);
    teams.sort((a, b) => a.name.localeCompare(b.name));
    return Response.json({ success: true, data: teams });

  } catch (error) {
    return handleError(error, 'Fetch Teams');
  }
}