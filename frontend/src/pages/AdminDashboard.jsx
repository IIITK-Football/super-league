/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The dictator's dashboard. The division and season are chosen once, in the bar; every job is its own page with its own
// address (see components/admin/kit/scope.jsx), so nothing stacks under anything else and back and reload keep the
// place. Season work and club-wide work are the two groups of the menu.
import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { WorkspaceShell } from '../components/site/WorkspaceShell';
import MatchesPage from '../components/admin/matches/MatchesPage';
import ManageNews from '../components/admin/ManageNews';
import ManageScorers from '../components/admin/ManageScorers';
import ManageRoles from '../components/admin/ManageRoles';
import ManageDivisions from '../components/admin/ManageDivisions';
import TeamsWorkspace from '../components/admin/teams/TeamsWorkspace';
import PortraitReview from '../components/admin/teams/PortraitReview';
import { CaptainApplications } from '../components/admin/teams/CaptainApplications';
import { TeamingWorkspace } from '../components/admin/teams/TeamingWorkspace';
import ManageRules from '../components/admin/ManageRules';
import ShareWorkspace from '../components/admin/ShareWorkspace';
import FantasyWorkspace from '../components/admin/FantasyWorkspace';
import AuditHistory from '../components/admin/AuditHistory';
import SigninAccess from '../components/admin/SigninAccess';
import PartnerFeed from '../components/admin/PartnerFeed';
import MediaPort from '../components/admin/MediaPort';
import ManageHome from '../components/admin/ManageHome';
import SeasonOverview from '../components/admin/SeasonOverview';
import RegistrationWorkspace from '../components/admin/registration/RegistrationWorkspace';
import CompetitionWorkspace from '../components/admin/competition/CompetitionWorkspace';
import AccountMatches from '../components/admin/AccountMatches';
import ManualLink from '../components/admin/ManualLink';
import { JumpRail, RailSection } from '../components/ui/JumpRail';
import { ConfirmProvider, HeaderLead, PageHeader } from '../components/admin/kit';
import { DashboardScopeProvider, DivisionMenu, SeasonMenu, landingSeason, useDashboardScope } from '../components/admin/kit/scope';
import { EmptyState, ErrorState, PageSkeleton, Skeleton } from '../components/ui/states';
import { Button } from '../components/ui';
import { ToastProvider } from '../components/ui/Toast';

// The menu, by job. Each page holds everything that job needs, so nothing is asked twice and related work is not spread
// over several pages. Old addresses lead to the page that now holds their job.
const SEASON_PAGES = [
  { id: 'overview', label: 'Overview' },
  { id: 'registration', label: 'Registration' },
  { id: 'captains', label: 'Captains' },
  { id: 'teaming', label: 'Teaming' },
  { id: 'teams', label: 'Teams' },
  { id: 'matches', label: 'Matches' },
  { id: 'competition', label: 'Stages and brackets' },
  { id: 'rules', label: 'Rules' },
  { id: 'fantasy', label: 'Fantasy' },
  { id: 'share', label: 'Share' },
];
const CLUB_PAGES = [
  { id: 'divisions', label: 'Divisions' },
  { id: 'people', label: 'People' },
  { id: 'site', label: 'Site' },
  { id: 'signin', label: 'Sign-in access' },
  { id: 'media', label: 'Media' },
  { id: 'partner-feed', label: 'Partner feed' },
  { id: 'audit', label: 'Audit' },
];
export const MOVED = {
  fixtures: ['matches', 'fixtures'], live: ['matches', 'live'], grading: ['matches', 'grading'],
  access: ['people', 'roles'], scorers: ['people', 'scorers'], links: ['people', 'links'],
  home: ['site', 'home'], news: ['site', 'newsletter'],
};

// A page made of parts that still keep their own layouts, until each part is redesigned.
function PartsPage({ title, parts }) {
  return (
    <div className="grid grid-cols-1 gap-6">
      <PageHeader title={title} />
      <JumpRail sections={parts.map(({ id, label }) => ({ id, label }))}>
        {parts.map((part) => <RailSection key={part.id} id={part.id} label={part.label}>{part.body}</RailSection>)}
      </JumpRail>
    </div>
  );
}

// A page that still has its own layout inside the dashboard's frame, until it is redesigned.
function LegacyPage({ title, children }) {
  return <div className="grid grid-cols-1 gap-6"><PageHeader title={title} />{children}</div>;
}

function Dashboard({ homeLink }) {
  const { user, signOut } = useAuth();
  const scope = useDashboardScope();
  const { where, division, season, ready, failure } = scope;
  const page = where.page ?? 'overview';
  const nav = [
    ...SEASON_PAGES.map((p) => ({ id: p.id, label: p.label, group: 'This season', to: division && season ? scope.seasonPath(p.id) : undefined })),
    ...CLUB_PAGES.map((p) => ({ id: `club:${p.id}`, label: p.label, group: 'Club', to: scope.clubPath(p.id) })),
  ].filter((item) => item.to);
  const current = where.club ? `club:${page}` : page;

  let body;
  const moved = MOVED[page];
  if (failure && !ready) body = <ErrorState thing="the divisions" onRetry={scope.reload} />;
  else if (!ready) body = <Skeleton shape="table" label="Loading the dashboard" />;
  else if (moved) {
    const [to, part] = moved;
    const clubPage = CLUB_PAGES.some((p) => p.id === to);
    body = <Navigate to={clubPage ? `${scope.clubPath(to)}${part ? `#${part}` : ''}` : scope.seasonPath(to, to === 'matches' ? part : undefined)} replace />;
  } else if (where.club) {
    if (page === 'divisions') body = <LegacyPage title="Divisions"><ManageDivisions /></LegacyPage>;
    else if (page === 'people' && where.sub === 'portraits') body = <PortraitReview backHref={scope.clubPath('people')} />;
    else if (page === 'people') body = <PartsPage title="People" parts={[
      { id: 'roles', label: 'Roles', body: <ManageRoles currentUserId={user.id} /> },
      { id: 'scorers', label: 'Scorers', body: <ManageScorers /> },
      { id: 'referees', label: 'Referees', body: <ManageScorers kind="referee" /> },
      { id: 'links', label: 'Account links', body: <><AccountMatches /><ManualLink /></> },
      { id: 'portraits', label: 'Player portraits', body: <Button href={scope.clubPath('people', 'portraits')}>Review portraits without a team</Button> },
    ]} />;
    else if (page === 'site') body = <PartsPage title="Site" parts={[
      { id: 'home', label: 'Home page', body: <ManageHome /> },
      { id: 'newsletter', label: 'Newsletter', body: <ManageNews /> },
    ]} />;
    else if (page === 'signin') body = <SigninAccess />;
    else if (page === 'media') body = <MediaPort />;
    else if (page === 'partner-feed') body = <PartnerFeed />;
    else if (page === 'audit') body = <LegacyPage title="Audit"><AuditHistory /></LegacyPage>;
    else body = <Navigate to={scope.clubPath('divisions')} replace />;
  } else if (!division) {
    body = <EmptyState body="There are no divisions yet." action={<Button variant="primary" href={scope.clubPath('divisions')}>Add a division</Button>} />;
  } else if (!season) {
    body = <EmptyState body={`${division.name} has no seasons yet.`} action={<Button variant="primary" href={scope.clubPath('divisions')}>Add a season</Button>} />;
  } else {
    // Pages are kept by page, not by season: another season swaps their content in place. Only the pages whose work
    // changes by season carry the season menu, beside their title; the Overview and Rules are always the division's
    // current season (an address naming another season leads there).
    let follows = ['registration', 'teams', 'captains', 'teaming', 'competition', 'fantasy', 'share', 'matches'].includes(page);
    const landing = landingSeason(scope.seasons);
    if ((page === 'overview' || page === 'rules') && landing && landing.slug !== season.slug) {
      body = <Navigate to={scope.seasonPath(page, undefined, { division: division.slug, season: landing.slug })} replace />;
    } else if (page === 'overview') body = <SeasonOverview />;
    else if (page === 'registration') body = <RegistrationWorkspace season={season} />;
    else if (page === 'captains') body = <CaptainApplications key={season.id} season={season} />;
    else if (page === 'teaming') body = <TeamingWorkspace key={season.id} season={season} />;
    else if (page === 'rules') body = <LegacyPage title="Rules"><ManageRules key={season.id} season={season} /></LegacyPage>;
    else if (page === 'share') body = <ShareWorkspace key={season.id} season={season} />;
    else if (page === 'fantasy') body = <FantasyWorkspace key={season.id} season={season} />;
    else if (page === 'teams') body = <TeamsWorkspace />;
    else if (page === 'competition') body = <CompetitionWorkspace key={season.id} season={season} />;
    else if (page === 'matches') body = <MatchesPage />;
    else { follows = false; body = <Navigate to={scope.seasonPath('overview')} replace />; }
    if (follows) body = <HeaderLead.Provider value={<SeasonMenu />}>{body}</HeaderLead.Provider>;
  }

  return (
    <WorkspaceShell title="Dictator" nav={nav} value={current} onSignOut={signOut} homeLink={homeLink}
      bar={<DivisionMenu className="flex-1" />}>
      <ToastProvider>{body}</ToastProvider>
    </WorkspaceShell>
  );
}

// `homeLink` is left out where there is no link home.
export function AdminDashboard({ homeLink = false }) {
  const { user, hasRole, roles } = useAuth();
  if (!roles) return <div className="sl-root min-h-svh bg-surface-page"><PageSkeleton label="Verifying clearance" /></div>;
  if (!user || !hasRole('dictator')) return (
    <div className="flex min-h-svh flex-col items-center justify-center space-y-4 bg-surface-page p-10 text-fg">
      <h1 className="display text-4xl tracking-normal text-danger">403 Forbidden</h1>
      <p className="text-sm uppercase tracking-normal text-fg-secondary">You do not have command clearance.</p>
    </div>
  );
  return (
    <ConfirmProvider>
      <DashboardScopeProvider>
        <Dashboard homeLink={homeLink} />
      </DashboardScopeProvider>
    </ConfirmProvider>
  );
}
