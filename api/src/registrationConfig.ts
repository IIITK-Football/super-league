// Season registration configuration: the window and squad limits, hostels and the form a season asks. The public read gives
// the window, the latest published form and the division's hostel names; everything else is the dictator's, with the caller's
// own client, so RLS applies and the audit actor is the person. What a setting, a pattern or a question may be is decided in
// the database (registration_form_valid and the table checks), the one place that decides.
import { handleError } from './lib/errorHandler';
import { registrationScopeFromUrl } from './lib/scope';
import { publicClient, requestClient } from './lib/supabase/clients';

type RouteContext = { params: Promise<{ id: string }> };
type Client = ReturnType<typeof requestClient>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SETTINGS_FIELDS = 'opens_at, closes_at, teaming_opens_at, teaming_closes_at, squad_min, squad_max, max_teams, captain_applications, roll_patterns, updated_at';
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

async function publicRegistration(request: Request) {
  const supabase = publicClient();
  try {
    const scope = await registrationScopeFromUrl(supabase, request, 'registration');
    const [window, form, hostels, headcount] = await Promise.all([
      supabase.rpc('season_registration_window', { p_season: scope.season.id }),
      supabase.rpc('registration_form', { p_season: scope.season.id }),
      supabase.from('hostels').select('id, name').eq('division_id', scope.division.id).is('retired_at', null).order('name'),
      supabase.rpc('registration_headcount', { p_season: scope.season.id }),
    ]);
    if (headcount.error) throw headcount.error;
    if (window.error) throw window.error;
    if (form.error) throw form.error;
    if (hostels.error) throw hostels.error;
    return Response.json({
      success: true,
      data: { season: scope.season.name, window: window.data ?? null, form: form.data ?? null, hostels: hostels.data, headcount: headcount.data ?? 0 },
    });
  } catch (error) {
    return handleError(error, 'registration_public');
  }
}

function dictatorRoute(name: string, run: (supabase: Client, id: string, request: Request) => Promise<unknown>) {
  return async (request: Request, context: RouteContext) => {
    try {
      if (!request.headers.get('authorization')) throw { status: 401 };
      const supabase = requestClient(request);
      const [{ data: { user } }, { data: allowed, error: roleError }] = await Promise.all([
        supabase.auth.getUser(),
        supabase.rpc('is_dictator'),
      ]);
      if (!user) throw { status: 401 };
      if (roleError) throw roleError;
      if (!allowed) throw { status: 403, message: 'Only a dictator can manage registration.' };
      const { id } = await context.params;
      if (!UUID.test(id)) throw { status: 400 };
      return Response.json({ success: true, data: await run(supabase, id, request) });
    } catch (error) {
      return handleError(error, name);
    }
  };
}

const body = async (request: Request) => {
  const parsed = await request.json().catch(() => null);
  if (!isObject(parsed)) throw { status: 400 };
  return parsed;
};

// Everything the settings screen needs in one read: settings, the draft, published versions, hostels (retired included)
// and the season's other seasons that have a form to copy from.
const workspace = dictatorRoute('registration_workspace', async (supabase, season) => {
  const found = await supabase.from('seasons').select('id, name, division_id').eq('id', season).maybeSingle();
  if (found.error) throw found.error;
  if (!found.data) throw { status: 404, message: 'This season does not exist.' };
  const [settings, draft, versions, hostels, window] = await Promise.all([
    supabase.from('season_registration_settings').select(SETTINGS_FIELDS).eq('season_id', season).maybeSingle(),
    supabase.from('registration_form_drafts').select('fields, questions, based_on_version, updated_at').eq('season_id', season).maybeSingle(),
    supabase.from('registration_form_versions').select('id, version, published_at').eq('season_id', season).order('version', { ascending: false }),
    supabase.from('hostels').select('id, name, retired_at').eq('division_id', found.data.division_id).order('name'),
    supabase.from('registration_form_versions').select('season_id, version').neq('season_id', season),
  ]);
  for (const result of [settings, draft, versions, hostels, window]) if (result.error) throw result.error;
  const copyable = [...new Set((window.data ?? []).map((row) => row.season_id as string))];
  const names = copyable.length
    ? await supabase.from('seasons').select('id, name').in('id', copyable).eq('division_id', found.data.division_id)
    : { data: [], error: null };
  if (names.error) throw names.error;
  const defaults = await supabase.rpc('registration_form_defaults');
  if (defaults.error) throw defaults.error;
  return {
    season: found.data,
    settings: settings.data,
    draft: draft.data,
    versions: versions.data,
    hostels: hostels.data,
    copyFrom: names.data,
    defaults: defaults.data,
  };
});

const saveSettings = dictatorRoute('save_registration_settings', async (supabase, season, request) => {
  const settings = await body(request);
  const { error } = await supabase.rpc('save_registration_settings', { p_season: season, p_settings: settings });
  if (error) throw error;
  return null;
});

const saveDraft = dictatorRoute('save_registration_form_draft', async (supabase, season, request) => {
  const form = await body(request);
  if (!isObject(form.fields) || !Array.isArray(form.questions ?? [])) throw { status: 400 };
  const { error } = await supabase.rpc('save_registration_form_draft', { p_season: season, p_fields: form.fields, p_questions: form.questions ?? [] });
  if (error) throw error;
  return null;
});

const publish = dictatorRoute('publish_registration_form', async (supabase, season) => {
  const { data, error } = await supabase.rpc('publish_registration_form', { p_season: season });
  if (error) throw error;
  return { version: data };
});

const copy = dictatorRoute('copy_registration_form', async (supabase, season, request) => {
  const { source } = await body(request);
  if (typeof source !== 'string' || !UUID.test(source)) throw { status: 400 };
  const { data, error } = await supabase.rpc('copy_registration_form', { p_season: season, p_source: source });
  if (error) throw error;
  return { copiedFromVersion: data };
});

// The :id here is the division.
const saveHostel = dictatorRoute('save_hostel', async (supabase, division, request) => {
  const { id, name, retired } = await body(request);
  if (typeof name !== 'string' || (id != null && (typeof id !== 'string' || !UUID.test(id))) || (retired != null && typeof retired !== 'boolean')) {
    throw { status: 400 };
  }
  const { data, error } = await supabase.rpc('save_hostel', { p_division: division, p_id: id ?? null, p_name: name, p_retired: retired ?? false });
  if (error) throw error;
  return { id: data };
});

export const registrationPublic = { GET: publicRegistration };
export const registrationWorkspace = { GET: workspace };
export const registrationSettings = { PUT: saveSettings };
export const registrationFormDraft = { PUT: saveDraft };
export const registrationFormPublish = { POST: publish };
export const registrationFormCopy = { POST: copy };
export const registrationHostels = { POST: saveHostel };
