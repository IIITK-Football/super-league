// Where each season section lives in the app. Labels, order and visibility come from the season's configuration.
const PATHS = {
  fixtures: () => '/matches',
  standings: (division) => `/standings/${division}`,
  teams: () => '/teams',
  stats: () => '/leaderboard',
  fantasy: () => '/fantasy',
  news: () => '/vault',
  rules: () => '/rules',
};

export function sectionLinks(sections, { division, season }) {
  const query = new URLSearchParams({ division, ...(season ? { season } : {}) });
  return [...(sections ?? [])]
    .filter((s) => s.enabled && s.navVisible !== false && PATHS[s.key])
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map((s) => ({ key: s.key, label: s.label, href: `${PATHS[s.key](division)}?${query}` }));
}

// A name of several words as two lines of similar length, for a narrow header ("Super" over "League").
export function twoLines(name) {
  const words = String(name ?? '').trim().split(/\s+/);
  if (words.length < 2) return words;
  const splits = words.slice(1).map((_, i) => [words.slice(0, i + 1).join(' '), words.slice(i + 1).join(' ')]);
  return splits.reduce((best, next) => (Math.max(...next.map((l) => l.length)) < Math.max(...best.map((l) => l.length)) ? next : best));
}

// Configured order, with the division marked current always last.
export const orderDivisions = (divisions) => [...divisions].sort((a, b) =>
  Number(Boolean(a.is_current)) - Number(Boolean(b.is_current)) || (a.sort_order ?? 0) - (b.sort_order ?? 0));
