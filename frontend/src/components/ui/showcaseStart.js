// One stitched video holds several showcases. Each visit opens at the next of the configured start times, in turn
// (1, 2, 3, 1...), plays to the end and loops from the beginning. Reading the turn and recording it are separate, so
// that a component rendered twice (as React does in development) still uses one turn per visit.
const KEY = 'sl-showcase-start';

export function visitStart(timestamps, storage) {
  const starts = (timestamps ?? []).filter((t) => Number.isFinite(t) && t >= 0);
  if (!starts.length) return { start: 0, next: null };
  let turn = 0;
  try {
    turn = Number((storage ?? window.localStorage).getItem(KEY)) || 0;
  } catch {
    // Storage can be unavailable in private browsing; the first start is used.
  }
  return { start: starts[turn % starts.length], next: turn + 1 };
}

export function rememberVisit(next, storage) {
  if (next === null) return;
  try {
    (storage ?? window.localStorage).setItem(KEY, String(next));
  } catch {
    // Nothing to remember without storage.
  }
}
