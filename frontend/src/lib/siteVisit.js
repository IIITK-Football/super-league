// Whether this visit has already shown another page. The home page opens on its full-screen footage only for someone
// who arrives there first; coming from elsewhere in the site, the footage is already docked. A reload starts again.
let first = null;
let moved = false;

export function notePath(pathname) {
  if (first === null) first = pathname;
  else if (pathname !== first) moved = true;
}
export const cameFromAnotherPage = () => moved;
export function resetVisit() { first = null; moved = false; }
