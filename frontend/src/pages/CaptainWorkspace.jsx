/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The captain's workspace: the team they lead, chosen once in the bar (it lives in the address, like the dictator's
// division and season), and one page per job: Squad, Signings, Lineups, Team.
import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { WorkspaceShell } from '../components/site/WorkspaceShell';
import { ConfirmProvider } from '../components/admin/kit';
import { ToastProvider } from '../components/ui/Toast';
import { Button } from '../components/ui';
import { EmptyState, ErrorState, PageSkeleton } from '../components/ui/states';
import { CaptainScopeProvider, PAGES, TeamMenu, useCaptainScope } from '../components/captain/scope';
import SquadPage from '../components/captain/SquadPage';
import Signings from '../components/captain/Signings';
import LineupsPage from '../components/captain/LineupsPage';
import TeamPage from '../components/captain/TeamPage';

const LABELS = { squad: 'Squad', signings: 'Signings', lineups: 'Lineups', team: 'Team' };
const BODY = { squad: SquadPage, signings: Signings, lineups: LineupsPage, team: TeamPage };

function Workspace() {
  const { signOut } = useAuth();
  const scope = useCaptainScope();
  const { where, current, status, managing } = scope;
  const page = PAGES.includes(where.page) ? where.page : 'squad';
  const nav = current ? PAGES.map((id) => ({ id, label: LABELS[id], to: scope.path(id) })) : [];
  const division = current?.season?.division?.slug;
  const season = current?.season?.slug;
  const dashboard = division && season
    ? `/dictator/${encodeURIComponent(division)}/${encodeURIComponent(season)}/teams/${current.entry}`
    : '/dictator';
  const back = <Button href={dashboard}>Back to Dictator dashboard</Button>;

  let body;
  if (status === 'loading') body = <PageSkeleton label="Loading team workspace" />;
  else if (status === 'error') body = <ErrorState thing="the team workspace" problem={scope.error} onRetry={scope.reload} />;
  else if (!current) {
    body = managing
      ? <EmptyState body={where.entry ? 'This team entry is unavailable.' : 'Choose a team in the Dictator dashboard.'} action={back} />
      : <EmptyState body="You are not the captain of a team yet. A dictator gives you a team." />;
  } else if (where.entry !== current.entry || !PAGES.includes(where.page)) {
    body = <Navigate to={scope.path(page)} replace />;
  } else {
    const Page = BODY[page];
    body = <Page key={`${current.entry}:${page}`} />;
  }
  return (
    <WorkspaceShell title={managing ? 'Team workspace' : 'Your team'} nav={nav} value={page} onSignOut={signOut} homeLink bar={current ? <TeamMenu className="flex-1" /> : undefined}>
      <ToastProvider>
        {managing && current && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <p className="m-0 text-cell text-fg-secondary">Managing {current.team?.name ?? 'this team'} as Dictator</p>
            {back}
          </div>
        )}
        {body}
      </ToastProvider>
    </WorkspaceShell>
  );
}

export function CaptainWorkspace() {
  const managing = useAuth().hasRole('dictator');
  return <ConfirmProvider><CaptainScopeProvider key={String(managing)} managing={managing}><Workspace /></CaptainScopeProvider></ConfirmProvider>;
}
