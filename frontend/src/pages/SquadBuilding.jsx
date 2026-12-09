/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { WorkspaceShell } from '../components/site/WorkspaceShell';
import { Button, ErrorState, Skeleton } from '../components/ui';
import { fieldClass, fieldLabelClass } from '../components/ui/controls';
import { useStaleWhileLoading } from '../components/ui/useStaleWhileLoading';
import { Badge, ConfirmProvider, EditPanel, Facts, Notice, PageHeader, Row, RowList, Section, ShortList, useConfirm } from '../components/admin/kit';
import { OFFER_STATUS, TeamName } from '../components/teaming/teamRows';
import { fetchApi } from '../hooks/useApi';

const playerName = (player) => player.name || [player.first_name, player.last_name].filter(Boolean).join(' ');
const dayTime = (value) => new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

// What a captain reads about a free agent in the list: positions, the last team, and their own note.
const careerLine = (player) => {
  const last = player.career?.[0];
  return last ? [last.team, last.season].filter(Boolean).join(', ') : null;
};
const scoutLine = (player) => [(player.positions ?? [player.position]).filter(Boolean).join(' / '), careerLine(player), player.looking_for].filter(Boolean).join(' · ');

function LinkPanel({ open, onClose, links, run, busy, latest, setLatest, error }) {
  const [expires, setExpires] = useState('');
  const [notice, setNotice] = useState('');
  const confirm = useConfirm();
  const share = async () => {
    try {
      if (typeof navigator.share === 'function') await navigator.share({ url: latest.url, title: 'Join my team' });
      else { await navigator.clipboard.writeText(latest.url); setNotice('Link copied.'); }
    } catch (failure) {
      if (failure.name !== 'AbortError') setNotice('Select the link and copy it manually.');
    }
  };
  return <EditPanel open={open} title="Join links" error={error} notice={notice}
    onClose={() => { setExpires(''); setNotice(''); setLatest(null); onClose(); }}>
    <form className="grid justify-items-start gap-3" onSubmit={(event) => {
      event.preventDefault();
      setNotice('');
      run('/links', 'POST', expires ? { expires_at: new Date(expires).toISOString() } : {}, (data) => {
        setLatest({ ...data, url: new URL(`/join/${data.token}`, window.location.origin).href });
      });
    }}>
      <label className={`grid w-full min-w-0 gap-2 ${fieldLabelClass}`}>Expires (optional)
        <input type="datetime-local" className={fieldClass} value={expires} onChange={(event) => setExpires(event.target.value)} />
      </label>
      <Button variant="primary" type="submit" disabled={busy}>Create join link</Button>
    </form>
    {latest && <div className="grid min-w-0 justify-items-start gap-3">
      <label className={`grid w-full min-w-0 gap-2 ${fieldLabelClass}`}>New join link
        <input readOnly value={latest.url} className={fieldClass} onFocus={(event) => event.target.select()} />
      </label>
      <Button onClick={share}>{typeof navigator.share === 'function' ? 'Share link' : 'Copy link'}</Button>
      <p className="m-0 text-note text-fg-secondary">Expires {dayTime(latest.expires_at)}. Copy it before closing this panel.</p>
    </div>}
    <RowList label="Join links">
      {links.map((link) => <Row key={link.id} title={link.active ? 'Active link' : link.revoked_at ? 'Revoked link' : 'Expired link'}
        meta={`Expires ${dayTime(link.expires_at)}`} aside={link.active && <Button variant="danger" disabled={busy}
          onClick={async () => {
            if (await confirm({ title: 'Revoke this join link?', confirmLabel: 'Revoke', danger: true })) {
              await run(`/captain/links/${link.id}`, 'DELETE', undefined, () => { if (latest?.id === link.id) setLatest(null); });
            }
          }}>Revoke</Button>} />)}
    </RowList>
  </EditPanel>;
}

function Squad({ entry }) {
  const endpoint = `/captain/squads/${entry}`;
  const load = useStaleWhileLoading(async () => (await fetchApi(endpoint)).data, [endpoint]);
  const board = load.data;
  const canInvite = board?.window.teaming_open && board.squad.length < board.squad_max;
  const pool = useStaleWhileLoading(async () => canInvite ? (await fetchApi(`${endpoint}/pool`)).data : [], [endpoint, canInvite]);
  const fixtures = useStaleWhileLoading(async () => (await fetchApi(`/captain/entries/${entry}/lineup-fixtures`)).data, [entry]);
  const rules = useStaleWhileLoading(async () => (await fetchApi(`${endpoint}/rules`)).data, [endpoint, board?.squad.length]);
  const confirm = useConfirm();
  const [active, setActive] = useState(null);
  const [links, setLinks] = useState(false);
  const [latest, setLatest] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const run = async (path, method, body, done) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const { data } = await fetchApi(path.startsWith('/captain/') ? path : `${endpoint}${path}`,
        { method, ...(body && { body: JSON.stringify(body) }) });
      done?.(data);
      setNotice('Saved.');
      await Promise.all([load.reload(), pool.reload()]);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  };
  if (!board) return load.error ? <ErrorState problem={load.error} onRetry={load.reload} /> : <Skeleton shape="row" label="Loading squad" />;
  const open = board.window.teaming_open;
  const pending = new Set(board.offers.filter((offer) => offer.status === 'pending').map((offer) => offer.player.player_id));
  const poolPlayers = (pool.data ?? []).filter((player) => !pending.has(player.player_id));

  return (
    <div className="grid min-w-0 gap-6">
      <PageHeader title="Squad building" meta={<TeamName team={board.entry} />}
        action={<Button href="/team-builder">Team builder</Button>} />
      <Notice>{notice}</Notice>
      <Notice tone="bad">{!active && !links && (error || load.error)}</Notice>
      <Section title="Squad" action={<Button onClick={() => { setError(''); setLinks(true); }}>Join links</Button>}>
        <p className="m-0 text-cell text-fg-secondary">
          {board.squad.length} / {board.squad_max} players · Minimum {board.squad_min}{board.squad.length < board.squad_min && ' · Below minimum'}
        </p>
        {!open && <p className="m-0 text-cell text-fg-secondary">Teaming is closed.</p>}
        <RowList label="Squad">
          {board.squad.map((player) => <Row key={player.membership_id} title={playerName(player)}
            meta={[player.position, player.is_captain && 'Captain', player.jersey_number != null && `#${player.jersey_number}`].filter(Boolean).join(' · ')}
            aside={open && player.releasable && <Button variant="danger" disabled={busy} onClick={async () => {
              if (await confirm({ title: `Release ${playerName(player)}?`, confirmLabel: 'Release', danger: true })) {
                await run(`/captain/places/${player.membership_id}`, 'DELETE');
              }
            }}>Release</Button>} />)}
        </RowList>
      </Section>
      {rules.data?.length > 0 && <Section title="Squad rules">
        <RowList label="Squad rules">
          {rules.data.map((rule) => <Row key={rule.id} title={rule.label}
            meta={rule.kind === 'roll_prefix_min' ? `${rule.have} of ${rule.target} so far` : `${rule.have} of ${rule.target} allowed`}
            aside={<Badge tone={rule.ok ? 'good' : 'quiet'}>{rule.ok ? 'Met' : 'Not yet'}</Badge>} />)}
        </RowList>
      </Section>}
      <Section title="Lineups">
        {fixtures.error ? <ErrorState thing="the fixtures" problem={fixtures.error} onRetry={fixtures.reload} />
          : !fixtures.data ? <Skeleton shape="row" label="Loading fixtures" />
            : fixtures.data.length === 0 ? <p className="m-0 text-cell text-fg-secondary">No fixtures need a lineup right now.</p>
              : <RowList label="Fixtures">
                {fixtures.data.map((match) => <Row key={match.match_id} to={`/team-builder/lineup/${match.match_id}/${entry}`}
                  title={`${match.home ? 'vs' : 'at'} ${match.opponent}`} meta={match.date ? dayTime(match.date) : 'Kickoff to be set'}
                  aside={<Badge tone={match.lineup_status === 'submitted' ? 'good' : 'quiet'}>{match.lineup_status === 'submitted' ? (match.published ? 'Public' : 'Submitted') : match.lineup_status === 'draft' ? 'Draft' : 'Not set'}</Badge>} />)}
              </RowList>}
      </Section>
      {['request', 'invite'].map((direction) => {
        const title = direction === 'request' ? 'Requests to join' : 'Invitations sent';
        const list = board.offers.filter((offer) => offer.direction === direction);
        return <Section key={direction} title={title}>
          {list.length ? <RowList label={title}>{list.map((offer) => (
            <li key={offer.id} className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-b border-rule py-3">
              <span className="min-w-0 break-words text-name font-semibold">{playerName(offer.player)}</span>
              <div className="flex flex-wrap items-center gap-2">
                {open && offer.status === 'pending' ? (direction === 'request' ? <>
                  <Button variant="primary" disabled={busy || !canInvite} onClick={() => run(`/captain/offers/${offer.id}`, 'POST', { action: 'accept' })}>Accept</Button>
                  <Button disabled={busy} onClick={() => run(`/captain/offers/${offer.id}`, 'POST', { action: 'decline' })}>Decline</Button>
                </> : <Button disabled={busy} onClick={() => run(`/captain/offers/${offer.id}`, 'POST', { action: 'cancel' })}>Cancel invite</Button>)
                  : <Badge tone={offer.status === 'accepted' ? 'good' : 'plain'}>{OFFER_STATUS[offer.status] ?? offer.status}</Badge>}
              </div>
            </li>
          ))}</RowList> : <p className="m-0 text-cell text-fg-secondary">{direction === 'request' ? 'No requests yet.' : 'No invites yet.'}</p>}
        </Section>;
      })}
      {canInvite && <Section title="Free agents">
        {pool.error ? <ErrorState problem={pool.error} onRetry={pool.reload} /> : !pool.data ? <Skeleton shape="row" label="Loading free agents" />
          : <ShortList label="Free agents" items={poolPlayers} empty="No free agents available to invite." searchLabel="Find a player"
            matches={(player, query) => playerName(player).toLowerCase().includes(query)}
            render={(player) => <Row key={player.player_id} title={playerName(player)} meta={scoutLine(player)}
              onOpen={() => { setError(''); setActive(player); }} />} />}
      </Section>}
      {active && <EditPanel open title={playerName(active)} error={error} onClose={() => setActive(null)}
        footer={<Button variant="primary" disabled={busy || !canInvite} onClick={() => run('/invites', 'POST', { player_id: active.player_id }, () => setActive(null))}>Invite player</Button>}>
        <Facts items={[['Positions', (active.positions ?? [active.position]).filter(Boolean).join(', ') || null], ['Overall', active.overall_rating], ['Preferred foot', active.preferred_foot],
          ['Last team', careerLine(active)], ['Goals and assists', active.goals || active.assists ? `${active.goals} goals, ${active.assists} assists` : null], ['Looking for', active.looking_for]]} />
      </EditPanel>}
      <LinkPanel open={links} onClose={() => setLinks(false)} links={board.links} run={run} busy={busy}
        latest={latest} setLatest={setLatest} error={links ? error : ''} />
    </div>
  );
}

export function SquadBuilding() {
  const { entry } = useParams();
  return <WorkspaceShell title="Captain"><ConfirmProvider><Squad key={entry} entry={entry} /></ConfirmProvider></WorkspaceShell>;
}
