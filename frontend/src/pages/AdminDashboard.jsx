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

  // The grants held now (my_roles), never a UI label. A dictator gets every tab; a scorer only Live Matches (the match
  // workspace); nobody else gets in. Row level security and the API enforce the same rules.
  const isDictator = hasRole('dictator');
  const isScorer = hasRole('scorer');
  if (!roles) return <div className="sl-root min-h-screen bg-surface-page"><PageSkeleton label="Verifying clearance" /></div>;

  // The Ultimate Kick-Out: No user OR neither a dictator nor a scorer!
  if (!user || (!isDictator && !isScorer)) return (
    <div className="min-h-screen bg-surface-page flex flex-col items-center justify-center text-fg p-10 space-y-4">
      <h1 className="text-4xl display text-danger tracking-normal">403 Forbidden</h1>
      <p className="text-fg-secondary tracking-normal uppercase text-sm">You do not have command clearance.</p>
    </div>
  );

  const tabs = isDictator ? [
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
  ] : [
    { id: 'live', label: 'Live Matches' },
  ];

  return (
    <WorkspaceShell title={isDictator ? 'Dictator dashboard' : 'Scorer workspace'} nav={tabs} value={activeTab} onChange={setActiveTab} onSignOut={signOut}
      homeLink={homeLink}>
      {activeTab === 'live' && <LiveController />}
      {isDictator && activeTab === 'schedule' && <ScheduleMatches />}
      {isDictator && activeTab === 'captains' && <ManageCaptains />}
      {isDictator && activeTab === 'scorers' && <ManageScorers />}
      {isDictator && activeTab === 'roles' && <ManageRoles currentUserId={user.id} />}
      {isDictator && activeTab === 'grading' && <GradePredictions />}
      {isDictator && activeTab === 'news' && <ManageNews />}
      {isDictator && activeTab === 'home' && <ManageHome />}
      {isDictator && activeTab === 'divisions' && <ManageDivisions />}
      {isDictator && activeTab === 'rosters' && <ManageRosters />}
      {isDictator && activeTab === 'audit' && <AuditHistory />}
    </WorkspaceShell>
  );
}
