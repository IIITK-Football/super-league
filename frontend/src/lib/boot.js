// The loading screen drawn by index.html (#boot) before the app's code has run: the division's logo (the one this
// address opened with last time, remembered here) and an empty loading line on black, shown only from 300 ms into the
// visit. The app takes it from there:
// - the home opening holds it while it learns which video opens, then claims it and draws the same picture in its
//   place (LoadingCrest), whose line fills as the video arrives;
// - every other page lets it go after the first render, and that page's own skeletons take over.
// Once shown it stays at least 400 ms, so it never blinks (DESIGN.md, loading).

export const SHOW_AFTER = 300;
export const SHOW_AT_LEAST = 400;
const LEAVE = 170; // --duration-close
const GIVE_UP = 20000; // a hold nobody ends (a page that failed) lets the screen go

let held = false;
let timer = 0;

const layer = () => document.getElementById('boot');
const lessMotion = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

// How long something shown since `since` (ms into the visit) must still stay before it may leave.
export function stayFor(since, now = performance.now()) {
  return now < since ? 0 : Math.max(0, since + SHOW_AT_LEAST - now);
}

// The boot screen is on screen (it exists and its 300 ms have passed).
export const bootShowing = () => Boolean(layer()) && performance.now() >= SHOW_AFTER;

// A page that will draw the opening keeps the screen until it can take over.
export function holdBoot() {
  if (!layer()) return;
  held = true;
  clearTimeout(timer);
  timer = setTimeout(releaseBoot, GIVE_UP);
}

// What the boot screen is showing, for the opening to continue from: whether it is on screen, how far its line has
// filled and the logo it shows (null: none yet).
export function peekBoot() {
  const el = layer();
  const img = el?.querySelector('img');
  return {
    showing: bootShowing(),
    progress: Number(el?.querySelector('[data-boot-fill]')?.dataset.value || 0),
    logo: img && !img.hidden && img.complete ? img.getAttribute('src') : null,
  };
}

// The opening draws the same picture in the same place, so the boot screen goes at once, without a fade.
export function claimBoot() {
  held = false;
  clearTimeout(timer);
  layer()?.remove();
}

// Let the boot screen go: it fades out, after its 400 ms if it was shown.
export function releaseBoot() {
  held = false;
  clearTimeout(timer);
  const el = layer();
  if (!el || el.dataset.leaving) return;
  const go = () => {
    el.dataset.leaving = 'true';
    if (lessMotion() || performance.now() < SHOW_AFTER) el.remove();
    else setTimeout(() => el.remove(), LEAVE);
  };
  const wait = stayFor(SHOW_AFTER);
  if (wait) setTimeout(go, wait); else go();
}

// After the app's first render: let it go unless a page is holding it for the opening.
export function settleBoot() {
  if (!held) releaseBoot();
}

// The loading line of the boot screen, before the opening takes over (0 to 1, never back).
export function bootProgress(value) {
  const fill = layer()?.querySelector('[data-boot-fill]');
  if (!fill) return;
  const was = Number(fill.dataset.value || 0);
  if (value <= was) return;
  fill.dataset.value = String(value);
  fill.style.transform = `scaleX(${value})`;
}

// The logo an address opened with, for the boot screen of the next visit there. index.html reads the same key.
const LOGOS = 'sl.loading-logo';
const KEEP = 12;
export const addressKey = (pathname) => pathname.replace(/\/+$/, '') || '/';
export function rememberLoadingLogo(pathname, url) {
  try {
    const all = JSON.parse(window.localStorage.getItem(LOGOS) || '{}');
    const key = addressKey(pathname);
    if (all[key] === (url || undefined)) return;
    delete all[key];
    if (url) all[key] = url;
    const kept = Object.entries(all).slice(-KEEP);
    window.localStorage.setItem(LOGOS, JSON.stringify(Object.fromEntries(kept)));
  } catch {
    // no storage: the next visit shows the line alone
  }
}
