// The scorer's offline queue. While the phone has no connection, each change to a match is kept on the device in
// order, with a stable action id, and shown at once on a local copy of the match. When the connection returns the
// queue is sent in order; the server applies each action id once, so a retry or a second delivery changes nothing.
// A queued edit against an event that changed meanwhile becomes a conflict for the scorer to settle; a refusal because
// the scorer is no longer assigned keeps what was not sent as a read-only list.
//
// Storage is localStorage, one entry per account and match: { snapshot, actions, readOnly }. The snapshot is the last
// match read from the server ({ match, events, players }).
import { countsFor, isGoal, isKick, otherTeam, storedTotals } from './scorerModel';

const KEY = (user, match) => `sl-scorer:${user}:${match}`;
const empty = () => ({ snapshot: null, actions: [], readOnly: null });

export function loadStore(user, match, storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(KEY(user, match));
    return raw ? { ...empty(), ...JSON.parse(raw) } : empty();
  } catch {
    return empty();
  }
}

export function saveStore(user, match, store, storage = globalThis.localStorage) {
  try {
    if (!store.actions.length && !store.readOnly && !store.snapshot) storage?.removeItem(KEY(user, match));
    else storage?.setItem(KEY(user, match), JSON.stringify(store));
  } catch { /* a full or blocked storage leaves the queue in memory only */ }
}

const newId = () => globalThis.crypto.randomUUID();

/** A queued action: the live-route body with its own action id, what it says in the list, and its state. */
export const queued = (body, label, at = new Date().toISOString()) => ({ id: newId(), body: { ...body, action_id: undefined }, label, at, state: 'pending' });

export const pendingCount = (store) => store.actions.filter((a) => a.state === 'pending').length;
export const conflicts = (store) => store.actions.filter((a) => a.state === 'conflict');

// The -1 button offline: the newest goal of that side with no scorer, as a void of that goal (so a replay removes the
// same goal), or the goals to choose from.
export function takeBackOffline(snapshot, side) {
  const { match, events } = snapshot;
  const team = side === 'home' ? match.home_team_id : match.away_team_id;
  const forSide = events.filter((e) => isGoal(e.kind) && !e.voided_at && countsFor(e, match) === team);
  const blank = forSide.filter((e) => e.kind === 'goal' && !e.player_id).sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')));
  if (blank.length) return { body: { action: 'void_event', event_id: blank[0].id, version: blank[0].version, reason: 'Score corrected (-1)' } };
  return { candidates: forSide };
}

// The +1 button offline: a goal with no scorer yet, recorded as an event with its own id.
export const goalOffline = (match, side, minute) => ({
  action: 'add_event', event: { id: newId(), kind: 'goal', team_id: side === 'home' ? match.home_team_id : match.away_team_id, minute },
});

const scoreOf = (match, events) => {
  const goals = events.filter((e) => isGoal(e.kind) && !e.voided_at);
  return {
    home_score: goals.filter((e) => countsFor(e, match) === match.home_team_id).length,
    away_score: goals.filter((e) => countsFor(e, match) === match.away_team_id).length,
  };
};

const minuteOf = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const n = parseInt(String(value), 10);
  return Number.isNaN(n) ? null : n;
};

// What the match looks like once an action is applied, so the screen shows a queued change straight away. Only a
// local view: the server's answer replaces it after the sync.
export function applyLocally(snapshot, body) {
  if (!snapshot) return snapshot;
  const match = { ...snapshot.match };
  let events = snapshot.events;
  switch (body.action) {
    case 'add_event': {
      const e = body.event;
      if (events.some((x) => x.id === e.id)) break;
      events = [...events, { player_id: null, assist_player_id: null, added_minute: null, ...e, minute: minuteOf(e.minute), version: 1, created_at: new Date().toISOString(), pending: true }];
      if (isGoal(e.kind) && match.status === 'scheduled') match.status = 'live';
      break;
    }
    case 'score_step':
      if (body.delta === 1) return applyLocally(snapshot, goalOffline(match, body.side, body.minute));
      break;
    case 'edit_event': {
      const c = { ...body.changes };
      if ('minute' in c) c.minute = minuteOf(c.minute);
      events = events.map((x) => (x.id === body.event_id ? { ...x, ...c, version: x.version + 1, pending: true } : x));
      break;
    }
    case 'void_event':
      events = events.filter((x) => x.id !== body.event_id);
      break;
    case 'update_time':
      Object.assign(match, { status: 'live' },
        body.minute !== undefined ? { minute: body.minute } : {},
        body.timer_start_time !== undefined ? { timer_start_time: body.timer_start_time } : {},
        body.timer_calibration !== undefined ? { timer_calibration: body.timer_calibration } : {});
      break;
    case 'half_time': {
      // The break shows in the timeline at once; the server records it as its own event when this is sent.
      const at = minuteOf(body.minute);
      Object.assign(match, { status: 'live', minute: 'HT', timer_start_time: null }, Number.isInteger(body.timer_calibration) ? { timer_calibration: body.timer_calibration } : {});
      if (!events.some((x) => x.kind === 'half_time')) {
        events = [...events, { id: `half-time-${match.id}`, kind: 'half_time', team_id: null, player_id: null, assist_player_id: null, minute: at, added_minute: null, version: 1, created_at: new Date().toISOString(), pending: true }];
      }
      break;
    }
    case 'close_match':
      Object.assign(match, { status: 'completed', minute: 'FT', timer_start_time: null },
        body.home_penalties !== undefined ? { home_penalties: body.home_penalties, away_penalties: body.away_penalties } : {});
      break;
    case 'set_penalties':
      Object.assign(match, { home_penalties: body.home_penalties, away_penalties: body.away_penalties });
      break;
    default:
      break;
  }
  if (!match.result_kind || match.result_kind === 'played') {
    Object.assign(match, scoreOf(match, events));
    // The shoot-out totals follow the kicks, as the database derives them.
    const hadKicks = snapshot.events.some(isKick);
    if (hadKicks || events.some(isKick)) Object.assign(match, storedTotals(events, match, hadKicks));
  }
  return { ...snapshot, match, events };
}

/** The server's copy with every action still waiting applied on top. */
export const withQueue = (snapshot, store) => store.actions.filter((a) => a.state === 'pending').reduce((s, a) => applyLocally(s, a.body), snapshot);

// Send what is waiting, in order. `post(body)` is one request to the live route ({ ok, status, ... }). Returns the new
// store and what happened: 'done' (all sent), 'offline' (stopped, still waiting), 'signed-out', 'busy' or 'revoked'.
export async function syncQueue(store, post) {
  const actions = [...store.actions];
  let outcome = 'done';
  for (let i = 0; i < actions.length; i += 1) {
    const item = actions[i];
    if (item.state !== 'pending') continue;
    const answer = await post({ ...item.body, action_id: item.id });
    if (answer.ok) { actions[i] = null; continue; }
    if (answer.status === 0) { outcome = 'offline'; break; }
    if (answer.status === 401) { outcome = 'signed-out'; break; }
    if (answer.status === 409 && answer.busy) { outcome = 'busy'; break; }
    if (answer.status === 403) {
      const left = actions.filter(Boolean).filter((a) => a.state !== 'done');
      return { store: { ...store, actions: [], readOnly: { reason: answer.message || 'You are not assigned to score this match any more.', actions: [...(store.readOnly?.actions ?? []), ...left] } }, outcome: 'revoked' };
    }
    if (answer.status === 409 && answer.event) {
      actions[i] = { ...item, state: 'conflict', server: answer.event };
      continue;
    }
    actions[i] = { ...item, state: 'rejected', message: answer.message || 'The server refused this change.' };
  }
  return { store: { ...store, actions: actions.filter(Boolean) }, outcome };
}

// Settle a conflict: drop the queued change, or send it again as a correction against the version now shown.
export function discardAction(store, id) {
  return { ...store, actions: store.actions.filter((a) => a.id !== id) };
}

export function resubmitAction(store, id) {
  return {
    ...store,
    actions: store.actions.map((a) => {
      if (a.id !== id || a.state !== 'conflict') return a;
      const body = { ...a.body, version: a.server.version };
      return { ...queued(body, a.label), at: a.at };
    }),
  };
}

/** The unsent changes as plain text, to keep or pass on to whoever now scores the match. */
export function unsentText(store, match) {
  const name = (id) => (id === match?.home_team_id ? match.home?.name : id === match?.away_team_id ? match.away?.name : null);
  const lines = (store.readOnly?.actions ?? []).map((a) => `${a.at}  ${a.label}${a.body.event?.team_id ? ` (${name(a.body.event.team_id) ?? 'team'})` : ''}`);
  return lines.join('\n');
}

// Exported for tests.
export const _internal = { KEY, otherTeam };
