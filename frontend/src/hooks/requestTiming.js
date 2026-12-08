const SHOWN_AFTER_MS = 300;
const SHOWN_FOR_MS = 400;

// An answer is held only if its skeleton had time to appear.
export const holdFor = (elapsed) => (elapsed > SHOWN_AFTER_MS && elapsed < SHOWN_AFTER_MS + SHOWN_FOR_MS ? SHOWN_AFTER_MS + SHOWN_FOR_MS - elapsed : 0);

export function holdInitial(started) {
  const duration = holdFor(performance.now() - started);
  return duration > 0 ? new Promise((resolve) => { setTimeout(resolve, duration); }) : null;
}
