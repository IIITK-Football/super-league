// Static on purpose: nothing pulses. Grey when the live data is stale.
/* eslint-disable react/prop-types -- this codebase does not use prop-types */
export function LiveDot({ stale = false }) {
  return <span aria-hidden="true" data-testid="live-dot" className={`inline-block size-2 shrink-0 rounded-full ${stale ? 'bg-fg-secondary' : 'bg-live'}`} />;
}
