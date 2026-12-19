/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// Teams, for the season chosen in the bar. The list shows every team with its squad size and captain; a team opens its
// own page (/teams/<entry>) with its captain and roster, and every change opens in the panel. Another season swaps
// the list in place; on a team's page it moves to the same team in that season, or back to the list.
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useToast } from '../../ui/Toast';
import { ChevronLeft, Plus } from 'lucide-react';
import { supabase } from '../../../lib/supabase';
import { Crest } from '../../ui/Crest';
import { Menu } from '../../ui/Menu';
import { Skeleton } from '../../ui/states';
import { staleClass, useStaleWhileLoading } from '../../ui/useStaleWhileLoading';
import { fieldClass, fieldLabelClass, primaryClass, quietClass, secondaryClass } from '../../ui/controls';
import { cn } from '../../../utils/cn';
import { Badge, EditPanel, Notice, PageHeader, Row, Section, ShortList, useConfirm } from '../kit';
import { useDashboardScope } from '../kit/scope';
import { AddPlayerPanel } from './AddPlayerPanel';
import { CaptainPanel } from './CaptainPanel';
import { PlayerPanel } from './PlayerPanel';
import PortraitReview from './PortraitReview';
import { describeError, loadRoster, playerName } from './players';
import { loadOtherTeams, loadSeasonTeams } from './teamsData';

const squadNote = (players, squad) => {
  const count = `${players} ${players === 1 ? 'player' : 'players'}`;
  if (!squad) return count;
  if (players < squad.squad_min) return `${count}, below ${squad.squad_min}`;
  if (players > squad.squad_max) return `${count}, above ${squad.squad_max}`;
  return count;
};

function AddTeamPanel({ open, season, divisionSeasons, entries, onClose, onChanged }) {
  const [others, setOthers] = useState(null);
  const [pick, setPick] = useState('');
  const [name, setName] = useState('');
  const [state, setState] = useState({ busy: false, error: '', notice: '' });
  useEffect(() => {
    if (!open) return;
    setPick(''); setName(''); setState({ busy: false, error: '', notice: '' }); setOthers(null);
    loadOtherTeams(divisionSeasons.map((s) => s.id), entries).then(setOthers, (failure) => { setOthers([]); setState((s) => ({ ...s, error: failure.message })); });
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const run = async (work) => {
    setState({ busy: true, error: '', notice: '' });
    const { error, notice } = await work();
    if (error) { setState({ busy: false, error: describeError(error), notice: '' }); return; }
    await onChanged();
    setState({ busy: false, error: '', notice });
  };
  const addExisting = () => {
    const team = others?.find((t) => t.id === pick);
    if (!team) { setState({ busy: false, error: 'Choose a team to add.', notice: '' }); return; }
    run(async () => {
      const { error } = await supabase.from('team_entries').insert({ team_id: team.id, season_id: season.id });
      if (!error) { setOthers((list) => list.filter((t) => t.id !== team.id)); setPick(''); }
      return { error, notice: `${team.name} added to ${season.name}.` };
    });
  };
  const create = (event) => {
    event.preventDefault();
    const clean = name.trim();
    if (clean.length < 2 || clean.length > 60) { setState({ busy: false, error: 'A team name needs 2 to 60 characters.', notice: '' }); return; }
    // One step in the database: the team and its place in the season are created together, or neither is.
    run(async () => {
      const { error } = await supabase.rpc('create_team_in_season', { p_season_id: season.id, p_name: clean });
      if (!error) setName('');
      return { error, notice: `${clean} created and added to ${season.name}.` };
    });
  };
  return (
    <EditPanel id="add-team" open={open} title={`Add a team to ${season.name}`} onClose={onClose} error={state.error} notice={state.notice}>
      <section className="grid gap-3">
        <h3 className={`m-0 ${fieldLabelClass}`}>A team from another season</h3>
        {!others ? <Skeleton shape="field" label="Loading the division's teams" />
          : !others.length ? <p className="m-0 text-cell text-fg-secondary">Every team of this division is already in the season.</p>
            : (
              <div className="flex flex-wrap items-end gap-3">
                <Menu label="Existing team" value={pick} onChange={setPick} placeholder="Choose a team"
                  options={others.map((t) => ({ value: t.id, label: t.name }))} />
                <button type="button" onClick={addExisting} disabled={state.busy || !pick} className={secondaryClass}>Add</button>
              </div>
            )}
      </section>
      <form onSubmit={create} noValidate className="grid gap-3 border-t border-rule pt-5">
        <label className={`grid gap-2 ${fieldLabelClass}`}>A new team
          <input aria-label="New team name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Team name" className={fieldClass} />
        </label>
        <button type="submit" disabled={state.busy} className={`${primaryClass} justify-self-start`}>Create team</button>
      </form>
    </EditPanel>
  );
}

function TeamList({ load }) {
  const scope = useDashboardScope();
  const { season } = scope;
  const [adding, setAdding] = useState(false);
  const data = load.data;
  return (
    <div className="grid grid-cols-1 gap-8">
      <PageHeader title="Teams" meta={data ? `${data.entries.length} ${data.entries.length === 1 ? 'team' : 'teams'}${data.squad ? ` · squads of ${data.squad.squad_min} to ${data.squad.squad_max}` : ''}` : scope.division.name}
        action={<>
          <Link to={scope.seasonPath('teams', 'portraits')} className={secondaryClass}>Review portraits</Link>
          <button type="button" onClick={() => setAdding(true)} className={primaryClass}><Plus aria-hidden="true" className="size-4" /> Add team</button>
        </>} />
      {load.error && !data ? <Notice tone="bad">{load.error}</Notice>
        : !data ? <Skeleton shape="row" count={6} label="Loading teams" />
          : (
            <div className={staleClass(load.refreshing)}>
              <ShortList label="Teams" items={data.entries} limit={20} searchFrom={20} searchLabel="Find a team"
                matches={(e, text) => e.name.toLowerCase().includes(text) || (e.captain?.label ?? '').toLowerCase().includes(text)}
                empty="No teams in this season yet. Add one to start its roster."
                render={(e) => (
                  <Row key={e.id} to={scope.seasonPath('teams', e.id)}
                    title={<span className="flex min-w-0 items-center gap-3"><Crest name={e.name} logoUrl={e.team.logo_url} size={32} /><span className="min-w-0 break-words">{e.name}</span></span>}
                    meta={<span className="block pl-11">{e.captain ? `Captain ${e.captain.label}` : 'No captain'}</span>}
                    aside={<span className={cn('tabular-nums', data.squad && (e.players < data.squad.squad_min || e.players > data.squad.squad_max) && 'text-accent')}>{squadNote(e.players, data.squad)}</span>} />
                )} />
            </div>
          )}
      <AddTeamPanel open={adding} season={season} divisionSeasons={scope.seasons} entries={data?.entries ?? []} onClose={() => setAdding(false)} onChanged={load.reload} />
    </div>
  );
}

function TeamPage({ entryId, load }) {
  const scope = useDashboardScope();
  const navigate = useNavigate();
  const { season } = scope;
  const entry = load.data?.entries.find((e) => e.id === entryId);
  const roster = useStaleWhileLoading(() => loadRoster(entryId), [entryId]);
  const [openPlace, setOpenPlace] = useState(null);
  const [adding, setAdding] = useState(false);
  const [captaining, setCaptaining] = useState(false);
  const confirm = useConfirm();
  const toast = useToast();
  const [removal, setRemoval] = useState({ busy: false, error: '' });
  // What would block or follow a delete: the fixtures the team has, and what goes with it.
  const check = useStaleWhileLoading(async () => {
    const { data, error } = await supabase.rpc('team_entry_delete_check', { p_entry: entryId });
    if (error) throw new Error(describeError(error));
    return data;
  }, [entryId]);

  // Another season: the same team in that season, or the list when it did not play in it.
  const elsewhere = load.data && !entry;
  useEffect(() => {
    if (!elsewhere) return;
    let gone = false;
    supabase.from('team_entries').select('team_id').eq('id', entryId).maybeSingle().then(async ({ data: was }) => {
      const { data: same } = was ? await supabase.from('team_entries').select('id').eq('team_id', was.team_id).eq('season_id', season.id).maybeSingle() : { data: null };
      if (!gone) navigate(scope.seasonPath('teams', same?.id), { replace: true });
    });
    return () => { gone = true; };
  }, [elsewhere, entryId, season.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const places = roster.data?.places ?? [];
  const place = places.find((p) => p.id === openPlace) ?? null;
  const otherTeams = useMemo(() => (load.data?.entries ?? []).filter((e) => e.id !== entryId).map((e) => ({ id: e.id, name: e.name })), [load.data, entryId]);
  const changed = async () => { await Promise.all([roster.reload(), load.reload()]); };

  const deleteTeam = async () => {
    const info = check.data;
    const rm = info?.removes ?? {};
    const parts = [`${rm.roster_places ?? 0} roster ${rm.roster_places === 1 ? 'place' : 'places'}`, rm.captain_assignments ? 'its captain' : null,
      rm.captain_requests ? `${rm.captain_requests} captain ${rm.captain_requests === 1 ? 'request' : 'requests'}` : null,
      rm.offers ? `${rm.offers} ${rm.offers === 1 ? 'offer' : 'offers'}` : null, rm.join_links ? `${rm.join_links} join ${rm.join_links === 1 ? 'link' : 'links'}` : null,
      rm.group_places ? 'its place in a group' : null].filter(Boolean);
    const answer = await confirm({
      title: `Delete ${entry.name}?`,
      body: `This removes the team from ${season.name} with ${parts.join(', ')}. Its players go back to not on a team; their accounts and cards are untouched. This cannot be undone.`,
      confirmLabel: 'Delete team', danger: true,
      fields: [{ key: 'name', label: `Type "${entry.name}" to confirm`, equals: entry.name }],
    });
    if (!answer) return;
    setRemoval({ busy: true, error: '' });
    const { error } = await supabase.rpc('delete_team_entry', { p_entry: entryId });
    if (error) { setRemoval({ busy: false, error: describeError(error) }); check.reload(); return; }
    toast(`${entry.name} deleted.`);
    await load.reload();
    navigate(scope.seasonPath('teams'), { replace: true });
  };

  if (!load.data) return load.error ? <Notice tone="bad">{load.error}</Notice> : <Skeleton shape="row" count={6} label="Loading the team" />;
  if (!entry) return <Skeleton shape="row" count={6} label="Loading the team" />;
  const squad = load.data.squad;
  return (
    <div className="grid grid-cols-1 gap-8">
      <div className="grid gap-2">
        <Link to={scope.seasonPath('teams')} className={cn(quietClass, 'justify-self-start gap-1')}><ChevronLeft aria-hidden="true" className="size-4" /> Teams</Link>
        <PageHeader title={entry.name} meta={squadNote(entry.players, squad)}
          action={<>
            <Link to={`${scope.seasonPath('teaming')}?team=${entry.id}`} className={secondaryClass}>Place on team</Link>
            <button type="button" onClick={() => setAdding(true)} className={primaryClass}><Plus aria-hidden="true" className="size-4" /> Add player</button>
          </>} />
      </div>

      <Section title="Captain">
        <ul className="m-0 grid list-none border-t border-rule p-0">
          <Row title={entry.captain ? entry.captain.label : 'No captain'} aside={entry.captain ? null : <Badge tone="plain">Needed</Badge>}
            label={entry.captain ? `Captain: ${entry.captain.label}` : 'No captain: assign one'} onOpen={() => setCaptaining(true)} />
        </ul>
        <Link to={`/captain/${entry.id}/squad`} className={cn(secondaryClass, 'justify-self-start')}>
          Open captain workspace
        </Link>
      </Section>

      <Section title="Roster" className={staleClass(roster.refreshing)}>
        {roster.error && !roster.data ? <Notice tone="bad">{roster.error}</Notice>
          : !roster.data ? <Skeleton shape="row" count={5} label="Loading players" />
            : (
              <ShortList label={`Roster of ${entry.name}`} items={places} limit={30}
                empty="No players yet. Add one from another season, or a new player with their account."
                render={(p) => (
                  <Row key={p.id} onOpen={() => setOpenPlace(p.id)} label={`Open ${playerName(p.player)}`}
                    title={<span className="flex min-w-0 items-baseline gap-3"><span className="w-6 shrink-0 text-right tabular-nums text-fg-secondary">{p.jersey_number ?? '–'}</span><span className="min-w-0 break-words">{playerName(p.player)}</span></span>}
                    meta={<span className="block pl-9">{[p.position || 'No position', p.player?.overall_rating != null && `OVR ${p.player.overall_rating}`, p.link && !p.link.linked && 'No account'].filter(Boolean).join(' · ')}</span>} />
                )} />
            )}
        {roster.data?.linkError && <Notice tone="bad">{`Account links could not be loaded: ${roster.data.linkError}`}</Notice>}
      </Section>

      <Section title="Delete team">
        {removal.error && <Notice tone="bad">{removal.error}</Notice>}
        {check.error && !check.data ? <Notice tone="bad">{check.error}</Notice>
          : !check.data ? <Skeleton shape="row" count={1} label="Checking whether the team can be deleted" />
            : check.data.blocked ? (
              <div className="grid gap-3">
                <p className="m-0 text-cell text-fg-secondary">{`${entry.name} has fixtures, so it cannot be deleted. Remove or reassign them first.`}</p>
                <ul aria-label="Fixtures of this team" className="m-0 grid list-none gap-1 p-0 text-cell">
                  {check.data.fixtures.map((f) => <li key={f.id}>{`${f.home} v ${f.away}`}<span className="text-fg-secondary">{` · ${f.status}${f.date ? ` · ${new Date(f.date).toLocaleDateString()}` : ''}`}</span></li>)}
                </ul>
                <button type="button" disabled className={cn(secondaryClass, 'justify-self-start')}>Delete team</button>
              </div>
            ) : (
              <div className="grid gap-3">
                <p className="m-0 text-cell text-fg-secondary">Only a team with no fixtures can be deleted. Its players go back to not on a team.</p>
                <button type="button" onClick={deleteTeam} disabled={removal.busy} className={cn(secondaryClass, 'justify-self-start border-danger text-danger hover:bg-surface-row-hover')}>Delete team</button>
              </div>
            )}
      </Section>

      <PlayerPanel place={place} team={entry} otherTeams={otherTeams} linkError={roster.data?.linkError} onClose={() => setOpenPlace(null)} onChanged={changed} />
      <AddPlayerPanel open={adding} season={season} team={entry} onClose={() => setAdding(false)} onChanged={changed} />
      <CaptainPanel open={captaining} team={entry} captain={entry.captain} onClose={() => setCaptaining(false)} onChanged={changed} />
    </div>
  );
}

export default function TeamsWorkspace() {
  const scope = useDashboardScope();
  const load = useStaleWhileLoading(() => loadSeasonTeams(scope.season.id), [scope.season.id]);
  const entryId = scope.where.sub;
  if (entryId === 'portraits') return <PortraitReview key={scope.season.id} seasonId={scope.season.id} backHref={scope.seasonPath('teams')} />;
  return entryId ? <TeamPage key={entryId} entryId={entryId} load={load} /> : <TeamList load={load} />;
}

