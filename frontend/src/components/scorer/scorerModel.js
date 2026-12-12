// The scorer workspace's pure helpers. The requests they build are exactly the bodies POST /admin/matches/live accepts
// (without match_id). An event's team_id is the team of the player involved: for an own goal that is the conceding
// player's own team, and the goal counts for the other side.
// The kinds a scorer records. Half time is written by the Half time button, never chosen here.
export const KINDS = { goal: 'Goal', own_goal: 'Own goal', yellow: 'Yellow card', red: 'Red card', penalty_miss: 'Missed penalty', sub: 'Substitution' };
// A shoot-out kick is recorded from the Shoot-out panel, never chosen in the event sheet.
export const KIND_NAMES = { ...KINDS, half_time: 'Half time', shootout_kick: 'Shoot-out kick' };
// How a goal was scored (optional).
export const DETAILS = { penalty: 'Penalty', free_kick: 'Free kick', header: 'Header' };
export const isCard = (kind) => kind === 'yellow' || kind === 'red';
export const isGoal = (kind) => kind === 'goal' || kind === 'own_goal';
export const otherTeam = (match, teamId) => (teamId === match.home_team_id ? match.away_team_id : match.home_team_id);

/** The team a goal counts for (null for a card). */
export const countsFor = (event, match) => {
  if (!isGoal(event.kind)) return null;
  return event.kind === 'own_goal' ? otherTeam(match, event.team_id) : event.team_id;
};

export const isKick = (event) => event.kind === 'shootout_kick';

/** A team's shoot-out kicks that stand, in the order taken. */
export const kicksOf = (events, teamId) => events.filter((e) => isKick(e) && !e.voided_at && e.team_id === teamId)
  .sort((a, b) => (a.kick_order ?? 0) - (b.kick_order ?? 0) || String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')));

/** The team's next turn: one after its last kick that stands. */
export const nextKickOrder = (events, teamId) => kicksOf(events, teamId).reduce((top, e) => Math.max(top, e.kick_order ?? 0), 0) + 1;

/** The shoot-out as it stands: each side's kicks and scored kicks, level or not (the running count the pages show). */
export function shootoutOf(events, match) {
  const home = kicksOf(events, match.home_team_id);
  const away = kicksOf(events, match.away_team_id);
  return { any: home.length + away.length > 0, home, away, homeScored: home.filter((e) => e.kick_scored).length, awayScored: away.filter((e) => e.kick_scored).length };
}

/**
 * The stored totals the database derives from the kicks (recompute_match_score): the scored kicks once they name a
 * winner on a level score, otherwise none. `hadKicks` says the match had a kick before (all may have been removed since).
 */
export function storedTotals(events, match, hadKicks = false) {
  const s = shootoutOf(events, match);
  if (!s.any && !hadKicks) return { home_penalties: match.home_penalties ?? null, away_penalties: match.away_penalties ?? null };
  const decided = s.any && s.homeScored !== s.awayScored && (match.home_score ?? 0) === (match.away_score ?? 0);
  return decided ? { home_penalties: s.homeScored, away_penalties: s.awayScored } : { home_penalties: null, away_penalties: null };
}

/** The request for a kick: a new one at the team's next turn, or a correction of the taker or the mark. */
export function kickRequest(form, events) {
  if (form.event_id) {
    return { action: 'edit_event', event_id: form.event_id, version: form.version, changes: { player_id: form.player_id, kick_scored: form.scored === 'scored' } };
  }
  return {
    action: 'add_event',
    event: { id: globalThis.crypto.randomUUID(), kind: 'shootout_kick', team_id: form.team_id, player_id: form.player_id, kick_scored: form.scored === 'scored', kick_order: nextKickOrder(events, form.team_id) },
  };
}

export const minuteText = ({ minute, added_minute: added }) => (minute === null || minute === undefined ? '–' : `${minute}${added ? `+${added}` : ''}′`);

/** Newest first: by minute (added time included), then by when it was recorded. Unknown minutes go last. */
export const newestFirst = (events) => [...events].sort((a, b) => {
  const at = (e) => (e.minute === null || e.minute === undefined ? -1 : e.minute * 100 + (e.added_minute ?? 0));
  return at(b) - at(a) || String(b.created_at ?? '').localeCompare(String(a.created_at ?? ''));
});

// The match list, as the scorer reads it on the day: what is live, what comes next, what has just finished.
export function groupMatches(matches) {
  const time = (m) => (m.date ? new Date(m.date).getTime() : 0);
  return [
    { key: 'live', title: 'Live', matches: matches.filter((m) => m.status === 'live').sort((a, b) => time(a) - time(b)) },
    { key: 'upcoming', title: 'Upcoming', matches: matches.filter((m) => m.status === 'scheduled' || m.status === 'upcoming').sort((a, b) => time(a) - time(b)) },
    { key: 'recent', title: 'Recent', matches: matches.filter((m) => m.status === 'completed').sort((a, b) => time(b) - time(a)).slice(0, 10) },
  ].filter((group) => group.matches.length);
}

// The clock, as the live route stores it: while it runs, timer_start_time is when it was last started and
// timer_calibration the minute it was started at; paused, `minute` holds the figure ("23'", "HT", "FT").
export function clockOf(match, now = Date.now()) {
  const text = String(match.minute ?? '');
  const stored = Number.parseInt(text, 10);
  const base = Number.isInteger(match.timer_calibration) ? match.timer_calibration : (Number.isNaN(stored) ? 0 : stored);
  if (match.status === 'completed') return { minute: Number.isNaN(stored) ? base : stored, running: false, state: 'Full time', base };
  if (text === 'HT') return { minute: base, running: false, state: 'Half time', base };
  if (match.status !== 'live') return { minute: Number.isNaN(stored) ? 0 : stored, running: false, state: 'Not started', base };
  if (match.timer_start_time) {
    const elapsed = Math.max(0, Math.floor((now - new Date(match.timer_start_time).getTime()) / 60000));
    return { minute: Math.min(150, base + elapsed), running: true, state: 'Running', base };
  }
  return { minute: Number.isNaN(stored) ? base : stored, running: false, state: 'Paused', base };
}

// The clock requests. Starting keeps the minute shown; pausing and half time stop at the minute reached.
export const startClock = (clock, now = new Date()) => ({ action: 'update_time', minute: `${clock.minute}'`, timer_start_time: now.toISOString(), timer_calibration: clock.minute });
export const pauseClock = (clock) => ({ action: 'update_time', minute: `${clock.minute}'`, timer_start_time: null, timer_calibration: clock.minute });
// Half time stops the clock at the minute reached and records the break as an event at that minute.
export const halfTime = (clock) => ({ action: 'half_time', minute: `${clock.minute}'`, timer_calibration: clock.minute });
export function nudgeClock(clock, delta, now = new Date()) {
  const minute = Math.max(0, Math.min(150, clock.minute + delta));
  return clock.running
    ? { action: 'update_time', minute: `${minute}'`, timer_start_time: now.toISOString(), timer_calibration: minute }
    : { action: 'update_time', minute: `${minute}'`, timer_start_time: null, timer_calibration: minute };
}

// The event sheet's form as request fields. `side` is the team the sheet is about: the scoring side for a goal or an
// own goal, the team of the player involved otherwise. The second player is a goal's assist or the substitute coming
// on. Half time keeps its kind and has no team: only its minute is sent.
export function eventFields(form, match) {
  const minutes = {
    minute: form.minute === '' ? null : Number(form.minute),
    added_minute: form.added === '' ? null : Number(form.added),
  };
  if (form.kind === 'half_time') return minutes;
  const goal = form.kind === 'goal';
  return {
    kind: form.kind,
    team_id: form.kind === 'own_goal' ? otherTeam(match, form.side) : form.side,
    player_id: form.player_id || null,
    assist_player_id: goal || form.kind === 'sub' ? form.assist_id || null : null,
    detail: goal ? form.detail || null : null,
    ...minutes,
  };
}

/** The form for an event already recorded. */
export const formOf = (event, match) => ({
  event_id: event.id, version: event.version, kind: event.kind, side: countsFor(event, match) ?? event.team_id,
  player_id: event.player_id ?? '', assist_id: event.assist_player_id ?? '', detail: event.detail ?? '',
  minute: event.minute === null || event.minute === undefined ? '' : String(event.minute),
  added: event.added_minute === null || event.added_minute === undefined ? '' : String(event.added_minute),
});

export function formProblem(form) {
  if (isCard(form.kind) && !form.player_id) return 'Choose the player who was carded.';
  if (form.kind === 'penalty_miss' && !form.player_id) return 'Choose who took the penalty.';
  if (form.kind === 'sub' && (!form.player_id || !form.assist_id)) return 'Choose the player going off and the player coming on.';
  const outside = (value, max) => value !== '' && !(/^\d+$/.test(String(value)) && Number(value) <= max);
  if (outside(form.minute, 150)) return 'Enter a minute from 0 to 150.';
  if (outside(form.added, 30)) return 'Enter added time from 0 to 30.';
  return null;
}

// The requests the sheet's answer needs, in order: the award (or its clearing), then the shootout or full time.
// With kicks recorded the totals follow them: the sheet never sends shoot-out totals (`kicks`).
export function resultRequests(match, draft, closing, kicks = false) {
  const awarded = draft.kind !== 'played';
  const requests = [];
  if (awarded) {
    requests.push({ action: 'award_result', kind: draft.kind, home: draft.home, away: draft.away, reason: draft.reason.trim() });
    return requests;
  }
  if (match.result_kind && match.result_kind !== 'played') requests.push({ action: 'award_result', kind: 'played' });
  if (kicks) {
    if (closing) requests.push({ action: 'close_match' });
    return requests;
  }
  const pens = draft.shootout ? { home_penalties: draft.homePens, away_penalties: draft.awayPens } : {};
  if (closing) requests.push({ action: 'close_match', ...pens });
  else {
    const before = match.home_penalties ?? null;
    const changed = draft.shootout ? before !== draft.homePens || match.away_penalties !== draft.awayPens : before !== null;
    if (changed) requests.push({ action: 'set_penalties', ...(draft.shootout ? pens : { home_penalties: null, away_penalties: null }) });
  }
  return requests;
}
