import { Navigate } from 'react-router-dom';
import { AdminDashboard } from './AdminDashboard';
import { TeamBuilder } from './TeamBuilder';
import ManageNews from '../components/admin/ManageNews';
import { WorkspaceShell } from '../components/site/WorkspaceShell';
import { useAuth } from '../context/AuthContext';
import { PageSkeleton } from '../components/ui/states';

// Which grants may open each workspace. Roles are independent and none implies another: a scorer reaches the dashboard
// (which shows them only Live Matches), a captain the team builder, an editor the newsletter. A dictator manages
// everything, so the dictator grant opens each of them. The server and the database check the same rules.
const OPENS = {
    dictator: ['dictator', 'scorer'],
    captain: ['captain', 'dictator'],
    editor: ['editor', 'dictator'],
};

export function RoleWorkspace({ requiredRole }) {
    const { user, roles, loading } = useAuth();

    if (loading) return <PageSkeleton label="Loading your workspace" />;
    if (!user) return <Navigate to="/login" replace />;
    if (!roles) return <PageSkeleton label="Loading your workspace" />;
    if (!(OPENS[requiredRole] ?? []).some((r) => roles.includes(r))) return <Navigate to="/" replace />;

    if (requiredRole === 'dictator') return <AdminDashboard homeLink />;
    if (requiredRole === 'editor') return <WorkspaceShell title="Newsroom"><ManageNews /></WorkspaceShell>;
    return <TeamBuilder />;
}
