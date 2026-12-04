/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The dictator's dashboard. The division and season are chosen once, in the bar; every job is its own page with its own
// address (see components/admin/kit/scope.jsx), so nothing stacks under anything else and back and reload keep the
// place. Season work and club-wide work are the two groups of the menu.
import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { WorkspaceShell } from '../components/site/WorkspaceShell';
import LiveController from '../components/admin/LiveController';
import ScheduleMatches from '../components/admin/ScheduleMatches';
import ManageNews from '../components/admin/ManageNews';
import GradePredictions from '../components/admin/GradePredictions';
import ManageCaptains from '../components/admin/ManageCaptains';
import ManageScorers from '../components/admin/ManageScorers';
import ManageRoles from '../components/admin/ManageRoles';
import ManageDivisions from '../components/admin/ManageDivisions';
import ManageRosters from '../components/admin/ManageRosters';
import ManageRules from '../components/admin/ManageRules';
import AuditHistory from '../components/admin/AuditHistory';
import ManageHome from '../components/admin/ManageHome';
import SeasonOverview from '../components/admin/SeasonOverview';
import RegistrationWorkspace from '../components/admin/registration/RegistrationWorkspace';
import { ConfirmProvider, HeaderLead, PageHeader } from '../components/admin/kit';
import { DashboardScopeProvider, DivisionWheel, SeasonWheel, useDashboardScope } from '../components/admin/kit/scope';
import { EmptyState, ErrorState, PageSkeleton, Skeleton } from '../components/ui/states';
import { Button } from '../components/ui';

const SEASON_PAGES = [
  { id: 'overview', label: 'Overview' },
  { id: 'registration', label: 'Registration' },
  { id: 'teams', label: 'Teams & rosters', legacy: ManageRosters },
  { id: 'captains', label: 'Captains', legacy: ManageCaptains },
  { id: 'fixtures', label: 'Fixtures', legacy: ScheduleMatches },
  { id: 'live', label: 'Live matches', legacy: LiveController },
  { id: 'grading', label: 'Fantasy grading', legacy: GradePredictions },
  { id: 'rules', label: 'Rules' },
];
const CLUB_PAGES = [
  { id: 'divisions', label: 'Divisions & seasons', legacy: ManageDivisions },
  { id: 'access', label: 'Access control' },
  { id: 'scorers', label: 'Scorers', legacy: ManageScorers },
  { id: 'home', label: 'Home page', legacy: ManageHome },
  { id: 'news', label: 'Newsletter', legacy: ManageNews },
  { id: 'audit', label: 'Audit history', legacy: AuditHistory },
];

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
  if (failure && !ready) body = <ErrorState thing="the divisions" onRetry={scope.reload} />;
  else if (!ready) body = <Skeleton shape="table" label="Loading the dashboard" />;
  else if (where.club) {
    const known = CLUB_PAGES.find((p) => p.id === page);
    if (!known) body = <Navigate to={scope.clubPath('divisions')} replace />;
    else if (known.id === 'access') body = <LegacyPage title={known.label}><ManageRoles currentUserId={user.id} /></LegacyPage>;
    else { const Legacy = known.legacy; body = <LegacyPage title={known.label}><Legacy /></LegacyPage>; }
  } else if (!division) {
    body = <EmptyState body="There are no divisions yet." action={<Button variant="primary" href={scope.clubPath('divisions')}>Add a division</Button>} />;
  } else if (!season) {
    body = <EmptyState body={`${division.name} has no seasons yet.`} action={<Button variant="primary" href={scope.clubPath('divisions')}>Add a season</Button>} />;
  } else {
    const known = SEASON_PAGES.find((p) => p.id === page);
    // Pages are kept by page, not by season: another season swaps their content in place. The season wheel sits beside
    // the title of the pages that follow it (the pages not yet redesigned still choose their own season).
    if (!known) body = <Navigate to={scope.seasonPath('overview')} replace />;
    else if (known.id === 'overview') body = <SeasonOverview />;
    else if (known.id === 'registration') body = <RegistrationWorkspace season={season} />;
    else if (known.id === 'rules') body = <LegacyPage title="Rules"><ManageRules key={season.id} season={season} /></LegacyPage>;
    else { const Legacy = known.legacy; body = <LegacyPage title={known.label}><Legacy /></LegacyPage>; }
    if (known && !known.legacy) body = <HeaderLead.Provider value={<SeasonWheel />}>{body}</HeaderLead.Provider>;
  }

  return (
    <WorkspaceShell title="Dictator" nav={nav} value={current} onSignOut={signOut} homeLink={homeLink}
      bar={<DivisionWheel className="flex-1 border-l-0 border-fg-on-chrome sm:border-l-2" />}>
      {body}
    </WorkspaceShell>
  );
}

// `homeLink` is left out where there is no link home.
export function AdminDashboard({ homeLink = false }) {
  const { user, hasRole, roles } = useAuth();
  if (!roles) return <div className="sl-root min-h-screen bg-surface-page"><PageSkeleton label="Verifying clearance" /></div>;
  if (!user || !hasRole('dictator')) return (
    <div className="flex min-h-screen flex-col items-center justify-center space-y-4 bg-surface-page p-10 text-fg">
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

export function ScorerWorkspace() {
  const { signOut } = useAuth();
  return (
    <WorkspaceShell title="Scorer workspace" onSignOut={signOut}>
      <h1 className="display text-2xl">Live Matches</h1>
      <LiveController />
    </WorkspaceShell>
  );
}
