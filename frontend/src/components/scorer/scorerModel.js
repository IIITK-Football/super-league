// The scorer workspace's pure helpers. The requests they build are exactly the bodies POST /admin/matches/live accepts
// (without match_id). An event's team_id is the team of the player involved: for an own goal that is the conceding
// player's own team, and the goal counts for the other side.
// The kinds a scorer records. Half time is written by the Half time button, never chosen here.
export const KINDS = { goal: 'Goal', own_goal: 'Own goal', yellow: 'Yellow card', red: 'Red card', penalty_miss: 'Missed penalty', sub: 'Substitution' };
export const KIND_NAMES = { ...KINDS, half_time: 'Half time' };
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
export function resultRequests(match, draft, closing) {
  const awarded = draft.kind !== 'played';
  const requests = [];
  if (awarded) {
    requests.push({ action: 'award_result', kind: draft.kind, home: draft.home, away: draft.away, reason: draft.reason.trim() });
    return requests;
  }
  if (match.result_kind && match.result_kind !== 'played') requests.push({ action: 'award_result', kind: 'played' });
  const pens = draft.shootout ? { home_penalties: draft.homePens, away_penalties: draft.awayPens } : {};
  if (closing) requests.push({ action: 'close_match', ...pens });
  else {
    const before = match.home_penalties ?? null;
    const changed = draft.shootout ? before !== draft.homePens || match.away_penalties !== draft.awayPens : before !== null;
    if (changed) requests.push({ action: 'set_penalties', ...(draft.shootout ? pens : { home_penalties: null, away_penalties: null }) });
  }
  return requests;
}
