/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button, ErrorState, Skeleton } from '../../ui';
import { fieldLabelClass } from '../../ui/controls';
import { useStaleWhileLoading } from '../../ui/useStaleWhileLoading';
import { Menu } from '../../ui/Menu';
import { fetchApi } from '../../../hooks/useApi';
import CardShowcase from '../../players/CardShowcase';
import { TeamName } from '../../teaming/teamRows';
import { EditPanel, Notice, PageHeader, Row, RowList, Section, useConfirm } from '../kit';
import { PlayerFields } from './PlayerFields';
import { placeDraft, previewPlayer, validatePlayer } from './players';

function TeamSelect({ teams, value, onChange, label = 'Place on team' }) {
  return (
    <div className="grid min-w-0 justify-items-start gap-2">
      <span className={fieldLabelClass}>{label}</span>
      <Menu label={label} value={value} onChange={onChange} placeholder="Choose team"
        options={teams.map((team) => ({ value: team.team_entry_id, label: team.name, note: `${team.squad_count} players` }))} />
    </div>
  );
}

const cardOnly = ({ first_name, last_name, overall_rating, card }) => JSON.stringify({ first_name, last_name, overall_rating, card });

function UnplacedPlayer({ player, teams, team, onClose, reload, place }) {
  const confirm = useConfirm();
  const [draft, setDraft] = useState(() => placeDraft({ player: player.card, jersey_number: player.jersey, position: player.positions?.[0] }));
  const [saved, setSaved] = useState(() => cardOnly(draft));
  const [target, setTarget] = useState(team ?? '');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const dirty = cardOnly(draft) !== saved;
  const run = async (action, work) => {
    const checked = validatePlayer(draft);
    setMessage('');
    if (checked.error) { setError(checked.error); return; }
    setBusy(action);
    setError('');
    try {
      await work(checked.value);
    } catch (failure) {
      setError(failure.message);
    } finally { setBusy(''); }
  };
  const save = (event) => {
    event.preventDefault();
    run('save', async ({ first_name, last_name, overall_rating, attributes }) => {
      await fetchApi(`/admin/players/${player.player_id}/card`, { method: 'PUT',
        body: JSON.stringify({ first_name, last_name, overall_rating, attributes }) });
      setSaved(cardOnly(draft));
      setMessage('Card saved.');
      await reload();
    });
  };
  const placePlayer = () => run('place', async ({ jersey_number, position }) => {
    const chosen = teams.find((item) => item.team_entry_id === target);
    if (!chosen) throw new Error('Choose a team to place this player.');
    if (await confirm({ title: `Place ${player.name} on ${chosen.name}?`, confirmLabel: 'Place on team' })) {
      const result = await place([{ player_id: player.player_id, team_entry_id: target, jersey_number, position }]);
      if (result[0]?.status !== 'placed') throw new Error(result[0]?.message ?? 'Could not place this player.');
      onClose();
    }
  });
  return <EditPanel open title={player.name} onClose={onClose} dirty={dirty} error={error} notice={message}
    footer={<>
      <Button type="submit" form="unplaced-card" disabled={!dirty || busy === 'place'} loading={busy === 'save'}>Save card</Button>
      <Button variant="primary" disabled={!target || dirty || busy === 'save'} loading={busy === 'place'} onClick={placePlayer}>Place on team</Button>
    </>}>
    <CardShowcase light={false} player={previewPlayer(draft, player.card.image_url)} position={draft.position} size={180} />
    <TeamSelect teams={teams} value={target} onChange={setTarget} disabled={Boolean(busy)} label="Team" />
    {player.suggested && <p className="m-0 text-cell text-fg-secondary">Suggested team · {player.suggested.name}</p>}
    <form id="unplaced-card" onSubmit={save}><PlayerFields value={draft} onChange={setDraft} idPrefix="Unplaced player" /></form>
  </EditPanel>;
}

export function TeamingWorkspace({ season }) {
  const endpoint = `/admin/seasons/${season.id}/registration/unplaced`;
  const [params] = useSearchParams();
  const load = useStaleWhileLoading(async () => (await fetchApi(endpoint)).data, [endpoint]);
  const confirm = useConfirm();
  const [active, setActive] = useState(null);
  const [selected, setSelected] = useState([]);
  const [target, setTarget] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const data = load.data;
  const players = data?.players ?? [];
  const teams = data?.teams ?? [];
  const visibleTeams = params.get('under') === '1' ? teams.filter((team) => team.squad_count < data.squad_min) : teams;
  const defaultTeam = teams.find((team) => team.team_entry_id === params.get('team'))?.team_entry_id;
  const ids = selected.filter((id) => players.some((player) => player.player_id === id));
  const pending = ids.length > 0;
  const place = async (placements) => {
    const { data: outcomes } = await fetchApi(`${endpoint}/place`, { method: 'POST', body: JSON.stringify({ placements }) });
    const placed = outcomes.filter((row) => row.status === 'placed');
    if (placed.length) setMessage(`${placed.length} ${placed.length === 1 ? 'player' : 'players'} placed.`);
    await load.reload();
    return outcomes;
  };
  const placeSelected = async () => {
    const team = teams.find((item) => item.team_entry_id === (target ?? defaultTeam));
    if (!team || !(await confirm({ title: `Place ${ids.length} on ${team.name}?`, confirmLabel: 'Place on team' }))) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const results = await place(ids.map((id) => ({ player_id: id, team_entry_id: team.team_entry_id })));
      setSelected(results.filter((row) => row.status !== 'placed').map((row) => row.player_id));
      setError(results.filter((row) => row.status !== 'placed').map((row) => {
        const player = players.find((item) => item.player_id === row.player_id);
        return `${player?.name ?? 'Player'}: ${row.message ?? 'Could not place.'}`;
      }).join(' '));
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  };
  const selectedPlayer = players.find((player) => player.player_id === active);
  return <div className="grid min-w-0 gap-6">
    <PageHeader title="Teaming" meta={data ? `Squads of ${data.squad_min} to ${data.squad_max} · Teaming ${data.teaming_open ? 'open' : 'closed'}` : null} />
    {load.error && <ErrorState problem={load.error} onRetry={load.reload} />}
    {!data && !load.error && <Skeleton shape="row" label="Loading unplaced players" />}
    <Notice>{message}</Notice>
    <Notice tone="bad">{error}</Notice>
    {data && <>
      <Section title="Unplaced">
        <p className="m-0 text-cell text-fg-secondary">Players registered for this season who have no team. Anyone else is added to a team from Teams.</p>
        {players.length === 0 ? <p className="m-0 text-cell text-fg-secondary">Everyone registered for this season has a team.</p>
          : <RowList label="Unplaced players">
            {players.map((player) => <Row key={player.player_id} title={<label className="flex min-h-target items-center gap-3">
              <input type="checkbox" aria-label={`Select ${player.name}`} className="size-5 shrink-0 accent-(--color-accent)"
                checked={ids.includes(player.player_id)} disabled={busy || (ids.length >= 100 && !ids.includes(player.player_id))}
                onChange={() => setSelected((list) => list.includes(player.player_id) ? list.filter((id) => id !== player.player_id) : [...list, player.player_id])} />
              <span className="min-w-0 break-words">{player.name}</span>
            </label>} meta={player.positions?.join(', ')}
            aside={<Button aria-label={`Edit ${player.name}`} onClick={() => { setError(''); setActive(player.player_id); }}>Edit</Button>} />)}
          </RowList>}
        {pending && <div className="sticky bottom-0 flex flex-wrap items-end gap-2 border-t border-rule bg-surface-page py-3">
          <TeamSelect teams={teams} value={target ?? defaultTeam ?? ''} onChange={setTarget} disabled={busy} />
          <Button variant="primary" loading={busy} disabled={!(target ?? defaultTeam)} onClick={placeSelected}>Place {ids.length} selected</Button>
        </div>}
      </Section>
      <Section title={params.get('under') === '1' ? 'Teams under minimum' : 'Team squads'}>
        {visibleTeams.length ? <RowList label="Team squads">{visibleTeams.map((team) => <Row key={team.team_entry_id}
          title={<TeamName team={team} />} aside={`${team.squad_count} / ${data.squad_max}`}
          meta={team.squad_count < data.squad_min ? 'Below minimum' : null} />)}</RowList>
          : <p className="m-0 text-cell text-fg-secondary">No teams here.</p>}
      </Section>
    </>}
    {selectedPlayer && <UnplacedPlayer key={active} player={selectedPlayer} teams={teams} team={defaultTeam}
      onClose={() => setActive(null)} reload={load.reload} place={place} />}
  </div>;
}
