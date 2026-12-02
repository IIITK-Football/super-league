// Test helper: load a route handler by its route path (the folder it had before the handlers were flattened).
const FILES: Record<string, string> = {
  'admin/freshers/player-image': 'admin-player-image', 'admin/home': 'admin-home', 'admin/matches/live': 'admin-matches-live',
  'admin/matches': 'admin-matches', 'admin/newsletter/image': 'admin-newsletter-image', 'admin/newsletter': 'admin-newsletter',
  'admin/predictions/grade': 'admin-predictions-grade', 'admin/predictions/regrade-all': 'admin-predictions-regrade-all',
  'captain/team-branding': 'captain-team-branding', 'home/dashboard': 'home-dashboard', 'home/settings': 'home-settings',
  'leaderboard': 'leaderboard', 'media': 'media', 'news': 'news', 'players/[player_id]': 'players-by-id', 'players': 'players',
  'predictions/[match_id]': 'predictions-by-match', 'predictions/history': 'predictions-history',
  'predictions/leaderboard': 'predictions-leaderboard', 'profile/player-portrait': 'profile-player-portrait',
  'schedule': 'schedule', 'standings': 'standings', 'teams/[team_id]/matches': 'teams-matches', 'teams': 'teams',
  'wc/flair': 'wc-flair', 'wc/leaderboard': 'wc-leaderboard', 'wc/players': 'wc-players',
  'wc/predictions/awards': 'wc-predictions-awards', 'wc/predictions/groups': 'wc-predictions-groups',
  'wc/predictions/knockouts/generate': 'wc-predictions-knockouts-generate', 'wc/predictions/knockouts': 'wc-predictions-knockouts',
  'wc/predictions/knockouts/submit': 'wc-predictions-knockouts-submit', 'wc/teams': 'wc-teams',
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function handler(route: string): Promise<any> {
  const file = FILES[route];
  if (!file) throw new Error(`No handler for the route "${route}"`);
  return import(`../src/handlers/${file}.ts`);
}
