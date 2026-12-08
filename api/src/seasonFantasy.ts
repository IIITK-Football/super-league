// A season's fantasy settings, the dictator's: whether the game is on, which prediction types it takes and their points.
// The database function checks every value and who may call it (save_fantasy_settings); the Worker only carries the
// caller's own session, so the audit actor is the person.
import { handleError } from './lib/errorHandler';
import { effectiveSettings } from './lib/grading';
import { requestClient } from './lib/supabase/clients';

type RouteContext = { params: Promise<{ id: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function dictator(request: Request, context: RouteContext) {
  if (!request.headers.get('authorization')) throw { status: 401 };
  const supabase = requestClient(request);
  const [{ data: { user } }, { data: allowed, error }] = await Promise.all([supabase.auth.getUser(), supabase.rpc('is_dictator')]);
  if (!user) throw { status: 401 };
  if (error) throw error;
  if (!allowed) throw { status: 403, message: 'Only a dictator can manage fantasy.' };
  const { id } = await context.params;
  if (!UUID.test(id)) throw { status: 400 };
  return { supabase, id };
}

async function read(supabase: ReturnType<typeof requestClient>, season: string) {
  const [settings, section, picks] = await Promise.all([
    supabase.rpc('fantasy_settings', { p_season: season }),
    supabase.from('season_sections').select('enabled').eq('season_id', season).eq('section_key', 'fantasy').maybeSingle(),
    supabase.from('predictions').select('id, matches!inner(season_id)', { count: 'exact', head: true }).eq('matches.season_id', season),
  ]);
  if (settings.error) throw settings.error;
  if (section.error) throw section.error;
  if (picks.error) throw picks.error;
  return { enabled: section.data?.enabled ?? false, settings: effectiveSettings(settings.data), predictions: picks.count ?? 0 };
}

async function get(request: Request, context: RouteContext) {
  try {
    const { supabase, id } = await dictator(request, context);
    return Response.json({ success: true, data: await read(supabase, id) });
  } catch (error) {
    return handleError(error, 'fantasy_settings');
  }
}

async function put(request: Request, context: RouteContext) {
  try {
    const { supabase, id } = await dictator(request, context);
    const body = (await request.json().catch(() => null)) as { enabled?: unknown; settings?: unknown } | null;
    if (typeof body?.enabled !== 'boolean' || !body.settings || typeof body.settings !== 'object') throw { status: 400 };
    const { error } = await supabase.rpc('save_fantasy_settings', { p_season: id, p_enabled: body.enabled, p_settings: body.settings });
    if (error) throw error;
    return Response.json({ success: true, data: await read(supabase, id) });
  } catch (error) {
    return handleError(error, 'save_fantasy_settings');
  }
}

export const fantasyAdmin = { GET: get, PUT: put };
