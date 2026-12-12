// The scorer's phone workspace: their matches at /workspaces/scorer/live, one match at /workspaces/scorer/:matchId.
// A 480px column at every width (DESIGN.md), in the shared workspace frame.
import { useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { WorkspaceShell } from '../components/site/WorkspaceShell';
import { ScorerMatchList } from '../components/scorer/ScorerMatchList';
import { ScorerMatch } from '../components/scorer/ScorerMatch';
import { keepScorerOffline } from '../components/scorer/offlineShell';

export function ScorerWorkspace() {
  const { signOut } = useAuth();
  const { matchId } = useParams();
  const one = matchId && matchId !== 'live';
  // A reload with no connection opens the workspace from the phone (public/scorer-sw.js).
  useEffect(() => { keepScorerOffline(); }, []);
  return (
    <WorkspaceShell title="Scorer workspace" onSignOut={signOut}>
      <div className="mx-auto grid w-full max-w-[480px] grid-cols-[minmax(0,1fr)]">
        {one ? <ScorerMatch key={matchId} matchId={matchId} /> : <ScorerMatchList />}
      </div>
    </WorkspaceShell>
  );
}
