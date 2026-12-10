import { useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { fetchApi } from '../../hooks/useApi';
import { Button, EmptyState, ErrorState, Skeleton } from '../../components/ui';
import { PageHeader, Notice } from '../../components/admin/kit';
import { useStaleWhileLoading } from '../../components/ui/useStaleWhileLoading';
import { TeamName } from '../../components/teaming/teamRows';
import { SigningMoment } from './SigningCard';

export function JoinTeam() {
  const { token } = useParams();
  const location = useLocation();
  const { user, loading: authLoading } = useAuth();
  const path = `/join/${encodeURIComponent(token)}`;
  const load = useStaleWhileLoading(async () => ({
    ...(await fetchApi(path)).data, path,
  }), [path]);
  const [joined, setJoined] = useState(null);
  const [moment, setMoment] = useState(null); // the player's card and position, for the signing moment
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const team = load.data?.path === path ? load.data : undefined;
  const registration = team?.state === 'active' ? `/${encodeURIComponent(team.division_slug)}/${encodeURIComponent(team.season_slug)}/registration` : null;
  const signed = joined?.path === path && joined?.userId === user?.id;

  const join = async () => {
    setBusy(true);
    setError(null);
    try {
      await fetchApi(path, { method: 'POST' });
      setJoined({ path, userId: user.id });
      // The card lands with the club's crest, as when an invite is accepted. Without the card the page still says so.
      const scope = `division=${encodeURIComponent(team.division_slug)}&season=${encodeURIComponent(team.season_slug)}`;
      let me = null;
      try { me = await fetchApi(`/registration/me?${scope}`); } catch { me = null; }
      const player = me?.data?.player;
      if (player) setMoment({ player: { ...player, attributes: player.attributes || {} }, position: me.data.application?.positions?.[0] });
    } catch (failure) {
      setError(failure.message);
      await load.reload();
    } finally {
      setBusy(false);
    }
  };

  return <div className="mx-auto grid max-w-[520px] gap-5">
    <PageHeader title={signed ? 'Signed' : 'Join a team'} />
    {load.error ? <ErrorState problem={load.error} onRetry={load.reload} />
      : !team ? <Skeleton shape="row" label="Loading join link" />
        : team.state !== 'active' ? <EmptyState body="This join link is unavailable." />
          : <section className="grid min-w-0 justify-items-start gap-4 rounded-card border border-rule bg-surface-card p-4">
            <h2 className="m-0 text-card-title font-semibold"><TeamName team={team} /></h2>
            <p className="m-0 text-cell text-fg-secondary">{team.division} · {team.season}</p>
            <Notice tone="bad">{error}</Notice>
            {signed ? <><Notice>You joined {team.team}.</Notice><Button variant="primary" href={registration}>View registration</Button></>
              : !team.teaming_open ? <EmptyState body="Teaming is closed." />
                : team.full ? <EmptyState body="This squad is full." />
                  : authLoading ? <Skeleton shape="field" label="Loading your account" />
                    : user ? <>
                      <Button variant="primary" loading={busy} onClick={join}>Join {team.team}</Button>
                      {error && <Button href={registration}>View registration</Button>}
                    </> : <Button variant="primary" href="/login" state={{ from: location }}>Sign in to join</Button>}
          </section>}
    {moment && signed && team && <SigningMoment id={`team-signed:${path}:${user?.id}`} player={moment.player} position={moment.position}
      title="Signed" team={<TeamName team={team} />} line={team.team} onDone={() => setMoment(null)} />}
  </div>;
}
