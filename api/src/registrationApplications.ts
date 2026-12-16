// Player registration for the signed-in applicant, and the dictator's list and exception queue. Every call uses the
// caller's own client, so row-level security and the audit actor are the person; answers are checked in the database
// against the form version the application keeps, and the server clock closes registration inside each write.
import { handleError } from './lib/errorHandler';
import { ImageError, portraitKey, preparedCutout, readPortrait, uploadPortrait } from './lib/roster/playerImage';
import { registrationScopeFromUrl } from './lib/scope';
import { publicClient, requestClient } from './lib/supabase/clients';

type Client = ReturnType<typeof requestClient>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const LIST_FIELDS = 'id, user_id, player_id, status, submitted_at, created_at, form_version_id, rules_version_id, name, legal_name, roll_number, roll_year, phone, hostel_id, hostel_name, positions, foot, jersey, custom, played_before, refusal_reason, updated_at';
const APPLICATION_FIELDS = 'id, status, draft, revision, submitted_at, form_version_id, rules_version_id, legal_name, roll_number, phone, residence, hostel_id, positions, foot, jersey, custom, played_before, refusal_reason, updated_at';

async function jsonBody(request: Request) {
  const parsed = await request.json().catch(() => null);
  if (!isObject(parsed)) throw { status: 400 };
  return parsed;
}

// The signed-in caller and the season the request names. The registration section must be on for that season.
async function applicant(request: Request) {
  if (!request.headers.get('authorization')) throw { status: 401 };
  const supabase = requestClient(request);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw { status: 401 };
  const scope = await registrationScopeFromUrl(publicClient(), request, 'registration');
  return { supabase, user, season: scope.season.id, division: scope.division.id };
}

// The signed-in caller alone: the account's details belong to no season.
function accountRoute(name: string, run: (ctx: { supabase: Client; user: { id: string } }, request: Request) => Promise<unknown>) {
  return async (request: Request) => {
    try {
      if (!request.headers.get('authorization')) throw { status: 401 };
      const supabase = requestClient(request);
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw { status: 401 };
      return Response.json({ success: true, data: await run({ supabase, user }, request) });
    } catch (error) {
      return handleError(error, name);
    }
  };
}

function applicantRoute(name: string, run: (ctx: Awaited<ReturnType<typeof applicant>>, request: Request) => Promise<unknown>) {
  return async (request: Request) => {
    try {
      return Response.json({ success: true, data: await run(await applicant(request), request) });
    } catch (error) {
      return handleError(error, name);
    }
  };
}

// The caller's own registration state: the application, the saved identity, open identity requests and the rules
// version they would accept.
const accountName = (realName: unknown, user: { user_metadata?: Record<string, unknown> }) => {
  const meta = user.user_metadata ?? {};
  const name = [realName, meta.full_name, meta.name].find((v) => typeof v === 'string' && v.trim().length >= 2) as string | undefined;
  return name ? name.trim().replace(/\s+/g, ' ') : null;
};

const mine = applicantRoute('registration_me', async ({ supabase, user, season }) => {
  const [application, profile, requests, rules] = await Promise.all([
    supabase.from('player_applications').select(APPLICATION_FIELDS).eq('season_id', season).eq('user_id', user.id).maybeSingle(),
    supabase.from('account_private_profiles').select('legal_name, roll_number, phone, residence, hostel_id, locked_at').eq('user_id', user.id).maybeSingle(),
    supabase.from('application_identity_requests').select('id, kind, status, details, decision, created_at').eq('user_id', user.id).order('created_at', { ascending: false }),
    supabase.rpc('season_rules', { p_season: season }),
  ]);
  for (const result of [application, profile, requests, rules]) if (result.error) throw result.error;
  const [player, hint, account] = await Promise.all([
    supabase.rpc('my_player'),
    supabase.rpc('registration_legacy_hint'),
    supabase.from('user_profiles').select('real_name, nickname').eq('id', user.id).maybeSingle(),
  ]);
  for (const result of [player, hint, account]) if (result.error) throw result.error;
  // What the account already told us: last season's answers (to prefill), and the player's goals and assists so far.
  const [last, stats, priorForm] = await Promise.all([
    supabase.from('player_applications').select('positions, foot, jersey, custom').eq('user_id', user.id).neq('season_id', season)
      .in('status', ['confirmed', 'review']).order('submitted_at', { ascending: false }).limit(1).maybeSingle(),
    player.data?.id ? supabase.from('season_player_stats').select('goals, assists').eq('player_id', player.data.id) : Promise.resolve({ data: [], error: null }),
    application.data?.form_version_id
      ? supabase.rpc('my_previous_registration_questions', { p_season: season })
      : Promise.resolve({ data: null, error: null }),
  ]);
  for (const result of [last, stats, priorForm]) if (result.error) throw result.error;
  const career = (stats.data ?? []).reduce((sum, row) => ({ goals: sum.goals + (row.goals ?? 0), assists: sum.assists + (row.assists ?? 0) }), { goals: 0, assists: 0 });
  return {
    last: last.data,
    savedQuestions: priorForm.data ?? [],
    career,
    application: application.data,
    identity: profile.data,
    player: player.data,
    // An earlier player record is waiting for this email and is linked on registration, so nothing is asked about it.
    legacyPlayerFound: hint.data === true,
    // The name the card takes: the sign-up real name, else the name the sign-in provider gave. Null asks the person once.
    account: { ...(account.data ?? {}), name: accountName(account.data?.real_name, user) },
    requests: requests.data,
    rules: rules.data ? { id: rules.data.id, version: rules.data.version } : null,
  };
});

// Players no account is linked to, by name, for an applicant who has played before and was not matched by email.
const searchPlayers = applicantRoute('registration_player_search', async ({ supabase }, request) => {
  const q = new URL(request.url).searchParams.get('q') ?? '';
  if (q.length > 60) throw { status: 400 };
  const { data, error } = await supabase.rpc('search_unlinked_players', { p_query: q });
  if (error) throw error;
  return data;
});

// Every registration of the account, newest first, with its season and the rules version it accepted, and the saved
// identity and contact with the hostel's name, for the profile. Row-level security limits both to the caller.
const myRegistrations = accountRoute('my_registrations', async ({ supabase, user }) => {
  const [applications, identity, requests] = await Promise.all([
    supabase.from('player_applications')
      .select('id, status, submitted_at, updated_at, refusal_reason, season:seasons(slug, name, division:divisions(slug, name)), rules:season_rules_versions(version)')
      .eq('user_id', user.id).order('created_at', { ascending: false }),
    supabase.from('account_private_profiles').select('legal_name, roll_number, phone, locked_at, hostel:hostels(name)').eq('user_id', user.id).maybeSingle(),
    supabase.from('application_identity_requests').select('id, kind, details, created_at').eq('user_id', user.id).eq('status', 'open').eq('kind', 'correction'),
  ]);
  for (const result of [applications, identity, requests]) if (result.error) throw result.error;
  return {
    // A season the caller can no longer see (hidden by the dictator) is left out rather than shown without a name.
    applications: (applications.data ?? []).filter((a: any) => a.season?.division),
    identity: identity.data,
    correction: requests.data?.[0] ?? null,
  };
});

// The account's own details, saved when entered and reused by every season. Identity locks at the first accepted registration.
const detailsGet = accountRoute('account_details', async ({ supabase, user }) => {
  const { data, error } = await supabase.from('account_private_profiles')
    .select('legal_name, roll_number, phone, residence, hostel_id, locked_at').eq('user_id', user.id).maybeSingle();
  if (error) throw error;
  return data;
});

const detailsPut = accountRoute('account_details_save', async ({ supabase }, request) => {
  const body = await jsonBody(request);
  const text = (value: unknown) => (typeof value === 'string' ? value : null);
  if (isObject(body.identity)) {
    const { error } = await supabase.rpc('save_my_identity', { p_legal_name: text(body.identity.legal_name), p_roll_number: text(body.identity.roll_number) });
    if (error) throw error;
  }
  if (isObject(body.contact)) {
    const c = body.contact;
    if (c.hostel_id != null && (typeof c.hostel_id !== 'string' || !UUID.test(c.hostel_id))) throw { status: 400 };
    const { error } = await supabase.rpc('save_my_contact', { p_phone: text(c.phone), p_hostel: c.hostel_id ?? null });
    if (error) throw error;
  }
  return null;
});

const saveDraft = applicantRoute('registration_draft', async ({ supabase, season }, request) => {
  const body = await jsonBody(request);
  const { error } = await supabase.rpc('save_application_draft', {
    p_season: season, p_identity: isObject(body.identity) ? body.identity : {}, p_answers: isObject(body.answers) ? body.answers : {},
  });
  if (error) throw error;
  return null;
});

const requestPlayerMatch = applicantRoute('registration_player_match', async ({ supabase, season }, request) => {
  const body = await jsonBody(request);
  const player = body.player ?? null;
  if (player !== null && (typeof player !== 'string' || !UUID.test(player))) throw { status: 400 };
  if (player === null && (typeof body.season !== 'string' || typeof body.team !== 'string')) throw { status: 400 };
  const { data, error } = await supabase.rpc('request_registration_match', {
    p_season: season, p_player: player, p_previous_season: player ? null : body.season, p_team: player ? null : body.team,
  });
  if (error) throw error;
  return data;
});

// Every FUT detail is required (owner, 2026-12-13): the card goes with the submission and the database refuses one that
// would leave the player's card incomplete.
const submit = applicantRoute('registration_submit', async ({ supabase, season }, request) => {
  const body = await jsonBody(request);
  if (!isObject(body.answers) || (body.identity != null && !isObject(body.identity)) || (body.card != null && !isObject(body.card))
    || (body.rulesVersion != null && (typeof body.rulesVersion !== 'string' || !UUID.test(body.rulesVersion)))) throw { status: 400 };
  const { data, error } = await supabase.rpc('submit_registration', {
    p_season: season, p_identity: body.identity ?? {}, p_answers: body.answers, p_rules_version: body.rulesVersion ?? null, p_card: body.card ?? {},
  });
  if (error) throw error;
  return data;
});

export const registrationWrite = {
  POST: applicantRoute('registration_write', async ({ supabase, season }, request) => {
    const body = await jsonBody(request);
    if (body.revision !== null && (typeof body.revision !== 'number' || !Number.isSafeInteger(body.revision) || body.revision < 0)) throw { status: 400 };
    if (typeof body.action !== 'string' || !isObject(body.data)) throw { status: 400 };
    const { data, error } = await supabase.rpc('write_my_registration', {
      p_season: season, p_revision: body.revision, p_action: body.action, p_body: body.data,
    });
    if (error) throw error;
    return data;
  }),
};

// The applicant's card portrait, uploaded before they have a player (multipart { image }, a 500 x 500 PNG). It is stored
// under the account and goes on the card only when the registration is submitted; registration must be open.
const portrait = applicantRoute('registration_portrait', async ({ user, season }, request) => {
  const { data: window, error } = await publicClient().rpc('season_registration_window', { p_season: season });
  if (error) throw error;
  // Thrown as the database's own refusals are, so the message reaches the applicant.
  if (window?.phase !== 'open') throw { code: '22023', message: 'Registration is not open.' };
  const form = await request.formData();
  let image;
  try {
    image = await readPortrait(form);
  } catch (problem) {
    if (problem instanceof ImageError) throw { code: '22023', message: problem.message };
    throw problem;
  }
  if (!image) throw { code: '22023', message: 'Choose a 500 x 500 PNG image.' };
  return { imageUrl: await uploadPortrait(portraitKey(user.id, preparedCutout(form), true), image) };
});

const update = applicantRoute('registration_update', async ({ supabase, season }, request) => {
  const body = await jsonBody(request);
  if (!isObject(body.answers)) throw { status: 400 };
  const { error } = await supabase.rpc('update_my_registration', { p_season: season, p_answers: body.answers });
  if (error) throw error;
  return null;
});

const withdraw = applicantRoute('registration_withdraw', async ({ supabase, season }) => {
  const { error } = await supabase.rpc('withdraw_registration', { p_season: season });
  if (error) throw error;
  return null;
});

// A correction belongs to the account, not to a season, so it needs no season in the address.
const identityChange = accountRoute('registration_identity_change', async ({ supabase }, request) => {
  // The name comes from the account; only the roll number is corrected. An older client may still send a name.
  const { legalName, rollNumber } = await jsonBody(request);
  if (typeof rollNumber !== 'string' || (legalName != null && typeof legalName !== 'string')) throw { status: 400 };
  const { data, error } = await supabase.rpc('request_identity_change', { p_legal_name: legalName ?? null, p_roll_number: rollNumber });
  if (error) throw error;
  return { id: data };
});

// Dictator -------------------------------------------------------------------------------------------------------

export async function dictator(request: Request): Promise<Client> {
  if (!request.headers.get('authorization')) throw { status: 401 };
  const supabase = requestClient(request);
  const [{ data: { user } }, { data: allowed, error }] = await Promise.all([supabase.auth.getUser(), supabase.rpc('is_dictator')]);
  if (!user) throw { status: 401 };
  if (error) throw error;
  if (!allowed) throw { status: 403, message: 'Only a dictator can manage registration.' };
  return supabase;
}

const STATUSES = ['draft', 'review', 'confirmed', 'refused', 'withdrawn'];

// The applicant list a season's filters name: `status`, `hostel` (an id, or `none`), `year` (a roll year, or `none`)
// and teaming `placement`. The list, the funnel's figures and the exports all read it, so a figure equals its export.
export function applicantQuery(supabase: Client, id: string, params: URLSearchParams, limit: number, fields = LIST_FIELDS) {
  const status = params.get('status');
  const hostel = params.get('hostel');
  const year = params.get('year');
  const placement = params.get('placement');
  if (status && !STATUSES.includes(status)) throw { status: 400 };
  if (hostel && hostel !== 'none' && !UUID.test(hostel)) throw { status: 400 };
  if (year && year !== 'none' && !/^20[0-9]{2}$/.test(year)) throw { status: 400 };
  if (placement && !['placed', 'unplaced'].includes(placement)) throw { status: 400 };
  let query = supabase.from('registration_applicants').select(fields)
    .eq('season_id', id).order('submitted_at', { ascending: false, nullsFirst: false }).limit(limit);
  if (status) query = query.eq('status', status);
  if (hostel) query = hostel === 'none' ? query.is('hostel_id', null) : query.eq('hostel_id', hostel);
  if (year) query = year === 'none' ? query.is('roll_year', null) : query.eq('roll_year', Number(year));
  if (placement) {
    query = query.eq('status', 'confirmed');
    query = placement === 'unplaced' ? query.is('team_entry_id', null) : query.not('team_entry_id', 'is', null);
  }
  return query;
}

// A season's applications, newest submission first, and its open identity requests. Private answers are the dictator's.
// The list reads registration_applicants, the view the funnel counts, so a figure always equals the list it opens:
// `status`, `hostel` (an id, or `none`), `year` (a roll year, or `none`) and teaming placement narrow it.
async function applications(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const supabase = await dictator(request);
    const { id } = await context.params;
    if (!UUID.test(id)) throw { status: 400 };
    const query = applicantQuery(supabase, id, new URL(request.url).searchParams, 1000);
    const [list, queue] = await Promise.all([query, supabase.rpc('registration_review_queue', { p_season: id })]);
    if (list.error) throw list.error;
    if (queue.error) throw queue.error;
    // Every open request is shown whatever the list's filters, so the queue never hides behind a figure.
    const requests = queue.data ?? [];
    return Response.json({ success: true, data: { applications: list.data, requests } });
  } catch (error) {
    return handleError(error, 'registration_applications');
  }
}

// Unlinked players by name, for a dictator linking an applicant by hand.
async function linkSearch(request: Request) {
  try {
    const supabase = await dictator(request);
    const q = new URL(request.url).searchParams.get('q') ?? '';
    if (q.length > 60) throw { status: 400 };
    const { data, error } = await supabase.rpc('registration_link_search', { p_query: q });
    if (error) throw error;
    return Response.json({ success: true, data });
  } catch (error) {
    return handleError(error, 'registration_link_search');
  }
}

// The live funnel: counts by status, hostel and roll year, from the same view as the list.
async function funnel(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const supabase = await dictator(request);
    const { id } = await context.params;
    if (!UUID.test(id)) throw { status: 400 };
    const { data, error } = await supabase.rpc('registration_funnel', { p_season: id });
    if (error) throw error;
    return Response.json({ success: true, data });
  } catch (error) {
    return handleError(error, 'registration_funnel');
  }
}

async function resolve(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const supabase = await dictator(request);
    const { id } = await context.params;
    if (!UUID.test(id)) throw { status: 400 };
    const { decision, player } = await jsonBody(request);
    if (typeof decision !== 'string' || (player != null && (typeof player !== 'string' || !UUID.test(player)))) throw { status: 400 };
    const { error } = await supabase.rpc('resolve_identity_request', { p_request: id, p_decision: decision, p_player: player ?? null });
    if (error) throw error;
    return Response.json({ success: true, data: null });
  } catch (error) {
    return handleError(error, 'registration_resolve');
  }
}

export const registrationMine = { GET: mine, PUT: update, DELETE: withdraw };
export const accountDetails = { GET: detailsGet, PUT: detailsPut };
export const myRegistrationsRoute = { GET: myRegistrations };
export const registrationPlayers = { GET: searchPlayers };
export const registrationDraft = { PUT: saveDraft };
export const registrationPlayerMatch = { POST: requestPlayerMatch };
export const registrationSubmit = { POST: submit };
export const registrationPortrait = { POST: portrait };
export const registrationIdentityChange = { POST: identityChange };
export const registrationApplications = { GET: applications };
export const registrationResolve = { POST: resolve };
export const registrationFunnel = { GET: funnel };
export const registrationLinkSearch = { GET: linkSearch };
