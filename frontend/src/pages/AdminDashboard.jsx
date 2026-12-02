/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useState } from 'react';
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
import AuditHistory from '../components/admin/AuditHistory';
import ManageHome from '../components/admin/ManageHome';
import { PageSkeleton } from '../components/ui/states';
// `homeLink` is left out where there is no router around the dashboard.
export function AdminDashboard({ homeLink = false }) {
  const { user, hasRole, roles, signOut } = useAuth();
  const [activeTab, setActiveTab] = useState('live');

  if (!roles) return <div className="sl-root min-h-screen bg-surface-page"><PageSkeleton label="Verifying clearance" /></div>;
  if (!user || !hasRole('dictator')) return (
    <div className="min-h-screen bg-surface-page flex flex-col items-center justify-center text-fg p-10 space-y-4">
      <h1 className="text-4xl display text-danger tracking-normal">403 Forbidden</h1>
      <p className="text-fg-secondary tracking-normal uppercase text-sm">You do not have command clearance.</p>
    </div>
  );

  const tabs = [
    { id: 'live', label: 'Live Matches', group: 'Match day' },
    { id: 'schedule', label: 'Schedule', group: 'Match day' },
    { id: 'grading', label: 'Grade Fantasy', group: 'Match day' },
    { id: 'divisions', label: 'Divisions & Seasons', group: 'Competition' },
    { id: 'rosters', label: 'Teams & Rosters', group: 'Competition' },
    { id: 'captains', label: 'Captains', group: 'People' },
    { id: 'scorers', label: 'Scorers', group: 'People' },
    { id: 'roles', label: 'Access Control', group: 'People' },
    { id: 'news', label: 'Newsletter', group: 'Site' },
    { id: 'home', label: 'Home Page', group: 'Site' },
    { id: 'audit', label: 'Audit History', group: 'Site' },
  ];

  return (
    <WorkspaceShell title="Dictator dashboard" nav={tabs} value={activeTab} onChange={setActiveTab} onSignOut={signOut}
      homeLink={homeLink}>
      {activeTab === 'live' && <LiveController />}
      {activeTab === 'schedule' && <ScheduleMatches />}
      {activeTab === 'captains' && <ManageCaptains />}
      {activeTab === 'scorers' && <ManageScorers />}
      {activeTab === 'roles' && <ManageRoles currentUserId={user.id} />}
      {activeTab === 'grading' && <GradePredictions />}
      {activeTab === 'news' && <ManageNews />}
      {activeTab === 'home' && <ManageHome />}
      {activeTab === 'divisions' && <ManageDivisions />}
      {activeTab === 'rosters' && <ManageRosters />}
      {activeTab === 'audit' && <AuditHistory />}
    </WorkspaceShell>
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
