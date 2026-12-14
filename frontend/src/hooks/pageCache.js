// The last answer of each public page read, kept in memory so going back to a page shows it at once; the page then
// reads it again and updates. Only public lists are kept (nothing a form is filled from), for a minute at most, and
// any write or change of account empties it.
const KEPT = /^\/(standings|teams|players|leaderboard|home\/dashboard|predictions\/leaderboard|news|schedule)(\?|$)/;
const KEPT_MS = 60_000;
const answers = new Map();

export const recall = (url) => {
  const kept = url ? answers.get(url) : null;
  return kept && Date.now() - kept.at < KEPT_MS ? kept.data : null;
};
export const keep = (url, data) => { if (KEPT.test(url)) answers.set(url, { data, at: Date.now() }); };
export const forgetPages = () => answers.clear();
