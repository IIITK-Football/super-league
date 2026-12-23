import { handleError } from '../lib/errorHandler';
import { callerClient } from '../lib/roster/access';
import { planScoreStep, parseEventInput, parseMinute, EVENT_KINDS, type EventRow } from '../lib/matchEvents';

// Live scoring on match events (D-08). Events are what happened; the score is a cache the database recomputes from
// the non-voided events in the same transaction, so the route never writes a score. Authorization: a dictator or a
// scorer assigned to the match (can_score), and every write runs as the caller, so row level security says the same.
// A referee assigned to the match (can_referee) sends only clock and half_time, and add, edit or void on yellow and red
// cards; anything else is a 403 (SL-125).
//
// Actions (POST { match_id, action, ... }):
//   add_event    { event: { id?, kind, team_id, player_id?, assist_player_id?, detail?, minute?, added_minute? } }
//                kinds: goal, own_goal, yellow, red, penalty_miss (taker), sub (off in player_id, on in assist_player_id);
//                detail on a goal: penalty, free_kick or header
//                shootout_kick (taker in player_id, kick_scored true or false, kick_order the team's turn, filled in as
//                the team's next turn when left out): never a goal; the kicks make the shoot-out totals
//                idempotent on id: a replay returns the stored event, different content for the same id is a 409
//   edit_event   { event_id, version, changes: { kind?, team_id?, player_id?, assist_player_id?, detail?, minute?, added_minute? } }
//                the version is the one the client last saw; a mismatch is a 409 with the current event
//   void_event   { event_id, version, reason }   removal is voiding: the event stays, with who and why
//   score_step   { side: 'home' | 'away', delta: 1 | -1 }   +1 adds an unattributed goal; -1 voids the newest
//                unattributed goal of that side, or answers 409 with the goals to choose from
//   clock        { step, args?, at? }   the match clock (public.match_clock, the one writer): step is start, pause, resume,
//                set_clock {seconds}, end, choose {choice, extra_half_minutes?}, added {minutes} or half_minutes
//                {minutes}; at is when the scorer acted (ISO, their phone's time corrected to the server's), so a
//                queued action lands at the right second
//   half_time    the end of the first half (the clock's end step), kept for actions queued before the clock had periods
//   close_match  { home_penalties?, away_penalties? }   full time, with the shootout totals when there was one
//   set_penalties { home_penalties, away_penalties }    correct the shootout totals (both numbers, or both null)
//                totals by hand are for a match without kicks; while a kick stands they follow the kicks (409)
//   award_result { kind: 'played' | 'walkover' | 'forfeit', home?, away?, reason? }   set or clear an awarded result
//                (award_match_result: the scorer owns the result; it counts as a result change for the regrade)
const fail = (status: number, message: string, extra: Record<string, unknown> = {}) => Response.json({ success: false, message, ...extra }, { status });

function mapDbError(error: { code?: string; message?: string }) {
  if (error.code === '42501') return fail(403, 'Forbidden: you are not assigned to score this match.');
  if (error.code === '22023') return fail(409, error.message ?? 'The match changed.');
  if (error.code === '23505') {
    return fail(409, /one_kick_per_turn/.test(error.message ?? '') ? 'That turn already has a kick. Correct the kick shown instead.' : 'That event id is already used.');
  }
  if (error.code === '23514' || error.code === '23503' || error.code === '22P02' || error.code === '22003') {
    const message = error.message ?? 'The event is not valid.';
    return fail(/voided|awarded|follow the kicks|not level/i.test(message) ? 409 : 400, message);
  }
  return null;
}

// Shootout totals: both whole numbers from 0 to 99, or both null (no shootout).
function parsePenalties(body: { home_penalties?: unknown; away_penalties?: unknown }):
  { ok: true; value: { home_penalties: number | null; away_penalties: number | null } } | { ok: false; message: string } {
  const { home_penalties: h, away_penalties: a } = body;
  if (h === null && a === null) return { ok: true, value: { home_penalties: null, away_penalties: null } };
  const valid = (n: unknown) => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 99;
  if (!valid(h) || !valid(a)) return { ok: false, message: 'Enter both shootout totals as whole numbers from 0 to 99.' };
  return { ok: true, value: { home_penalties: h as number, away_penalties: a as number } };
}

const CLOCK_STEPS = ['start', 'pause', 'resume', 'set_clock', 'end', 'choose', 'added', 'half_minutes', 'undo_kickoff'];
const CLOCK_MESSAGES: Record<string, string> = {
  start: 'Kick-off.', undo_kickoff: 'Kick-off undone. The match is ready to start again.', pause: 'Clock paused.', resume: 'Clock running.', set_clock: 'Clock corrected.', end: 'Whistle.',
  choose: 'Next period chosen.', added: 'Added time shown.', half_minutes: 'Half length saved.',
};
const EVENT_COLUMNS = 'id, match_id, team_id, kind, player_id, assist_player_id, detail, kick_order, kick_scored, minute, added_minute, version, source, created_at, updated_at, voided_at, void_reason';

async function currentMatch(supabase: any, matchId: string) {
  const { data } = await supabase.from('matches').select('id, home_team_id, away_team_id, home_score, away_score, home_penalties, away_penalties, status, minute, period, half_minutes, extra_half_minutes, after_level, added_minutes, period_started_at, period_elapsed_seconds, live_deadline_at, kickoff_undone_at, events_version, result_kind, result_reason').eq('id', matchId).maybeSingle();
  return data;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// JSON with its keys sorted at every level, so the same action hashes the same however its fields were ordered.
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().filter((k) => (value as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

export async function requestHash(content: unknown): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonicalJson(content)));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// A referee runs the clock and books, corrects or removes yellow and red cards; nothing else. Row level security and
// match_clock say the same; this answers first with a clear message. Returns the refusal, or null when allowed.
export const REFEREE_ONLY = 'Forbidden: a referee records the clock and cards only.';
const REFEREE_ACTIONS = ['clock', 'half_time', 'add_event', 'edit_event', 'void_event'];
const isCard = (kind: unknown) => kind === 'yellow' || kind === 'red';
async function refereeRefusal(supabase: any, matchId: string, body: any): Promise<string | null> {
  const { action } = body;
  if (!REFEREE_ACTIONS.includes(action)) return REFEREE_ONLY;
  if (action === 'add_event') return isCard(body.event?.kind) ? null : REFEREE_ONLY;
  if (action === 'edit_event' || action === 'void_event') {
    if (action === 'edit_event' && body.changes?.kind !== undefined && !isCard(body.changes.kind)) return REFEREE_ONLY;
    if (typeof body.event_id !== 'string' || !UUID.test(body.event_id)) return null; // the action itself says what is missing
    const { data: existing } = await supabase.from('match_events').select('kind').eq('id', body.event_id).eq('match_id', matchId).maybeSingle();
    if (existing && !isCard(existing.kind)) return REFEREE_ONLY;
  }
  return null;
}

type Claim = { supabase: any; id: string };
async function release(claim: Claim) {
  try { await claim.supabase.rpc('release_match_action', { p_action_id: claim.id }); } catch { /* an unreleased claim lapses after two minutes */ }
}

export async function POST(request: Request) {
  let claimed: Claim | null = null;
  try {
    const body = await request.json();
    const { match_id, action } = body;
    if (!match_id || !action) throw { status: 400, message: 'match_id and action are required.' };

    const supabase = await callerClient(request);
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) throw { status: 401, message: 'Unauthorized: Please log in.' };

    // A dictator, or a scorer with an unexpired assignment to this match or its season. A captain or a normal
    // account is refused, and the writes below also run as the caller, so row level security says the same.
    const { data: allowed, error: scoreErr } = await supabase.rpc('can_score', { p_match: match_id });
    if (scoreErr) throw { status: 500, message: 'Could not check scoring access.' };
    // Someone who cannot score may still referee it (can_referee): the clock and cards only (SL-125).
    let referee = false;
    if (!allowed) {
      const { data: refereeing, error: refereeErr } = await supabase.rpc('can_referee', { p_match: match_id });
      if (refereeErr) throw { status: 500, message: 'Could not check scoring access.' };
      if (!refereeing) throw { status: 403, message: 'Forbidden: you are not assigned to score this match.' };
      referee = true;
    }

    const match = await currentMatch(supabase, match_id);
    if (!match) throw { status: 404, message: 'Match not found.' };

    if (referee) {
      const refused = await refereeRefusal(supabase, match_id, body);
      if (refused) return fail(403, refused, { referee: true });
    }

    const done = async (message: string, extra: Record<string, unknown> = {}) => {
      const fresh = await currentMatch(supabase, match_id);
      return Response.json({ success: true, message, match: fresh, server_time: Date.now(), ...extra });
    };
    const markLive = async () => {
      if (match.status === 'scheduled') await supabase.from('matches').update({ status: 'live' }).eq('id', match_id);
    };

    // An action sent with an action_id (the scorer's phone does, so a queued action can be delivered again after a lost
    // connection) is claimed first: a replay returns the answer stored the first time and applies nothing; the same id
    // with other content is refused. The claim checks the caller's scoring access again, on every delivery.
    const actionId = body.action_id === undefined ? crypto.randomUUID() : body.action_id;
    const undoneAt = body.kickoff_undone_at ?? null;
    if (undoneAt !== null && (typeof undoneAt !== 'string' || !Number.isFinite(Date.parse(undoneAt)))) {
      return fail(400, 'kickoff_undone_at must be an ISO timestamp.');
    }
    if (typeof actionId !== 'string' || !UUID.test(actionId)) throw { status: 400, message: 'action_id must be a UUID.' };
    const { action_id: _id, ...content } = body;
    const { data: claim, error: claimErr } = await supabase.rpc('claim_current_match_action', {
      p_action_id: actionId, p_match: match_id, p_action: action, p_hash: await requestHash(content),
      p_kickoff_undone_at: undoneAt,
    });
    if (claimErr) {
      if (claimErr.code === '42501') throw { status: 403, message: 'Forbidden: you are not assigned to score this match.' };
      if (claimErr.code === '22023') throw { status: 400, message: claimErr.message };
      throw claimErr;
    }
    if (claim?.state === 'replay') return Response.json({ ...claim.response, replayed: true });
    if (claim?.state === 'mismatch') return fail(409, 'That action id already holds a different action.', { mismatch: true });
    if (claim?.state === 'kickoff_changed') return fail(409, 'Kick-off changed. Reload the match before recording this change.');
    if (claim?.state === 'busy') return fail(409, 'This action is being saved by another request. Try again in a moment.', { busy: true });
    claimed = { supabase, id: actionId };

    const apply = async (): Promise<Response> => {
    switch (action) {
      case 'add_event': {
        const parsed = parseEventInput(body.event, match);
        if (!parsed.ok) throw { status: 400, message: parsed.message };
        const ev = parsed.event;
        const { data: existing } = await supabase.from('match_events').select(EVENT_COLUMNS).eq('id', ev.id).maybeSingle();
        if (existing) {
          const same = existing.match_id === match_id && existing.kind === ev.kind && existing.team_id === ev.team_id
            && (existing.player_id ?? null) === (ev.player_id ?? null) && (existing.assist_player_id ?? null) === (ev.assist_player_id ?? null)
            && (existing.minute ?? null) === (ev.minute ?? null) && (existing.detail ?? null) === (ev.detail ?? null)
            && (existing.kick_scored ?? null) === (ev.kick_scored ?? null)
            && (ev.kick_order === undefined || (existing.kick_order ?? null) === (ev.kick_order ?? null));
          if (!same) return fail(409, 'That event id already holds a different event.', { event: existing });
          return Response.json({ success: true, message: 'Event already recorded.', replayed: true, event: existing, match: await currentMatch(supabase, match_id) });
        }
        if (ev.kind === 'shootout_kick' && (ev.kick_order === undefined || ev.kick_order === null)) {
          // The team's next turn, after its kicks that stand (the database refuses a turn taken twice).
          const { data: last } = await supabase.from('match_events').select('kick_order').eq('match_id', match_id).eq('team_id', ev.team_id)
            .eq('kind', 'shootout_kick').is('voided_at', null).order('kick_order', { ascending: false }).limit(1).maybeSingle();
          ev.kick_order = (last?.kick_order ?? 0) + 1;
        }
        const { data, error } = await supabase.from('match_events').insert({ ...ev, match_id }).select(EVENT_COLUMNS).single();
        if (error) return mapDbError(error) ?? Promise.reject(error);
        if (ev.kind === 'goal' || ev.kind === 'own_goal') await markLive();
        const said = ev.kind === 'yellow' || ev.kind === 'red' ? 'Card recorded.'
          : ev.kind === 'penalty_miss' ? 'Missed penalty recorded.'
          : ev.kind === 'sub' ? 'Substitution recorded.'
          : ev.kind === 'shootout_kick' ? (ev.kick_scored ? 'Kick scored.' : 'Kick missed.')
          : ev.player_id ? 'Goal recorded.' : 'Goal recorded; the scorer is not known yet.';
        return done(said, { event: data });
      }

      case 'edit_event': {
        if (!body.event_id || !Number.isInteger(body.version)) throw { status: 400, message: 'event_id and the version you last saw are required.' };
        const parsed = parseEventInput({ ...(body.changes ?? {}), id: body.event_id }, match, { partial: true });
        if (!parsed.ok) throw { status: 400, message: parsed.message };
        const { id: _id, ...changes } = parsed.event as EventRow & { id: string };
        if (!Object.keys(changes).length) throw { status: 400, message: 'Nothing to change.' };
        const { data, error } = await supabase.from('match_events').update(changes).eq('id', body.event_id).eq('match_id', match_id).eq('version', body.version).select(EVENT_COLUMNS).maybeSingle();
        if (error) return mapDbError(error) ?? Promise.reject(error);
        if (!data) {
          const { data: cur } = await supabase.from('match_events').select(EVENT_COLUMNS).eq('id', body.event_id).eq('match_id', match_id).maybeSingle();
          if (!cur) throw { status: 404, message: 'Event not found.' };
          return fail(409, 'This event changed since you loaded it. Review the current version and try again.', { event: cur });
        }
        return done(data.kind === 'shootout_kick' ? 'Kick corrected.' : 'Event updated.', { event: data });
      }

      case 'void_event': {
        if (!body.event_id || !Number.isInteger(body.version)) throw { status: 400, message: 'event_id and the version you last saw are required.' };
        const reason = String(body.reason ?? '').trim();
        if (!reason) throw { status: 400, message: 'A reason is required to void an event.' };
        const { data, error } = await supabase.from('match_events')
          .update({ voided_at: new Date().toISOString(), void_reason: reason })
          .eq('id', body.event_id).eq('match_id', match_id).eq('version', body.version).is('voided_at', null).select(EVENT_COLUMNS).maybeSingle();
        if (error) return mapDbError(error) ?? Promise.reject(error);
        if (!data) {
          const { data: cur } = await supabase.from('match_events').select(EVENT_COLUMNS).eq('id', body.event_id).eq('match_id', match_id).maybeSingle();
          if (!cur) throw { status: 404, message: 'Event not found.' };
          return fail(409, cur.voided_at ? 'This event is already voided.' : 'This event changed since you loaded it. Review the current version and try again.', { event: cur });
        }
        return done(data.kind === 'shootout_kick' ? 'Kick removed.' : 'Event voided and the score adjusted.', { event: data });
      }

      case 'score_step': {
        const { data: events } = await supabase.from('match_events').select(EVENT_COLUMNS).eq('match_id', match_id).is('voided_at', null);
        const plan = planScoreStep((events ?? []) as EventRow[], match, body.side, body.delta);
        if (!plan.ok) throw { status: 400, message: plan.message };
        if (plan.action === 'choose') {
          return fail(409, 'Every goal for that side has a scorer. Choose the goal to correct.', { candidates: plan.candidates });
        }
        if (plan.action === 'add') {
          const { data, error } = await supabase.from('match_events').insert({ id: body.id ?? crypto.randomUUID(), match_id, team_id: plan.team_id, kind: 'goal', minute: parseMinute(body.minute).minute }).select(EVENT_COLUMNS).single();
          if (error) return mapDbError(error) ?? Promise.reject(error);
          await markLive();
          return done('Goal added; the scorer is not known yet.', { event: data });
        }
        const { data, error } = await supabase.from('match_events')
          .update({ voided_at: new Date().toISOString(), void_reason: 'Score corrected (-1)' })
          .eq('id', plan.event_id).eq('match_id', match_id).is('voided_at', null).select(EVENT_COLUMNS).maybeSingle();
        if (error) return mapDbError(error) ?? Promise.reject(error);
        if (!data) return fail(409, 'That goal changed; try again.');
        return done('The unattributed goal was voided and the score adjusted.', { event: data });
      }

      case 'clock':
      case 'half_time': {
        const step = action === 'half_time' ? 'end' : body.step;
        if (!CLOCK_STEPS.includes(step)) return fail(400, `Choose a clock step: ${CLOCK_STEPS.join(', ')}.`);
        if (action === 'half_time' && match.period !== 'first_half') return fail(409, 'Half time ends the first half, and the first half is not on.');
        const args = body.args ?? {};
        if (typeof args !== 'object' || Array.isArray(args)) return fail(400, 'args must be an object.');
        const at = body.at === undefined || body.at === null ? null : new Date(body.at);
        if (at && Number.isNaN(at.getTime())) return fail(400, 'at must be a time (ISO 8601).');
        const { error } = await supabase.rpc('match_clock', { p_match: match_id, p_action: step, p_args: step === 'undo_kickoff' ? { ...args, action_id: actionId } : args, p_at: at?.toISOString() ?? null });
        if (error) {
          if (error.code === '42501') return fail(403, 'Forbidden: you are not assigned to score this match.');
          // A step that does not fit the match's period now (sent twice, or after another scorer moved it on).
          if (error.code === '22023' || error.code === '23514') return fail(409, error.message);
          return mapDbError(error) ?? Promise.reject(error);
        }
        return done(CLOCK_MESSAGES[step] ?? 'Clock updated.');
      }

      case 'close_match': {
        const patch: Record<string, unknown> = { status: 'completed', minute: 'FT' };
        if (body.home_penalties !== undefined || body.away_penalties !== undefined) {
          const shootout = parsePenalties(body);
          if (!shootout.ok) return fail(400, shootout.message);
          Object.assign(patch, shootout.value);
        }
        const { error } = await supabase.from('matches').update(patch).eq('id', match_id);
        if (error) return mapDbError(error) ?? Promise.reject(error);
        return done('Full time. The result is saved.');
      }

      case 'set_penalties': {
        const shootout = parsePenalties(body);
        if (!shootout.ok) return fail(400, shootout.message);
        const { error } = await supabase.from('matches').update(shootout.value).eq('id', match_id);
        if (error) return mapDbError(error) ?? Promise.reject(error);
        return done(shootout.value.home_penalties === null ? 'The shootout was removed.' : 'Shootout totals saved.');
      }

      case 'award_result': {
        const kind = body.kind;
        if (!['played', 'walkover', 'forfeit'].includes(kind)) return fail(400, 'Choose played, walkover or forfeit.');
        const reason = String(body.reason ?? '').trim();
        const home = Number(body.home);
        const away = Number(body.away);
        if (kind !== 'played') {
          if (!reason) return fail(400, 'An awarded result needs a reason.');
          if (!Number.isInteger(home) || !Number.isInteger(away) || home < 0 || away < 0 || home > 99 || away > 99) {
            return fail(400, 'Enter the awarded score as two whole numbers from 0 to 99.');
          }
        }
        const { error } = await supabase.rpc('award_match_result', {
          p_match: match_id, p_kind: kind, p_home: kind === 'played' ? 0 : home, p_away: kind === 'played' ? 0 : away, p_reason: reason,
        });
        if (error) {
          if (error.code === '23514') return fail(409, error.message ?? 'This match has goal events; void them before awarding a result.');
          if (error.code === '22023') return fail(400, error.message ?? 'The awarded result is not valid.');
          return mapDbError(error) ?? Promise.reject(error);
        }
        return done(kind === 'played' ? 'The awarded result was cleared; the score follows the events.' : `${kind === 'walkover' ? 'Walkover' : 'Forfeit'} awarded.`);
      }

      default:
        throw { status: 400, message: `Unknown action type. Use one of add_event, edit_event, void_event, score_step, clock, half_time, close_match, set_penalties, award_result (event kinds: ${EVENT_KINDS.join(', ')}).` };
    }
    };

    const response = await apply();
    if (claimed) {
      if (response.ok) await supabase.rpc('finish_match_action', { p_action_id: claimed.id, p_response: await response.clone().json() });
      else await release(claimed);
      claimed = null;
    }
    return response;
  } catch (error) {
    if (claimed) await release(claimed);
    return handleError(error, 'Live Match Update');
  }
}
