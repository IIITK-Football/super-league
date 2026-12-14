import { API_BASE_URL } from './api';

// The match clock (SL-122). The database keeps, for the current period, the instant it last started running
// (period_started_at, null while paused or in a break) and the seconds already played in it (period_elapsed_seconds).
// Every screen computes the time from those two and the server's time, so no screen drifts, a pause keeps every
// second, and a page opened late or woken from sleep shows the right time at once.
//
// The server's time is estimated the way NTP does it (Cristian's algorithm): a few requests to /api/time, the one with
// the fastest round trip kept, the server's answer taken as the midpoint of that round trip. Between syncs the time is
// counted on the monotonic performance clock, which a change to the phone's clock does not move.

export const PLAY_PERIODS = ['first_half', 'second_half', 'extra_first', 'extra_second'];

export const PERIOD_LABELS = {
  not_started: 'Not started',
  first_half: '1st half',
  half_time: 'Half time',
  second_half: '2nd half',
  full_time_pending: 'Full time',
  extra_first: 'Extra time 1st half',
  extra_break: 'Extra time break',
  extra_second: 'Extra time 2nd half',
  penalties: 'Penalties',
  finished: 'Full time',
};
// The short form a match card and the score header use.
export const PERIOD_SHORT = {
  not_started: '', first_half: '1H', half_time: 'HT', second_half: '2H', full_time_pending: 'FT', extra_first: 'ET 1',
  extra_break: 'ET HT', extra_second: 'ET 2', penalties: 'Pens', finished: 'FT',
};

// The clock fields of a match row, from the API's snake_case or a mapped object that kept them as `clock`.
export function clockFields(row) {
  const src = row?.clock ?? row ?? {};
  return {
    period: src.period ?? 'not_started',
    halfMinutes: Number(src.half_minutes ?? 45),
    extraHalfMinutes: src.extra_half_minutes == null ? null : Number(src.extra_half_minutes),
    addedMinutes: src.added_minutes == null ? null : Number(src.added_minutes),
    startedAt: src.period_started_at ? Date.parse(src.period_started_at) : null,
    deadline: src.live_deadline_at ? Date.parse(src.live_deadline_at) : null,
    elapsed: Number(src.period_elapsed_seconds ?? 0),
  };
}

// ── the server's time ──────────────────────────────────────────────────────────────────────────────────────────
const sync = { offset: 0, rtt: Infinity, at: 0, pending: null };
const monotonic = () => (typeof performance !== 'undefined' && performance.timeOrigin
  ? performance.timeOrigin + performance.now() : Date.now());

/** The server's time now, in milliseconds since the epoch, as well as it is known. */
export const serverNow = () => monotonic() + sync.offset;

/** One sample: the offset if the server answered at the midpoint of the round trip. */
export function sampleOffset(sentAt, serverTime, receivedAt) {
  return { offset: serverTime - (sentAt + receivedAt) / 2, rtt: receivedAt - sentAt };
}

/** Keeps the fastest round trip of a set of samples (NTP's clock filter). */
export function bestSample(samples) {
  return samples.reduce((best, s) => (s && Number.isFinite(s.rtt) && s.rtt >= 0 && (!best || s.rtt < best.rtt) ? s : best), null);
}

async function probe(fetchImpl) {
  const sentAt = monotonic();
  const res = await fetchImpl(`${API_BASE_URL}/time`, { cache: 'no-store' });
  const receivedAt = monotonic();
  if (!res.ok) throw new Error(`time ${res.status}`);
  const { now } = await res.json();
  return sampleOffset(sentAt, Number(now), receivedAt);
}

/** Measures the offset with `count` requests; the fastest wins. Keeps the earlier estimate when every request fails. */
export function syncServerTime({ count = 5, fetchImpl = globalThis.fetch } = {}) {
  if (sync.pending) return sync.pending;
  sync.pending = (async () => {
    const samples = [];
    for (let i = 0; i < count; i += 1) {
      try { samples.push(await probe(fetchImpl)); } catch { /* offline: keep what is known */ }
    }
    const best = bestSample(samples);
    if (best) Object.assign(sync, { offset: best.offset, rtt: best.rtt, at: monotonic() });
    return { offset: sync.offset, rtt: sync.rtt };
  })().finally(() => { sync.pending = null; });
  return sync.pending;
}

let started = false;
/** Syncs now, every five minutes, and when the page comes back to view or the connection returns. */
export function startServerTimeSync() {
  // Under Vitest the page's own fetch mocks answer every request; the sync is tested on its own (syncServerTime).
  if (started || typeof window === 'undefined' || import.meta.env.MODE === 'test') return;
  started = true;
  syncServerTime();
  setInterval(() => syncServerTime(), 5 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncServerTime(); });
  window.addEventListener('online', () => syncServerTime());
}

// ── the time a match shows ─────────────────────────────────────────────────────────────────────────────────────
const pad = (n) => String(n).padStart(2, '0');
const mmss = (seconds) => `${pad(Math.floor(seconds / 60))}:${pad(Math.floor(seconds % 60))}`;

/** Where a period starts on the match clock and how long it is, in minutes. */
export function periodSpan(period, halfMinutes, extraHalfMinutes) {
  const extra = extraHalfMinutes ?? 0;
  switch (period) {
    case 'first_half': return { base: 0, length: halfMinutes };
    case 'second_half': return { base: halfMinutes, length: halfMinutes };
    case 'extra_first': return { base: 2 * halfMinutes, length: extra };
    case 'extra_second': return { base: 2 * halfMinutes + extra, length: extra };
    default: return null;
  }
}

/** The minute an event at these seconds stands for: 1' from kick-off; 45+1' from 45:00 (as the database counts). */
export function minuteAt(period, halfMinutes, extraHalfMinutes, elapsed) {
  const span = periodSpan(period, halfMinutes, extraHalfMinutes);
  if (!span) return null;
  const whole = Math.floor(Math.max(0, elapsed) / 60);
  return whole < span.length ? { minute: span.base + whole + 1, added: null }
    : { minute: span.base + span.length, added: Math.min(whole - span.length + 1, 30) };
}

/**
 * The clock of a match at a server time: the period, whether it runs, the seconds played in the period, and what to
 * show: "67:12" on the match clock, or "45+02:13" in injury time. A break, full time and penalties show no time.
 */
export function clockAt(row, now = serverNow()) {
  const c = clockFields(row);
  const expired = row?.status === 'awaiting_result' || (c.deadline !== null && now >= c.deadline && row?.status !== 'completed');
  const counts = c.startedAt !== null && PLAY_PERIODS.includes(c.period);
  const running = counts && !expired;
  const elapsed = Math.max(0, c.elapsed + (counts ? (Math.min(now, c.deadline ?? now) - c.startedAt) / 1000 : 0));
  const span = periodSpan(c.period, c.halfMinutes, c.extraHalfMinutes);
  let display = '';
  let injury = false;
  if (span) {
    const lengthSeconds = span.length * 60;
    injury = elapsed >= lengthSeconds;
    display = injury ? `${span.base + span.length}+${mmss(elapsed - lengthSeconds)}` : mmss(span.base * 60 + elapsed);
  }
  const at = minuteAt(c.period, c.halfMinutes, c.extraHalfMinutes, elapsed);
  return {
    ...c,
    running,
    playing: PLAY_PERIODS.includes(c.period),
    elapsed,
    display,
    injury,
    expired,
    minute: at?.minute ?? null,
    added: at?.added ?? null,
    label: PERIOD_LABELS[c.period] ?? '',
    short: PERIOD_SHORT[c.period] ?? '',
  };
}

/** Milliseconds until the shown second changes, so a ticking display updates on the second, not up to a second late. */
export function untilNextSecond(row, now = serverNow()) {
  const c = row && 'startedAt' in row ? row : clockFields(row);
  if (c.startedAt === null) return null;
  const ms = (c.elapsed * 1000 + (now - c.startedAt)) % 1000;
  return 1000 - (ms < 0 ? ms + 1000 : ms);
}

const CLOCK_KEYS = ['period', 'half_minutes', 'extra_half_minutes', 'added_minutes', 'period_started_at', 'period_elapsed_seconds', 'live_deadline_at'];
/** The clock fields of an API row, kept as they came, for a mapped match (`clock`); null when the row has none. */
export const pickClock = (row) => (row && row.period ? Object.fromEntries(CLOCK_KEYS.map((k) => [k, row[k] ?? null])) : null);

/**
 * A clock step applied on the phone while it waits to be sent: the same rules as public.match_clock, so the scorer
 * sees the period move at once. Returns the match's new clock fields (snake_case, as the API answers) and, at the end
 * of the first half, the half time event's minute; null when the step does not fit (the server will refuse it too).
 */
export function applyClockStep(match, step, args = {}, atIso = null, level = true) {
  const c = clockFields(match);
  if (clockAt(match).expired) return null;
  const at = Math.min(atIso ? Date.parse(atIso) : serverNow(), serverNow());
  const elapsed = Math.round(clockAt(match, Math.max(at, c.startedAt ?? at)).elapsed * 1000) / 1000;
  const playing = PLAY_PERIODS.includes(c.period);
  const iso = new Date(at).toISOString();
  const out = {};
  switch (step) {
    case 'start':
      if (c.period === 'not_started') Object.assign(out, { period: 'first_half', half_minutes: Number(args.half_minutes ?? c.halfMinutes) });
      else if (c.period === 'half_time') out.period = 'second_half';
      else if (c.period === 'extra_break') out.period = 'extra_second';
      else return null;
      return { fields: { ...out, period_started_at: iso, period_elapsed_seconds: 0, added_minutes: null, status: 'live' } };
    case 'pause':
      if (!playing || c.startedAt === null) return null;
      return { fields: { period_started_at: null, period_elapsed_seconds: elapsed } };
    case 'resume':
      if (!playing || c.startedAt !== null) return null;
      return { fields: { period_started_at: iso, status: 'live' } };
    case 'set_clock':
      if (!playing) return null;
      return { fields: { period_elapsed_seconds: Number(args.seconds), period_started_at: c.startedAt === null ? null : iso } };
    case 'end': {
      if (!playing) return null;
      const next = { first_half: 'half_time', second_half: 'full_time_pending', extra_first: 'extra_break',
        extra_second: level && match.after_level === 'extra_time_then_penalties' ? 'penalties' : 'full_time_pending' }[c.period];
      const halfTime = c.period === 'first_half' ? minuteAt(c.period, c.halfMinutes, c.extraHalfMinutes, elapsed) : null;
      return { fields: { period: next, period_started_at: null, period_elapsed_seconds: elapsed, added_minutes: null }, halfTime };
    }
    case 'choose':
      if (c.period !== 'full_time_pending' || !level) return null;
      if (args.choice === 'penalties') return { fields: { period: 'penalties', after_level: match.after_level ?? 'penalties', period_started_at: null } };
      if (match.after_level === 'extra_time' || match.after_level === 'extra_time_then_penalties') return null;
      return { fields: { period: 'extra_first', extra_half_minutes: Number(args.extra_half_minutes ?? c.extraHalfMinutes ?? 15),
        after_level: args.choice, period_started_at: null, period_elapsed_seconds: 0, added_minutes: null } };
    case 'added':
      return playing ? { fields: { added_minutes: args.minutes ?? null } } : null;
    case 'half_minutes':
      return { fields: { half_minutes: Number(args.minutes) } };
    default:
      return null;
  }
}

/** A clock request for the live route, stamped with the server's time now (so a queued one lands at this second). */
export const clockRequest = (step, args) => ({ action: 'clock', step, ...(args ? { args } : {}), at: new Date(serverNow()).toISOString() });
