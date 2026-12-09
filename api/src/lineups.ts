// Team lineups and starting positions. A visitor reads the public lineups of a match; a captain reads their own draft
// and squad and saves their lineup; a dictator may do both for either team. Everything runs as the caller, so the
// database functions decide who may read and write (they check the role, the window and the squad), and the audit
// records the person. The server's clock decides the window and is sent back so the screens never trust the phone's.
import { handleError } from './lib/errorHandler';
import { publicClient, requestClient } from './lib/supabase/clients';

type RouteContext = { params: Promise<{ id: string; entry?: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clientFor = (request: Request) => (request.headers.get('authorization') ? requestClient(request) : publicClient());
const ok = (data: unknown, status = 200) => Response.json({ success: true, data }, { status });

const view = async (supabase: ReturnType<typeof clientFor>, match: string) => {
  const { data, error } = await supabase.rpc('match_lineups_view', { p_match: match });
  if (error) throw error;
  if (!data) throw { status: 404, message: 'Match not found.' };
  return data;
};

const read = async (request: Request, context: RouteContext) => {
  try {
    const { id } = await context.params;
    if (!UUID.test(id)) throw { status: 400 };
    return ok(await view(clientFor(request), id));
  } catch (error) {
    return handleError(error, 'match_lineups');
  }
};

// PUT /matches/:id/lineups/:entry  { formation, slots: [playerId | null, ...], submit?: boolean }
const save = async (request: Request, context: RouteContext) => {
  try {
    if (!request.headers.get('authorization')) throw { status: 401 };
    const { id, entry } = await context.params;
    if (!UUID.test(id) || !entry || !UUID.test(entry)) throw { status: 400 };
    const body: unknown = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw { status: 400 };
    const { formation, slots, submit } = body as Record<string, unknown>;
    if (typeof formation !== 'string' || !Array.isArray(slots) || (submit !== undefined && typeof submit !== 'boolean')) throw { status: 400 };
    const supabase = requestClient(request);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw { status: 401 };
    const { error } = await supabase.rpc('save_match_lineup', { p_match: id, p_entry: entry, p_formation: formation, p_slots: slots, p_submit: submit === true });
    // A closed window or a locked match is the caller's to understand: say so, not just "not allowed".
    if (error?.code === '42501' && /^(Lineups can|The lineup is locked)/.test(error.message)) throw { status: 403, message: error.message };
    if (error) throw error;
    return ok(await view(supabase, id));
  } catch (error) {
    return handleError(error, 'save_match_lineup');
  }
};

// GET /captain/entries/:entry/lineup-fixtures: the team's matches that still need a lineup.
const fixtures = async (request: Request, context: RouteContext) => {
  try {
    if (!request.headers.get('authorization')) throw { status: 401 };
    const { id } = await context.params;
    if (!UUID.test(id)) throw { status: 400 };
    const supabase = requestClient(request);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw { status: 401 };
    const { data, error } = await supabase.rpc('lineup_fixtures', { p_entry: id });
    if (error) throw error;
    return ok(data);
  } catch (error) {
    return handleError(error, 'lineup_fixtures');
  }
};

export const matchLineups = { GET: read };
export const matchLineupSave = { PUT: save };
export const captainLineupFixtures = { GET: fixtures };
