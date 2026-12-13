// Teaming (D-12): captains and confirmed free agents team up by invite, request or join link during the teaming window,
// and a dictator places the players left over. Every call uses the caller's own client, so the database decides who may
// do what (captain with a writable assignment, the player themselves, a dictator) and the audit history names the person.
// The window, the squad maximum and the one-place-per-season rule are enforced in the database, under a lock.
import { publicClient } from './lib/supabase/clients';
import { dictatorRoute, idRoute, isObject, jsonBody, rpc, seasonRoute, signedIn, teamingError, UUID, type Client, type Context } from './teamingRoutes';

// Join tokens: the new 16 base62 characters, or an old link's 64 hex.
const TOKEN = /^([0-9a-f]{64}|[0-9A-Za-z]{16})$/;
const ACTIONS = ['accept', 'decline', 'cancel'];
function signedInRoute(name: string, run: (supabase: Client, request: Request) => Promise<unknown>) {
  return async (request: Request) => {
    try {
      const { supabase } = await signedIn(request);
      return Response.json({ success: true, data: await run(supabase, request) });
    } catch (error) {
      return teamingError(error, name);
    }
  };
}

async function action(request: Request) {
  const { action: chosen } = await jsonBody(request);
  if (typeof chosen !== 'string' || !ACTIONS.includes(chosen)) throw { status: 400 };
  return chosen;
}

// Player -----------------------------------------------------------------------------------------------------------

const myOffers = seasonRoute('teaming_my_offers', ({ supabase, season }) => rpc(supabase, 'my_team_offers', { p_season: season }));

const askTeam = seasonRoute('teaming_request_team', async ({ supabase, season }, request) => {
  const { team_entry_id: entry } = await jsonBody(request);
  if (typeof entry !== 'string' || !UUID.test(entry)) throw { status: 400 };
  const { data, error } = await supabase.from('team_entries').select('id').eq('id', entry).eq('season_id', season).maybeSingle();
  if (error) throw error;
  if (!data) throw { status: 404, message: 'Team not found in this season.' };
  return { id: await rpc(supabase, 'request_team', { p_entry: entry }) };
});

// Accept, decline or cancel an offer. The database decides which side may do which.
const respond = idRoute('teaming_respond', async (supabase, id, request) =>
  rpc(supabase, 'respond_offer', { p_offer: id, p_action: await action(request) }));

const leave = seasonRoute('teaming_leave', async ({ supabase, season }) => {
  await rpc(supabase, 'leave_team', { p_season: season });
  return null;
});

const offerCount = signedInRoute('teaming_offer_count', async (supabase) => ({ count: await rpc(supabase, 'my_offer_count') }));

// Join links -------------------------------------------------------------------------------------------------------

// What a join link shows before signing in. Neutral ({state: 'unavailable'}) for anything that is not a live link; the
// token is never part of the answer.
async function joinPreview(_request: Request, context: Context) {
  try {
    const { token } = await context.params;
    if (!TOKEN.test(token ?? '')) return Response.json({ success: true, data: { state: 'unavailable' } });
    return Response.json({ success: true, data: await rpc(publicClient(), 'join_link_preview', { p_token: token }) });
  } catch (error) {
    return teamingError(error, 'join_preview');
  }
}

async function joinUse(request: Request, context: Context) {
  try {
    const { supabase } = await signedIn(request);
    const { token } = await context.params;
    if (!TOKEN.test(token ?? '')) throw { status: 400 };
    return Response.json({ success: true, data: await rpc(supabase, 'use_join_link', { p_token: token }) });
  } catch (error) {
    return teamingError(error, 'join_use');
  }
}

// Captain ----------------------------------------------------------------------------------------------------------

const mySquads = signedInRoute('teaming_my_squads', (supabase) => rpc(supabase, 'my_captain_squads'));

const board = idRoute('teaming_board', (supabase, id) => rpc(supabase, 'team_squad_board', { p_entry: id }));

// The free agents of the entry's season: public card data only.
const pool = idRoute('teaming_pool', async (supabase, id) => {
  const { data: entry, error } = await supabase.from('team_entries').select('season_id').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!entry) throw { status: 404, message: 'Team not found.' };
  return rpc(supabase, 'free_agent_pool', { p_season: entry.season_id });
});

const invite = idRoute('teaming_invite', async (supabase, id, request) => {
  const { player_id: player } = await jsonBody(request);
  if (typeof player !== 'string' || !UUID.test(player)) throw { status: 400 };
  return { id: await rpc(supabase, 'invite_player', { p_entry: id, p_player: player }) };
});

// A new join link: the raw token is in this answer only.
const createLink = idRoute('teaming_create_link', async (supabase, id, request) => {
  // The body is optional: no body takes the default expiry.
  const text = await request.text();
  let parsed: unknown = {};
  try {
    if (text) parsed = JSON.parse(text);
  } catch {
    throw { status: 400 };
  }
  if (!isObject(parsed)) throw { status: 400 };
  const expires = parsed.expires_at;
  if (expires != null && (typeof expires !== 'string' || Number.isNaN(Date.parse(expires)))) throw { status: 400 };
  return rpc(supabase, 'create_join_link', { p_entry: id, p_expires_at: expires ?? null });
});

const revokeLink = idRoute('teaming_revoke_link', async (supabase, id) => {
  await rpc(supabase, 'revoke_join_link', { p_link: id });
  return null;
});

const release = idRoute('teaming_release', async (supabase, id) => {
  await rpc(supabase, 'release_player', { p_membership: id });
  return null;
});

// Dictator ---------------------------------------------------------------------------------------------------------

const unplaced = dictatorRoute('teaming_unplaced', (supabase, season) => rpc(supabase, 'unplaced_players', { p_season: season }));

// Places one or several leftover players, each on the dictator's explicit choice of team. Each placement stands alone:
// the answer has a row per player, placed (with the roster place) or refused (with the reason).
const PLACE_MESSAGES: Record<string, string | null> = { '22023': null, '23505': null, '23514': null, P0002: null, '42501': 'You are not allowed to do that.' };
const place = dictatorRoute('teaming_place', async (supabase, season, request) => {
  const { placements } = await jsonBody(request);
  if (!Array.isArray(placements) || placements.length < 1 || placements.length > 100) throw { status: 400 };
  for (const p of placements) {
    if (!isObject(p) || typeof p.player_id !== 'string' || !UUID.test(p.player_id) || typeof p.team_entry_id !== 'string' || !UUID.test(p.team_entry_id)
      || (p.jersey_number != null && !Number.isInteger(p.jersey_number)) || (p.position != null && typeof p.position !== 'string')) throw { status: 400 };
  }
  // Only this season's team entries.
  const entries = [...new Set(placements.map((p) => p.team_entry_id as string))];
  const { data: found, error } = await supabase.from('team_entries').select('id').eq('season_id', season).in('id', entries);
  if (error) throw error;
  const inSeason = new Set((found ?? []).map((e) => e.id as string));
  const results = [];
  for (const p of placements) {
    if (!inSeason.has(p.team_entry_id as string)) {
      results.push({ player_id: p.player_id, status: 'refused', message: 'That team is not in this season.' });
      continue;
    }
    const { data, error: placeError } = await supabase.rpc('place_unplaced_player', {
      p_player: p.player_id, p_entry: p.team_entry_id, p_jersey_number: p.jersey_number ?? null, p_position: p.position ?? null,
    });
    if (placeError) {
      const code = (placeError as { code?: string }).code ?? '';
      if (!(code in PLACE_MESSAGES)) throw placeError;
      results.push({ player_id: p.player_id, status: 'refused', message: PLACE_MESSAGES[code] ?? placeError.message });
    } else {
      results.push({ player_id: p.player_id, status: 'placed', membership_id: data });
    }
  }
  return results;
});

// The dictator's FUT save keyed by player, for a player with no roster place.
const saveCard = dictatorRoute('teaming_player_card', async (supabase, player, request) => {
  const b = await jsonBody(request);
  if (typeof b.first_name !== 'string' || (b.last_name != null && typeof b.last_name !== 'string')
    || (b.overall_rating != null && !Number.isInteger(b.overall_rating)) || (b.attributes != null && !isObject(b.attributes))) throw { status: 400 };
  await rpc(supabase, 'update_player_card', {
    p_player: player, p_first_name: b.first_name, p_last_name: b.last_name ?? '', p_overall_rating: b.overall_rating ?? null, p_attributes: b.attributes ?? {},
  });
  return null;
});

export const teamingOffers = { GET: myOffers, POST: askTeam };
export const teamingOffer = { POST: respond };
export const teamingPlace = { DELETE: leave };
export const teamingOfferCount = { GET: offerCount };
export const teamingJoin = { GET: joinPreview, POST: joinUse };
export const captainSquads = { GET: mySquads };
export const captainSquad = { GET: board };
export const captainPool = { GET: pool };
export const captainInvites = { POST: invite };
export const captainLinks = { POST: createLink };
export const captainLink = { DELETE: revokeLink };
export const captainOffer = { POST: respond };
export const captainPlace = { DELETE: release };
export const teamingUnplaced = { GET: unplaced };
export const teamingPlaceUnplaced = { POST: place };
export const teamingPlayerCard = { PUT: saveCard };
