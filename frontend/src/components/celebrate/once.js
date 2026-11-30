// A celebration belongs to its event and plays once for a viewer: the key is remembered in this browser.
const STORE = 'sl:celebrated';
const read = () => {
  try { return JSON.parse(window.localStorage.getItem(STORE)) || []; } catch { return []; }
};
export const hasCelebrated = (key) => read().includes(key);
export function markCelebrated(key) {
  try { window.localStorage.setItem(STORE, JSON.stringify([...read().filter((k) => k !== key), key].slice(-200))); } catch { /* private window: it may play again */ }
}
