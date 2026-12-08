// Captain applications (D-12 point 3): a confirmed applicant asks to captain a returning or new team from the season's
// registration page, and a dictator approves a short list in one action with a result per row. Every call uses the
// caller's own client; the database checks the window, the switch, the confirmed registration, the team the applicant may
// name, the team limit and the D-03 captain rules, and audits each change.
import { dictatorRoute, jsonBody, rpc, seasonRoute, UUID } from './teamingRoutes';

// The caller's request for the season, the returning teams they may choose, and whether captain applications are on.
const mine = seasonRoute('captain_request_me', ({ supabase, season }) => rpc(supabase, 'my_captain_request', { p_season: season }));

// Ask (or change a pending ask): a returning team by id, or a new name and short name; an optional statement.
const ask = seasonRoute('captain_request', async ({ supabase, season }, request) => {
  const b = await jsonBody(request);
  const text = (v: unknown) => v == null || typeof v === 'string';
  if ((b.team_id != null && (typeof b.team_id !== 'string' || !UUID.test(b.team_id))) || !text(b.new_name) || !text(b.new_short_name) || !text(b.statement)) {
    throw { status: 400 };
  }
  const id = await rpc(supabase, 'request_captaincy', {
    p_season: season, p_team: b.team_id ?? null, p_new_name: b.new_name ?? null, p_new_short_name: b.new_short_name ?? null, p_statement: b.statement ?? null,
  });
  return { id };
});

const withdraw = seasonRoute('captain_request_withdraw', async ({ supabase, season }) => {
  await rpc(supabase, 'withdraw_captain_request', { p_season: season });
  return null;
});

// Dictator -------------------------------------------------------------------------------------------------------

const list = dictatorRoute('captain_request_list', (supabase, season) => rpc(supabase, 'captain_request_list', { p_season: season }));

async function ids(request: Request) {
  const b = await jsonBody(request);
  if (!Array.isArray(b.ids) || b.ids.length < 1 || b.ids.length > 200 || !b.ids.every((id: unknown) => typeof id === 'string' && UUID.test(id))) {
    throw { status: 400 };
  }
  return b;
}

// One action for a short list; the answer has a row per request: approved, needs_review, refused or not_found.
const approve = dictatorRoute('captain_request_approve', async (supabase, season, request) => {
  const b = await ids(request);
  return rpc(supabase, 'approve_captain_requests', { p_ids: b.ids, p_season: season });
});

const reject = dictatorRoute('captain_request_reject', async (supabase, season, request) => {
  const b = await ids(request);
  if (b.reason != null && typeof b.reason !== 'string') throw { status: 400 };
  return rpc(supabase, 'reject_captain_requests', { p_ids: b.ids, p_reason: b.reason ?? null, p_season: season });
});

export const captainRequestMine = { GET: mine, POST: ask, DELETE: withdraw };
export const captainRequestList = { GET: list };
export const captainRequestApprove = { POST: approve };
export const captainRequestReject = { POST: reject };
