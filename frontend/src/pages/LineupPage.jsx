import { useParams } from 'react-router-dom';
import { WorkspaceShell } from '../components/site/WorkspaceShell';
import { ConfirmProvider } from '../components/admin/kit';
import LineupEditor from '../components/lineup/LineupEditor';

// A captain's (or a dictator's) lineup for one match: /team-builder/lineup/<match>/<team entry>.
export function LineupPage() {
  const { matchId, entry } = useParams();
  return (
    <WorkspaceShell title="Lineup">
      <ConfirmProvider><LineupEditor key={`${matchId}:${entry}`} matchId={matchId} entryId={entry} /></ConfirmProvider>
    </WorkspaceShell>
  );
}
