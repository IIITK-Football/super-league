// Group: frontend-components. Formations lay out as pitch rows with the goalkeeper first, and the window follows the
// server's clock.
import { describe, expect, it } from 'vitest';
import { pitchRows, slotName, windowState } from '../formation';

describe('pitchRows', () => {
  it.each([
    [{ lines: [2, 2], size: 5 }, [[4, 5], [2, 3], [1]]],
    [{ lines: [3, 3, 2], size: 9 }, [[8, 9], [5, 6, 7], [2, 3, 4], [1]]],
    [{ lines: [4, 3, 3], size: 11 }, [[9, 10, 11], [6, 7, 8], [2, 3, 4, 5], [1]]],
  ])('counts the goalkeeper first and puts attack on top (%j)', (formation, expected) => {
    expect(pitchRows(formation).map((row) => row.slots)).toEqual(expected);
    expect(pitchRows(formation).flatMap((row) => row.slots).sort((a, b) => a - b)).toEqual(Array.from({ length: formation.size }, (_, i) => i + 1));
  });

  it('names a position', () => {
    expect(slotName({ lines: [2, 2], size: 5 }, 1)).toBe('Goalkeeper');
    expect(slotName({ lines: [2, 2], size: 5 }, 5)).toBe('Attack 2');
  });
});

describe('windowState', () => {
  const at = (now, kickoff, status = 'scheduled') => ({
    server_now: new Date(now).toISOString(), kickoff: kickoff && new Date(kickoff).toISOString(),
    opens_at: kickoff && new Date(kickoff - 30 * 60_000).toISOString(), status,
  });
  const t = Date.parse('2026-12-20T10:00:00Z');
  it('is a draft before the window, open inside it and locked from kickoff', () => {
    expect(windowState(at(t, t + 31 * 60_000)).key).toBe('before');
    expect(windowState(at(t, t + 30 * 60_000)).key).toBe('open'); // exactly 30 minutes before
    expect(windowState(at(t, t + 29 * 60_000)).canSubmit).toBe(true);
    expect(windowState(at(t, t)).key).toBe('locked'); // at kickoff
    expect(windowState(at(t, t - 60_000)).canSubmit).toBe(false);
  });
  it('locks a match that is not scheduled, drafts only without a kickoff, and lets a dictator override', () => {
    expect(windowState(at(t, t + 60_000, 'live')).key).toBe('locked');
    expect(windowState(at(t, null)).canSubmit).toBe(false);
    expect(windowState(at(t, t - 60_000), { override: true }).canSubmit).toBe(true);
  });
});
