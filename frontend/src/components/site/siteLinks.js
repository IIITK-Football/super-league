// Where the header's division tabs lead: the same section of the chosen division, or the home page showing it.
const SECTIONS = ['/matches', '/teams', '/leaderboard', '/vault', '/rules', '/fantasy'];

export function divisionTarget(pathname, slug) {
  if (pathname.startsWith('/standings/')) return `/standings/${slug}`;
  return SECTIONS.includes(pathname) ? `${pathname}?division=${slug}` : `/?division=${slug}`;
}

// The workspaces a signed-in account's grants open. The server and the database check the same grants.
export const workspaceLinks = (roles) => [
  [['dictator'], '/dictator', 'Dictator dashboard'],
  [['scorer'], '/dictator', 'Scorer workspace'],
  [['captain', 'dictator'], '/team-builder', 'Team builder'],
  [['editor', 'dictator'], '/editor', 'Newsroom'],
].filter(([grants, href], at, all) => grants.some((g) => roles?.includes(g))
  && all.findIndex(([g, h]) => h === href && g.some((r) => roles.includes(r))) === at)
  .map(([, href, label]) => ({ href, label }));
