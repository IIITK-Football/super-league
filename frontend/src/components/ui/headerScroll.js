// When the pinned header gets out of the way: hidden while the reader scrolls down, back as soon as they scroll up.

const STEP = 8; // smaller movements (a resting finger) change nothing

// state: { hidden, at }. `past` is true once the band under the header has scrolled out of view; until then the
// header always shows.
export function nextHeader(state, { y, past }) {
  if (!past) return { hidden: false, at: y };
  if (Math.abs(y - state.at) < STEP) return state;
  return { hidden: y > state.at, at: y };
}
