import { sectionOf, sectionPath, seasonPath } from '../../lib/routes';

// Where the header's division tabs lead: the same section of the chosen division's season (its current one), or that
// season's home page. A division without a public season leads to its short address, which says so.
export function divisionTarget(pathname, division) {
  const { slug, landing_season: season } = division;
  if (!season) return `/${slug}`;
  const section = sectionOf(pathname);
  return section ? sectionPath(slug, season, section) : seasonPath(slug, season);
}

// The workspaces a signed-in account's grants open. The server and the database check the same grants.
export const workspaceLinks = (roles) => [
  [['dictator'], '/dictator', 'Dictator dashboard'],
  [['scorer'], '/workspaces/scorer/live', 'Scorer workspace'],
  [['referee'], '/workspaces/referee', 'Referee'],
  [['captain', 'dictator'], '/captain', 'Your team'],
  [['editor', 'dictator'], '/editor', 'Newsroom'],
].filter(([grants]) => grants.some((g) => roles?.includes(g)))
  .map(([, href, label]) => ({ href, label }));
