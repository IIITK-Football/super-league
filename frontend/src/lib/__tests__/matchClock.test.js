// Group: match-operations. The match clock (SL-122): the time a match shows from its period fields and the server's
// time, injury time and extra time, the minute an event takes (the database's rule), the NTP-style offset taken from
// the fastest round trip, the tick landing on the second, and the steps mirrored on the phone while offline.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyClockStep, bestSample, clockAt, minuteAt, pickClock, sampleOffset, serverNow, syncServerTime, untilNextSecond } from '../matchClock';

const T = Date.parse('2026-12-12T15:00:00Z');
const at = (seconds) => new Date(T - seconds * 1000).toISOString();
const match = (fields) => ({ period: 'first_half', half_minutes: 45, extra_half_minutes: null, added_minutes: null, period_started_at: null, period_elapsed_seconds: 0, ...fields });

describe('the time a match shows', () => {
  it('counts the first half in minutes and seconds from the instant it started', () => {
    const c = clockAt(match({ period_started_at: at(23 * 60 + 7) }), T);
    expect(c).toMatchObject({ display: '23:07', running: true, minute: 24, added: null, label: '1st half', short: '1H' });
  });

  it('runs on into injury time past the half length, with no input', () => {
    const c = clockAt(match({ period_started_at: at(45 * 60 + 133) }), T);
    expect(c).toMatchObject({ display: '45+02:13', injury: true, minute: 45, added: 3 });
  });

  it('counts the second half on from the half length, and keeps the seconds played before a pause', () => {
    expect(clockAt(match({ period: 'second_half', period_started_at: at(60), period_elapsed_seconds: 1272.5 }), T).display).toBe('67:12');
    expect(clockAt(match({ period: 'second_half', period_elapsed_seconds: 1272.5 }), T)).toMatchObject({ display: '66:12', running: false });
  });

  it('a 20-minute half and extra time of 10-minute halves', () => {
    expect(clockAt(match({ half_minutes: 20, period: 'second_half', period_started_at: at(30) }), T).display).toBe('20:30');
    expect(clockAt(match({ half_minutes: 20, extra_half_minutes: 10, period: 'extra_second', period_started_at: at(5 * 60) }), T))
      .toMatchObject({ display: '55:00', minute: 56, label: 'Extra time 2nd half' });
    expect(clockAt(match({ half_minutes: 20, extra_half_minutes: 10, period: 'extra_second', period_elapsed_seconds: 615 }), T).display).toBe('60+00:15');
  });

  it('a break, full time and penalties show their name and no time', () => {
    for (const [period, short] of [['half_time', 'HT'], ['full_time_pending', 'FT'], ['penalties', 'Pens'], ['finished', 'FT'], ['extra_break', 'ET HT']]) {
      expect(clockAt(match({ period, period_elapsed_seconds: 2800 }), T)).toMatchObject({ display: '', short, playing: false, running: false });
    }
  });

  it('never shows a negative time when the phone is ahead of the start', () => {
    expect(clockAt(match({ period_started_at: new Date(T + 5000).toISOString() }), T).display).toBe('00:00');
  });

  it('the minute an event takes is the database\'s: 1\' from kick-off, 45+1\' from 45:00', () => {
    expect(minuteAt('first_half', 45, null, 0)).toEqual({ minute: 1, added: null });
    expect(minuteAt('first_half', 45, null, 2699.9)).toEqual({ minute: 45, added: null });
    expect(minuteAt('first_half', 45, null, 2700)).toEqual({ minute: 45, added: 1 });
    expect(minuteAt('extra_first', 45, 15, 0)).toEqual({ minute: 91, added: null });
    expect(minuteAt('first_half', 45, null, 99999)).toEqual({ minute: 45, added: 30 });
    expect(minuteAt('half_time', 45, null, 10)).toBeNull();
  });

  it('the next tick lands on the second boundary', () => {
    expect(untilNextSecond(match({ period_started_at: new Date(T - 2250).toISOString() }), T)).toBe(750);
    expect(untilNextSecond(match({ period_elapsed_seconds: 10 }), T)).toBeNull();
  });

  it('keeps the clock fields of an API row for a feed card', () => {
    expect(pickClock({ id: 'm', period: 'second_half', half_minutes: 45, period_started_at: 'x' })).toMatchObject({ period: 'second_half', period_started_at: 'x', added_minutes: null });
    expect(pickClock({ id: 'm' })).toBeNull();
  });
});

describe('the server\'s time', () => {
  afterEach(() => vi.restoreAllMocks());

  it('a sample takes the server\'s answer as the midpoint of the round trip', () => {
    expect(sampleOffset(1000, 5100, 1200)).toEqual({ offset: 4000, rtt: 200 });
  });

  it('keeps the fastest round trip, as NTP does', () => {
    expect(bestSample([{ offset: 10, rtt: 300 }, { offset: 4, rtt: 40 }, null, { offset: 7, rtt: 90 }])).toEqual({ offset: 4, rtt: 40 });
    expect(bestSample([])).toBeNull();
  });

  it('measures the offset from /api/time and serves the corrected time', async () => {
    const skew = 90_000; // the phone is a minute and a half behind
    const fetchImpl = vi.fn(async () => ({ ok: true, json: async () => ({ now: Date.now() + skew }) }));
    const { offset } = await syncServerTime({ count: 3, fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(fetchImpl.mock.calls[0][0]).toMatch(/\/time$/);
    expect(Math.abs(offset - skew)).toBeLessThan(200);
    expect(Math.abs(serverNow() - (Date.now() + skew))).toBeLessThan(200);
  });

  it('offline, it keeps the estimate it had', async () => {
    const before = serverNow() - Date.now();
    await syncServerTime({ count: 2, fetchImpl: async () => { throw new Error('offline'); } });
    expect(Math.abs((serverNow() - Date.now()) - before)).toBeLessThan(200);
  });
});

describe('a clock step on the phone', () => {
  it('kicks off with the half length, at the time pressed', () => {
    const r = applyClockStep(match({ period: 'not_started' }), 'start', { half_minutes: 20 }, new Date(serverNow() - 5000).toISOString());
    expect(r.fields).toMatchObject({ period: 'first_half', half_minutes: 20, period_elapsed_seconds: 0, status: 'live' });
  });

  it('half time stops the clock and names the half time event\'s minute', () => {
    const started = new Date(serverNow() - (45 * 60 + 70) * 1000).toISOString();
    const r = applyClockStep(match({ period_started_at: started }), 'end');
    expect(r.fields).toMatchObject({ period: 'half_time', period_started_at: null });
    expect(r.halfTime).toEqual({ minute: 45, added: 2 });
  });

  it('a level end of extra time goes to the penalties chosen; a step that does not fit is null', () => {
    const et = match({ period: 'extra_second', extra_half_minutes: 15, after_level: 'extra_time_then_penalties', period_started_at: new Date(serverNow() - 1000).toISOString() });
    expect(applyClockStep(et, 'end', {}, null, true).fields.period).toBe('penalties');
    expect(applyClockStep(et, 'end', {}, null, false).fields.period).toBe('full_time_pending');
    expect(applyClockStep(match({ period: 'penalties' }), 'end')).toBeNull();
    expect(applyClockStep(match({ period: 'full_time_pending', after_level: 'extra_time' }), 'choose', { choice: 'extra_time' })).toBeNull();
    expect(applyClockStep(match({ period: 'full_time_pending' }), 'choose', { choice: 'extra_time' }, null, false)).toBeNull();
  });
});

it('freezes at the 150-minute deadline, even in a half that is still running', () => {
  const row = match({ status: 'live', live_deadline_at: new Date(T).toISOString(),
    period: 'second_half', period_started_at: new Date(T - 2700000).toISOString() });
  expect(clockAt(row, T - 1000)).toMatchObject({ running: true, expired: false, elapsed: 2699 });
  expect(clockAt(row, T)).toMatchObject({ running: false, expired: true, elapsed: 2700 });
  expect(clockAt(row, T + 10000000).elapsed).toBe(2700);
  expect(clockAt({ ...row, period: 'half_time', period_started_at: null }, T).expired).toBe(true);
});
