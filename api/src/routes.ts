// The API surface the Worker serves: every route the frontend still calls, mapped to its runtime-neutral handler
// module in api/src/handlers. Modules are imported lazily, so a route's code (and any configuration it reads) loads
// only when that route is called.
//
// The finished World Cup's test, matches, champion-predictors, sync/*
// and grade/* routes were removed (no caller, no schedule).

// Handlers declare their own param shapes ({ team_id }, { path: string[] }); the router supplies them by name.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handler = (request: Request, context: { params: Promise<any> }) => Response | Promise<Response>;
export type RouteModule = Partial<Record<'GET' | 'HEAD' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'OPTIONS', Handler>>;
type Loader = () => Promise<RouteModule>;

// Test routes apply their own environment gate before any global config or session checks.
const loadDevSession = () => import('./handlers/dev-session').then(({ devSession }) => devSession);
export const devRoutes = [
  ['/dev/personas', loadDevSession],
  ['/dev/session', loadDevSession],
] as const;

// Order matters: static paths come before parameterised siblings (predictions/leaderboard before predictions/:match_id).
export const routes: [path: string, load: Loader][] = [
  // Public division data
  ['/home/dashboard', () => import('./handlers/home-dashboard')],
  ['/home/settings', () => import('./handlers/home-settings')],
  ['/schedule', () => import('./handlers/schedule')],
  ['/standings', () => import('./handlers/standings')],
  ['/teams', () => import('./handlers/teams')],
  ['/teams/:team_id/matches', () => import('./handlers/teams-matches')],
  ['/players', () => import('./handlers/players')],
  ['/players/:player_id', () => import('./handlers/players-by-id')],
  ['/news', () => import('./handlers/news')],
  ['/leaderboard', () => import('./handlers/leaderboard')],
  ['/rules', () => import('./seasonRules').then((module) => module.rulesPublic)],
  ['/registration', () => import('./registrationConfig').then((module) => module.registrationPublic)],
  ['/registration/me', () => import('./registrationApplications').then((module) => module.registrationMine)],
  ['/me/details', () => import('./registrationApplications').then((module) => module.accountDetails)],
  ['/me/registrations', () => import('./registrationApplications').then((module) => module.myRegistrationsRoute)],
  ['/registration/players', () => import('./registrationApplications').then((module) => module.registrationPlayers)],
  ['/registration/draft', () => import('./registrationApplications').then((module) => module.registrationDraft)],
  ['/registration/submit', () => import('./registrationApplications').then((module) => module.registrationSubmit)],
  ['/registration/identity-change', () => import('./registrationApplications').then((module) => module.registrationIdentityChange)],
  // Division fantasy
  ['/predictions/leaderboard', () => import('./handlers/predictions-leaderboard')],
  ['/predictions/history', () => import('./handlers/predictions-history')],
  ['/predictions/:match_id', () => import('./handlers/predictions-by-match')],
  // Management (role checks are inside each handler and in the database)
  ['/admin/divisions', () => import('./divisionLifecycle').then((module) => module.divisionCreate)],
  ['/admin/divisions/order', () => import('./divisionLifecycle').then((module) => module.divisionOrder)],
  ['/admin/seasons', () => import('./divisionLifecycle').then((module) => module.seasonCreate)],
  ['/admin/seasons/order', () => import('./divisionLifecycle').then((module) => module.seasonOrder)],
  ['/admin/divisions/:id/logo', () => import('./handlers/admin-division-logo')],
  ['/admin/divisions/:id', () => import('./divisionLifecycle').then((module) => module.divisionDetail)],
  ['/admin/seasons/:id', () => import('./divisionLifecycle').then((module) => module.seasonDetail)],
  ['/admin/seasons/:id/current', () => import('./divisionLifecycle').then((module) => module.seasonCurrent)],
  ['/admin/seasons/:id/sections', () => import('./divisionLifecycle').then((module) => module.seasonSections)],
  ['/admin/seasons/:id/rules', () => import('./seasonRules').then((module) => module.rulesWorkspace)],
  ['/admin/seasons/:id/rules/draft', () => import('./seasonRules').then((module) => module.rulesDraft)],
  ['/admin/seasons/:id/rules/publish', () => import('./seasonRules').then((module) => module.rulesPublish)],
  ['/admin/seasons/:id/rules/versions/:version', () => import('./seasonRules').then((module) => module.rulesVersion)],
  ['/admin/seasons/:id/registration', () => import('./registrationConfig').then((module) => module.registrationWorkspace)],
  ['/admin/seasons/:id/registration/settings', () => import('./registrationConfig').then((module) => module.registrationSettings)],
  ['/admin/seasons/:id/registration/form/draft', () => import('./registrationConfig').then((module) => module.registrationFormDraft)],
  ['/admin/seasons/:id/registration/form/publish', () => import('./registrationConfig').then((module) => module.registrationFormPublish)],
  ['/admin/seasons/:id/registration/form/copy', () => import('./registrationConfig').then((module) => module.registrationFormCopy)],
  ['/admin/seasons/:id/registration/applications', () => import('./registrationApplications').then((module) => module.registrationApplications)],
  ['/admin/seasons/:id/registration/funnel', () => import('./registrationApplications').then((module) => module.registrationFunnel)],
  ['/admin/registration/identity-requests/:id', () => import('./registrationApplications').then((module) => module.registrationResolve)],
  ['/admin/registration/players', () => import('./registrationApplications').then((module) => module.registrationLinkSearch)],
  ['/admin/divisions/:id/hostels', () => import('./registrationConfig').then((module) => module.registrationHostels)],
  ['/admin/home', () => import('./handlers/admin-home')],
  ['/admin/matches', () => import('./handlers/admin-matches')],
  ['/admin/matches/live', () => import('./handlers/admin-matches-live')],
  ['/admin/newsletter', () => import('./handlers/admin-newsletter')],
  ['/admin/newsletter/image', () => import('./handlers/admin-newsletter-image')],
  ['/admin/predictions/grade', () => import('./handlers/admin-predictions-grade')],
  ['/admin/predictions/regrade-all', () => import('./handlers/admin-predictions-regrade-all')],
  ['/admin/player-image', () => import('./handlers/admin-player-image')],
  ['/scorer/matches', () => import('./handlers/scorer-matches')],
  ['/scorer/matches/:match_id', () => import('./handlers/scorer-match')],
  ['/captain/team-branding',() => import('./handlers/captain-team-branding')],
  ['/profile/player-portrait', () => import('./handlers/profile-player-portrait')],
  // Media (home video HLS proxy); the remaining path is passed as segments, like the [...path] folder name
  ['/media/*', () => import('./handlers/media')],
  // World Cup: a finished, read-only archive. Submissions stay locked.
  ['/wc/flair', () => import('./handlers/wc-flair')],
  ['/wc/teams', () => import('./handlers/wc-teams')],
  ['/wc/players', () => import('./handlers/wc-players')],
  ['/wc/leaderboard', () => import('./handlers/wc-leaderboard')],
  ['/wc/predictions/groups', () => import('./handlers/wc-predictions-groups')],
  ['/wc/predictions/awards', () => import('./handlers/wc-predictions-awards')],
  ['/wc/predictions/knockouts', () => import('./handlers/wc-predictions-knockouts')],
  ['/wc/predictions/knockouts/generate', () => import('./handlers/wc-predictions-knockouts-generate')],
  ['/wc/predictions/knockouts/submit', () => import('./handlers/wc-predictions-knockouts-submit')],
];
