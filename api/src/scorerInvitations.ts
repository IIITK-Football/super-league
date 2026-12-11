// Account-bound scorer invitations (SL-108 scenario 4). A dictator makes an expiring link for one verified account and
// one season or match; only that account, signed in, can accept it, once. Every call runs as the caller, so the database
// functions decide who may do what, and the audit history names the person.
import { publicClient, requestClient } from './lib/supabase/clients';
import { dictator, jsonBody, rpc, signedIn, teamingError, UUID, type Context } from './teamingRoutes';

const TOKEN = /^[0-9a-f]{64}$/;
const optionalTime = (value: unknown, field: string) => {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) throw { status: 400, message: `${field} must be a date and time.` };
  return value;
};

function invitationError(error: any, name: string) {
  if (error?.code === '22023' && typeof error.message === 'string') return Response.json({ success: false, message: error.message }, { status: 400 });
  if (error?.code === 'P0002') return Response.json({ success: false, message: error.message ?? 'Not found.' }, { status: 404 });
  if (error?.code === '55000') return Response.json({ success: false, message: error.message ?? 'Already used or revoked.' }, { status: 409 });
  if (error?.code === '42501') return Response.json({ success: false, message: 'Only a dictator can do that.' }, { status: 403 });
  return teamingError(error, name);
}

// Dictator: the invitations of one season (its season scope and its matches), newest first. Never a token.
async function list(request: Request) {
  try {
    const supabase = await dictator(request);
    const season = new URL(request.url).searchParams.get('season');
    if (!season || !UUID.test(season)) throw { status: 400, message: 'Name the season (?season=<id>).' };
    const { data: matches, error: matchErr } = await supabase.from('matches').select('id').eq('season_id', season);
    if (matchErr) throw matchErr;
    const ids = (matches ?? []).map((m: { id: string }) => m.id);
    const scope = ids.length ? `season_id.eq.${season},match_id.in.(${ids.join(',')})` : `season_id.eq.${season}`;
    const { data, error } = await supabase.from('scorer_invitations')
      .select('id, user_id, season_id, match_id, assignment_expires_at, expires_at, created_at, consumed_at, revoked_at')
      .or(scope).order('created_at', { ascending: false }).limit(200);
    if (error) throw error;
    return Response.json({ success: true, data: data ?? [] });
  } catch (error) {
    return invitationError(error, 'scorer_invitations_list');
  }
}

// Dictator: a new invitation. The token is in this answer only.
async function create(request: Request) {
  try {
    const supabase = await dictator(request);
    const body = await jsonBody(request);
    const ids = ['user_id', 'season_id', 'match_id'].map((k) => body[k] ?? null);
    if (ids.some((v) => v !== null && (typeof v !== 'string' || !UUID.test(v))) || !ids[0]) {
      throw { status: 400, message: 'Choose an account and a season or one match.' };
    }
    const data = await rpc(supabase, 'create_scorer_invitation', {
      p_user: ids[0], p_season: ids[1], p_match: ids[2],
      p_expires_at: optionalTime(body.expires_at, 'expires_at'),
      p_assignment_expires_at: optionalTime(body.assignment_expires_at, 'assignment_expires_at'),
    });
    return Response.json({ success: true, data: { ...data, path: `/invite/scorer/${data.token}` } }, { status: 201 });
  } catch (error) {
    return invitationError(error, 'scorer_invitations_create');
  }
}

async function revoke(request: Request, context: Context) {
  try {
    const supabase = await dictator(request);
    const { id } = await context.params;
    if (!UUID.test(id ?? '')) throw { status: 400 };
    await rpc(supabase, 'revoke_scorer_invitation', { p_invitation: id });
    return Response.json({ success: true, data: null });
  } catch (error) {
    return invitationError(error, 'scorer_invitations_revoke');
  }
}

// Anyone with the link: its state and what it grants. Signed in, it also says whether it is for this account.
async function preview(request: Request, context: Context) {
  try {
    const { token } = await context.params;
    if (!TOKEN.test(token ?? '')) return Response.json({ success: true, data: { state: 'unavailable' } });
    const client = request.headers.get('authorization') ? requestClient(request) : publicClient();
    return Response.json({ success: true, data: await rpc(client, 'scorer_invitation_preview', { p_token: token }) });
  } catch (error) {
    return invitationError(error, 'scorer_invitation_preview');
  }
}

const REFUSED: Record<string, [number, string]> = {
  wrong_account: [403, 'This invitation is for a different account. Sign in with the account it was sent to.'],
  expired: [410, 'This invitation has expired. Ask a dictator for a new one.'],
  consumed: [410, 'This invitation was already used.'],
  revoked: [410, 'This invitation was withdrawn.'],
  unavailable: [404, 'This invitation does not exist.'],
};

async function accept(request: Request, context: Context) {
  try {
    const { supabase } = await signedIn(request);
    const { token } = await context.params;
    if (!TOKEN.test(token ?? '')) throw { status: 404, message: REFUSED.unavailable[1] };
    const data = await rpc(supabase, 'accept_scorer_invitation', { p_token: token });
    const refused = REFUSED[data?.state];
    if (refused) return Response.json({ success: false, state: data.state, message: refused[1] }, { status: refused[0] });
    return Response.json({ success: true, data });
  } catch (error) {
    return invitationError(error, 'scorer_invitation_accept');
  }
}

export const scorerInvitations = { GET: list, POST: create };
export const scorerInvitation = { DELETE: revoke };
export const scorerInvite = { GET: preview };
export const scorerInviteAccept = { POST: accept };
