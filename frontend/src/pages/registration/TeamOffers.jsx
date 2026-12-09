/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useState } from 'react';
import { fetchApi } from '../../hooks/useApi';
import { Button, ErrorState, Skeleton } from '../../components/ui';
import { Badge, ConfirmProvider, EditPanel, Notice, Row, RowList, Section, useConfirm } from '../../components/admin/kit';
import { useStaleWhileLoading } from '../../components/ui/useStaleWhileLoading';
import { OFFER_STATUS, TeamName } from '../../components/teaming/teamRows';
import { SigningMoment } from './SigningCard';
import { ScoutingPanel } from './ScoutingPanel';

function Offers({ endpoint, placeEndpoint, player, position }) {
  const load = useStaleWhileLoading(async () => (await fetchApi(endpoint)).data, [endpoint]);
  const confirm = useConfirm();
  const [open, setOpen] = useState(false);
  const [scouting, setScouting] = useState(false);
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [signed, setSigned] = useState(null);

  const run = async (path, method, body) => {
    setWorking(true);
    setMessage('');
    setError('');
    try {
      const { data: result } = await fetchApi(path, { method, ...(body && { body: JSON.stringify(body) }) });
      if (result?.membership_id && body?.action === 'accept') {
        setSigned(result.membership_id);
        setOpen(false);
      }
      setMessage(method === 'DELETE' ? 'You left your team.' : result?.membership_id ? 'You joined the team.' : 'Saved.');
      await load.reload();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setWorking(false);
    }
  };

  const data = load.data;
  const place = data?.place;
  const writable = data?.window.teaming_open;
  const invites = data?.offers.filter((offer) => offer.status === 'pending' && offer.direction === 'invite').length ?? 0;
  const asked = new Set(data?.offers.filter((offer) => offer.status === 'pending').map((offer) => offer.team_entry_id));
  const leave = async () => {
    if (await confirm({ title: `Leave ${place.team}?`, confirmLabel: 'Leave team', danger: true })) await run(placeEndpoint, 'DELETE');
  };

  return (
    <>
      {/* A row in the page's list, like Your details and Your card: it says where the player stands and opens the offers. */}
      <RowList label="Teaming" className="border-t-0">
        <Row title="Your team" onOpen={() => setOpen(true)}
          meta={place ? `Signed for ${place.team}` : !data ? 'Invites and requests from teams'
            : invites ? `${invites} ${invites === 1 ? 'team has' : 'teams have'} invited you` : writable ? 'No team yet. Ask a team or wait for an invite.' : 'Teaming is closed.'}
          aside={invites && !place ? <Badge tone="good">{invites === 1 ? 'Invite' : `${invites} invites`}</Badge> : null} />
        {data && writable && !place && <Row title="How captains see you" onOpen={() => setScouting(true)} meta="Your note and whether captains can invite you" />}
      </RowList>
      {scouting && <ScoutingPanel endpoint={endpoint.replace('/registration/offers', '/registration/scouting')} onClose={() => setScouting(false)} />}
      {!open && <Notice>{message}</Notice>}
      <EditPanel open={open} title="Your team" error={error} notice={message} onClose={() => setOpen(false)}>
        {load.error && <ErrorState problem={load.error} onRetry={load.reload} />}
        {!data && !load.error && <Skeleton shape="row" count={3} label="Loading offers" />}
        {data && <>
          {place ? <Section title="Your team">
            <RowList label="Your team">
              <Row title={<TeamName team={place} />} aside={writable && !place.is_captain && <Button disabled={working} onClick={leave}>Leave team</Button>} />
            </RowList>
          </Section> : <p className="m-0 text-cell text-fg-secondary">{writable ? 'You have no team yet.' : 'Teaming is closed.'}</p>}
          <Section title="Invites and requests">
            {data.offers.length ? <RowList label="Invites and requests">
              {data.offers.map((offer) => (
                <Row key={offer.id} title={<TeamName team={offer} />}
                  meta={offer.direction === 'invite' ? 'Invitation' : 'Your request'}
                  aside={<Badge tone={offer.status === 'accepted' ? 'good' : 'plain'}>{OFFER_STATUS[offer.status] ?? offer.status}</Badge>} />
              ))}
            </RowList> : <p className="m-0 text-cell text-fg-secondary">No invites or requests yet.</p>}
            {writable && !place && data.offers.filter((offer) => offer.status === 'pending').map((offer) => (
              <div key={offer.id} className="flex flex-wrap items-center gap-2">
                {offer.direction === 'invite' ? <>
                  <Button variant="primary" disabled={working} onClick={() => run(`/registration/offers/${offer.id}`, 'POST', { action: 'accept' })}>Accept {offer.team}</Button>
                  <Button disabled={working} onClick={() => run(`/registration/offers/${offer.id}`, 'POST', { action: 'decline' })}>Decline {offer.team}</Button>
                </> : <Button disabled={working} onClick={() => run(`/registration/offers/${offer.id}`, 'POST', { action: 'cancel' })}>Cancel request to {offer.team}</Button>}
              </div>
            ))}
          </Section>
          {writable && !place && <Section title="Ask a team">
            <RowList label="Teams">
              {data.teams.map((team) => (
                <Row key={team.team_entry_id} title={<TeamName team={team} />} meta={`${team.squad_count} / ${data.squad_max} players`}
                  aside={team.has_captain && team.squad_count < data.squad_max && !asked.has(team.team_entry_id)
                    ? <Button aria-label={`Ask to join ${team.team}`} disabled={working} onClick={() => run(endpoint, 'POST', { team_entry_id: team.team_entry_id })}>Ask to join</Button>
                    : <Badge tone="quiet">{asked.has(team.team_entry_id) ? 'Pending' : team.squad_count >= data.squad_max ? 'Full' : 'No captain'}</Badge>} />
              ))}
            </RowList>
            {data.teams.length === 0 && <p className="m-0 text-cell text-fg-secondary">There are no teams to ask yet.</p>}
          </Section>}
        </>}
      </EditPanel>
      {signed && player && place && <SigningMoment id={`team-signed:${signed}`} player={player} position={position}
        title="Signed" team={<TeamName team={place} />} line={place.team} onDone={() => setSigned(null)} />}
    </>
  );
}

export function TeamOffers(props) {
  return <ConfirmProvider><Offers {...props} /></ConfirmProvider>;
}
