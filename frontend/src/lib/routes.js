// The one place that builds the addresses of a division's season. Every address names both: /<division>/<season>
// for the home page and /<division>/<season>/<page> for a section. Nothing else in the app writes these by hand, and
// no link carries a ?division= or ?season= query (see routes.test.js).

// What each season section is called in an address. The keys are the season's configured sections.
export const SECTION_PAGES = {
  fixtures: 'fixtures',
  standings: 'standings',
  bracket: 'bracket',
  teams: 'teams',
  stats: 'stats',
  fantasy: 'fantasy',
  news: 'news',
  rules: 'rules',
  registration: 'registration',
};

export const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

// /<division>/<season>
export const seasonPath = (division, season) => `/${division}/${season}`;

// /<division>/<season>/<page>, or the season's home for a section without a page. `more` adds path segments
// (a club, then a player in its squad), each encoded.
export function sectionPath(division, season, section, ...more) {
  const base = seasonPath(division, season);
  const page = SECTION_PAGES[section];
  if (!page) return base;
  return [base, page, ...more.filter((part) => part !== undefined && part !== null && part !== '').map((part) => encodeURIComponent(part))].join('/');
}

// A club of the season, and a player in its squad.
export const clubPath = (division, season, team, player) => sectionPath(division, season, 'teams', team, ...(player ? [player] : []));

// A player, in the season of the mention: their club's squad with their card open. Null without every part, so a
// link is never invented.
export const playerPath = (division, season, team, player) => (division && season && team && player ? clubPath(division, season, team, player) : null);

// A club of the season, or null without every part.
export const teamPath = (division, season, team) => (division && season && team ? clubPath(division, season, team) : null);

// A match page.
export const matchPath = (match) => (match ? `/matches/${encodeURIComponent(match)}` : null);

// The same page in another season. A club or player belongs to one season, so only the page is kept.
export function inSeason(pathname, division, season) {
  const [, first, , page] = pathname.split('/');
  if (first !== division) return seasonPath(division, season);
  const section = Object.keys(SECTION_PAGES).find((key) => SECTION_PAGES[key] === page);
  return section ? sectionPath(division, season, section) : seasonPath(division, season);
}

// The section a pathname shows ('fixtures' in /league/2026/fixtures), if it is one.
export function sectionOf(pathname) {
  const [, , , page] = pathname.split('/');
  return Object.keys(SECTION_PAGES).find((key) => SECTION_PAGES[key] === page) ?? null;
}

// The addresses used before the division and season were part of the path. Each leads to its section now.
export const OLD_PAGES = {
  '/matches': 'fixtures',
  '/standings': 'standings',
  '/teams': 'teams',
  '/leaderboard': 'stats',
  '/vault': 'news',
  '/rules': 'rules',
  '/fantasy': 'fantasy',
};
