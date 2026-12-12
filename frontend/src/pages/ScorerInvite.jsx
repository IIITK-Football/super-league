// A scorer invitation link: /invite/scorer/:token. Anyone with the link sees what it grants (a season's matches or one
// match) and, masked, which account it is for. Only that account, signed in, can accept it, once; accepting grants
// scoring for that scope only. Expired, used, withdrawn and unknown links say so, and a different account is told to
// sign in with the right one.
import { useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { fetchApi } from '../hooks/useApi';
import { Button, EmptyState, ErrorState, Skeleton } from '../components/ui';
import { PageHeader, Notice } from '../components/admin/kit';
import { useStaleWhileLoading } from '../components/ui/useStaleWhileLoading';

const CLOSED = {
  expired: 'This invitation has expired. Ask a dictator for a new one.',
  consumed: 'This invitation was already used.',
  revoked: 'This invitation was withdrawn.',
  unavailable: 'This invitation does not exist.',
};

function scopeText(scope) {
  if (!scope) return '';
  const where = [scope.division, scope.season].filter(Boolean).join(' · ');
  if (scope.kind === 'match') {
    const day = scope.date ? new Date(scope.date).toLocaleDateString() : null;
    return `${scope.home ?? 'Home'} v ${scope.away ?? 'Away'}${day ? `, ${day}` : ''}${where ? ` (${where})` : ''}`;
  }
  return `Every match of ${where || 'the season'}`;
}

export function ScorerInvite() {
  const { token } = useParams();
  const location = useLocation();
  const { user, loading: authLoading, signOut } = useAuth();
  const path = `/scorer-invitations/${encodeURIComponent(token)}`;
  const load = useStaleWhileLoading(async () => ({ ...(await fetchApi(path)).data, path, userId: user?.id ?? null }), [path, user?.id]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [accepted, setAccepted] = useState(false);
  const invite = load.data?.path === path ? load.data : undefined;

  const accept = async () => {
    setBusy(true);
    setError(null);
    try {
      await fetchApi(`${path}/accept`, { method: 'POST' });
      setAccepted(true);
    } catch (failure) {
      setError(failure.message);
      await load.reload();
    } finally {
      setBusy(false);
    }
  };

  return <div className="mx-auto grid max-w-[520px] gap-5">
    <PageHeader title={accepted ? 'You can score' : 'Scorer invitation'} />
    {load.error ? <ErrorState problem={load.error} onRetry={load.reload} />
      : !invite ? <Skeleton shape="row" label="Loading the invitation" />
        : CLOSED[invite.state] && !accepted ? <EmptyState body={CLOSED[invite.state]} />
          : <section className="grid min-w-0 justify-items-start gap-4 rounded-card border border-rule bg-surface-card p-4">
            <h2 className="m-0 break-words text-card-title font-semibold">{scopeText(invite.scope)}</h2>
            <p className="m-0 text-cell text-fg-secondary">For {invite.for_email ?? 'one account'} · until {new Date(invite.expires_at).toLocaleString()}</p>
            <Notice tone="bad">{error}</Notice>
            {accepted ? <>
              <Notice>You can now score {invite.scope?.kind === 'match' ? 'this match' : 'every match of this season'}.</Notice>
              {/* A full load, so the account's roles are read again. */}
              <Button variant="primary" onClick={() => window.location.assign('/workspaces/scorer/live')}>Open the scorer workspace</Button>
            </> : authLoading ? <Skeleton shape="field" label="Loading your account" />
              : !user ? <Button variant="primary" href="/login" state={{ from: location }}>Sign in to accept</Button>
                : !invite.is_for_you ? <>
                  <p className="m-0 text-cell text-fg">This invitation is for a different account. Sign in with the account it was sent to.</p>
                  <Button onClick={signOut}>Sign out</Button>
                </> : <Button variant="primary" loading={busy} onClick={accept}>Accept and score</Button>}
          </section>}
  </div>;
}
