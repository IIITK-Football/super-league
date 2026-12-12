import { Navigate } from 'react-router-dom';
import { AdminDashboard } from './AdminDashboard';
import { ScorerWorkspace } from './ScorerWorkspace';
import { RefereeWorkspace } from './RefereeWorkspace';
import { CaptainWorkspace } from './CaptainWorkspace';
import ManageNews from '../components/admin/ManageNews';
import { WorkspaceShell } from '../components/site/WorkspaceShell';
import { useAuth } from '../context/AuthContext';
import { useTestMode } from '../components/dev/TestMode';
import { PageSkeleton } from '../components/ui/states';

const OPENS = {
    dictator: ['dictator'],
    scorer: ['scorer'],
    referee: ['referee'],
    captain: ['captain', 'dictator'],
    editor: ['editor', 'dictator'],
};

export function RoleWorkspace({ requiredRole }) {
    const { user, roles, loading } = useAuth();
    const testMode = useTestMode();

    if (loading || (user && !roles)) return <PageSkeleton label="Loading your workspace" />;
    if (!user || !OPENS[requiredRole].some((role) => roles.includes(role))) {
        if (testMode === undefined) return <PageSkeleton label="Loading your workspace" />;
        if (testMode) return (
            <WorkspaceShell title="Workspace access">
                <p role="status">{user ? 'This account does not have access to this workspace.' : 'Sign in to open this workspace.'}</p>
            </WorkspaceShell>
        );
        return <Navigate to={user ? '/' : '/login'} replace />;
    }

    if (requiredRole === 'dictator') return <AdminDashboard key={user.id} homeLink />;
    if (requiredRole === 'scorer') return <ScorerWorkspace key={user.id} />;
    if (requiredRole === 'referee') return <RefereeWorkspace key={user.id} />;
    if (requiredRole === 'editor') return <WorkspaceShell key={user.id} title="Newsroom"><ManageNews /></WorkspaceShell>;
    return <CaptainWorkspace key={user.id} />;
}
