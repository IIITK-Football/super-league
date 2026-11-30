// One stitched video holds several showcases. Each visit opens at the next of the configured start times, in turn,
// so the same opening is not shown again and again.
const KEY = 'sl-showcase-start';

export function nextStart(timestamps, storage = window.localStorage) {
  const starts = (timestamps ?? []).filter((t) => Number.isFinite(t) && t >= 0);
  if (!starts.length) return 0;
  let turn = 0;
  try {
    turn = Number(storage.getItem(KEY)) || 0;
    storage.setItem(KEY, String(turn + 1));
  } catch {
    // Storage can be unavailable in private browsing; the first start is used.
  }
  return starts[turn % starts.length];
}
