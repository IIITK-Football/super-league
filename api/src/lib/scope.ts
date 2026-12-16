import type { SupabaseClient } from '@supabase/supabase-js';

// Resolves which division and season a request is about. Divisions are data: a request names one by slug
// (?division=harbor-league) and optionally a season by slug or id (?season=2027); without a season the division's
// current season is used. Reads go through the caller's client, so row level security hides hidden or archived
// divisions and seasons from the public.

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type Scope = {
  division: { id: string; slug: string; name: string };
  season: { id: string; slug: string; name: string; is_current: boolean; format: string };
  // False only for a season whose named section is switched off while the caller asked to keep reading it (allowOff).
  section_on?: boolean;
  sectionAccess?: Record<string, boolean>;
};

export class ScopeError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// Without a division the first public division by sort order is used (one small read, only when none is named).
async function firstDivisionSlug(supabase: SupabaseClient): Promise<string> {
  const { data, error } = await supabase.from('divisions').select('slug')
    .eq('visibility', 'public').is('archived_at', null).order('sort_order', { ascending: true }).limit(1).maybeSingle();
  if (error) throw error;
  if (!data) throw new ScopeError(404, 'No division is available');
  return data.slug as string;
}

export async function resolveScope(
  supabase: SupabaseClient,
  params: { division?: string | null; season?: string | null },
  options: { section?: string; allowOff?: boolean; allowLocked?: boolean } = {},
): Promise<Scope> {
  const divisionSlug = (params.division?.trim() || (await firstDivisionSlug(supabase))).trim();
  if (!SLUG.test(divisionSlug)) throw new ScopeError(400, 'division must be a division slug, for example harbor-league');
  const seasonKey = params.season?.trim() || null;
  if (seasonKey && !SLUG.test(seasonKey) && !UUID.test(seasonKey)) throw new ScopeError(400, 'season must be a season slug or id');

  // One round (D-04): the season together with its division. Hidden or archived divisions and seasons are invisible
  // under RLS, so the inner join finds nothing for them. Only a miss pays a second read, to name what is missing.
  let query = supabase
    .from('seasons')
    .select('id, slug, name, is_current, format, division:divisions!inner(id, slug, name)'
      + (options.section ? ', section_flags, section_access' : ''))
    .eq('division.slug', divisionSlug);
  if (options.section) query = query.eq('visibility', 'public').is('archived_at', null)
    .eq('division.visibility', 'public').is('division.archived_at', null);
  if (!seasonKey) query = query.eq('is_current', true);
  else if (UUID.test(seasonKey)) query = query.eq('id', seasonKey);
  else query = query.eq('slug', seasonKey);
  const { data: row, error: seasonError } = await query.maybeSingle();
  if (seasonError) throw seasonError;
  if (!row) {
    let divisionQuery = supabase.from('divisions').select('name').eq('slug', divisionSlug);
    if (options.section) divisionQuery = divisionQuery.eq('visibility', 'public').is('archived_at', null);
    const { data: division, error: divisionError } = await divisionQuery.maybeSingle();
    if (divisionError) throw divisionError;
    if (!division) throw new ScopeError(404, `Division "${divisionSlug}" not found`);
    throw new ScopeError(404, seasonKey ? `Season "${seasonKey}" not found in ${division.name}` : `${division.name} has no current season`);
  }
  const { division: joined, section_flags, section_access, ...season } = row as unknown as Scope['season'] & {
    division: Scope['division'] | Scope['division'][];
    section_flags?: Record<string, boolean>;
    section_access?: Record<string, boolean>;
  };
  const sectionOn = !options.section || section_flags?.[options.section] === true;
  if (!sectionOn && !options.allowOff) {
    throw new ScopeError(404, 'This section is not available for this season');
  }
  if (options.section && section_access?.[options.section] === false && !options.allowLocked) {
    throw new ScopeError(401, 'Sign in to view this section');
  }
  const division = Array.isArray(joined) ? joined[0] : joined;
  return { division, season, ...(section_access ? { sectionAccess: section_access } : {}), ...(options.allowOff ? { section_on: sectionOn } : {}) };
}

export function scopeFromUrl(supabase: SupabaseClient, request: Request, options?: { section?: string; allowOff?: boolean; allowLocked?: boolean }): Promise<Scope> {
  const { searchParams } = new URL(request.url);
  return resolveScope(supabase, { division: searchParams.get('division'), season: searchParams.get('season') }, options);
}

// The scope of a read that belongs to the run-up to a tournament: registration, rules, teams and teaming. A division or season
// set to "registration link only" is invisible to every other read (RLS and the public filters), so it is named through the
// one database function that finds it (registration_scope, which switches on only those sections); anything else falls
// back to the ordinary public scope.
export type PreTournamentSection = 'registration' | 'rules' | 'teams';

export async function registrationScope(
  supabase: SupabaseClient,
  params: { division?: string | null; season?: string | null },
  section: PreTournamentSection,
): Promise<Scope> {
  const division = params.division?.trim() || null;
  const season = params.season?.trim() || null;
  if (division && SLUG.test(division) && (!season || SLUG.test(season))) {
    const { data, error } = await supabase.rpc('registration_scope', { p_division: division, p_season: season });
    if (error) throw error;
    if (data) {
      const found = data as { division: Scope['division']; season: Scope['season']; section_flags?: Record<string, boolean> };
      if (found.section_flags?.[section] !== true) throw new ScopeError(404, 'This section is not available for this season');
      const { data: readable, error: accessError } = await supabase.rpc('season_section_readable', { p_season: found.season.id, p_section: section });
      if (accessError) throw accessError;
      if (readable === false) throw new ScopeError(401, 'Sign in to view this section');
      return { division: found.division, season: found.season };
    }
  }
  return resolveScope(supabase, { division, season }, { section });
}

export function registrationScopeFromUrl(supabase: SupabaseClient, request: Request, section: PreTournamentSection): Promise<Scope> {
  const { searchParams } = new URL(request.url);
  return registrationScope(supabase, { division: searchParams.get('division'), season: searchParams.get('season') }, section);
}

// Team ids entered in a season.
export async function seasonTeamIds(supabase: SupabaseClient, seasonId: string): Promise<string[]> {
  const { data, error } = await supabase.from('team_entries').select('team_id').eq('season_id', seasonId);
  if (error) throw error;
  return (data ?? []).map((e) => e.team_id as string);
}

export const scopeErrorResponse = (error: unknown) =>
  error instanceof ScopeError ? { status: error.status, body: { success: false, message: error.message } } : null;
