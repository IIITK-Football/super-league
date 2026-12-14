// The referee's phone workspace (SL-125): their matches at /workspaces/referee, one match at
// /workspaces/referee/:matchId. A 480px column at every width, in the shared workspace frame, like the scorer's.
import { useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { WorkspaceShell } from '../components/site/WorkspaceShell';
import { ScorerMatchList } from '../components/scorer/ScorerMatchList';
import { RefereeMatch } from '../components/referee/RefereeMatch';
import { REFEREE_SCOPE, keepScorerOffline } from '../components/scorer/offlineShell';

const EMPTY = 'No match is assigned to you right now. A dictator assigns referees to a whole season or to one match; once you are assigned, your matches appear here.';

export function RefereeWorkspace() {
  const { signOut } = useAuth();
  const { matchId } = useParams();
  // A reload with no connection opens the workspace from the phone (public/scorer-sw.js).
  useEffect(() => { keepScorerOffline({ scope: REFEREE_SCOPE }); }, []);
  return (
    <WorkspaceShell title="Referee" onSignOut={signOut}>
      <div className="mx-auto grid w-full max-w-[480px] grid-cols-[minmax(0,1fr)]">
        {matchId ? <RefereeMatch key={matchId} matchId={matchId} />
          : <ScorerMatchList readPath="/referee/matches" linkBase="/workspaces/referee" verb="Referee" empty={EMPTY} posters={false} />}
      </div>
    </WorkspaceShell>
  );
}
