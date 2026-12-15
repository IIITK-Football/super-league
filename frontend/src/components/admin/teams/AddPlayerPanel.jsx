/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// Putting a player on a team's roster. First the player is looked for by name (every word must match), since most
// players already exist from another season or division; each result says where they last played. Only a player
// linked to an account can join. When the player is new, they start from a verified account: an account that already
// has a player, or that a legacy player waits for (the same email), is offered as that player instead of a duplicate.
import { Button } from '../../ui/Button';
import { useEffect, useState } from 'react';
import { Search, UserPlus } from 'lucide-react';
import { supabase } from '../../../lib/supabase';
import { useLatestSearch } from '../../../hooks/useLatestSearch';
import PortraitEditor from '../../players/PortraitEditor';
import CardShowcase from '../../players/CardShowcase';
import { Skeleton } from '../../ui/states';
import { fieldClass, fieldLabelClass, primaryClass, secondaryClass } from '../../ui/controls';
import { EditPanel } from '../kit';
import AccountPicker from '../AccountPicker';
import { PlayerFields } from './PlayerFields';
import { blankPlayer, describeError, previewPlayer, sendPortrait, validatePlayer } from './players';

function FindPlayer({ season, team, busy, onAdd, onNew }) {
  const [text, setText] = useState('');
  const search = useLatestSearch(async (query) => {
    const found = await supabase.rpc('search_players', { p_query: query, p_season_id: season.id, p_limit: 20 });
    if (found.error || !found.data?.length) return found;
    // Only players linked to an account can join a roster: mark the others.
    const { data: links, error } = await supabase.rpc('player_link_status', { p_player_ids: found.data.map((p) => p.player_id) });
    if (error) return { data: null, error };
    const linked = new Map((links || []).map((l) => [l.player_id, l.linked]));
    return { data: found.data.map((p) => ({ ...p, linked: linked.get(p.player_id) === true })), error: null };
  }, text, { minLength: 2, deps: [season.id] });

  return (
    <div className="grid gap-4">
      <label role="search" className={`grid gap-2 ${fieldLabelClass}`}>Find a player
        <span className="relative block">
          <Search aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-fg-secondary" />
          <input type="search" aria-label="Search players" value={text} onChange={(e) => setText(e.target.value)} placeholder="First or last name" className={`${fieldClass} pl-11`} />
        </span>
      </label>
      <p aria-live="polite" className="m-0 text-note text-fg-secondary empty:hidden">
        {search.status === 'idle' && text.trim() && 'Type at least two letters of the name.'}
        {search.status === 'ready' && !search.results.length && `No player matches “${text.trim()}”.`}
        {search.status === 'ready' && search.results.length === 20 && 'The first 20 shown: add more of the name to narrow.'}
      </p>
      {search.status === 'loading' && <Skeleton shape="row" count={2} label="Searching players" />}
      {search.status === 'error' && (
        <p role="alert" className="m-0 flex flex-wrap items-center gap-3 text-cell text-danger">The player search failed ({search.error}).
          <button type="button" onClick={search.retry} className={secondaryClass}>Try again</button></p>
      )}
      {search.status === 'ready' && search.results.length > 0 && (
        <ul aria-label="Matching players" className="m-0 grid list-none border-t border-rule p-0">
          {search.results.map((p) => {
            const name = `${p.first_name} ${p.last_name}`.trim();
            const latest = p.last_team ? `${p.last_team} · ${p.last_season} (${p.last_division})${p.last_jersey != null ? ` · #${p.last_jersey}` : ''}` : 'Not on a roster yet';
            return (
              <li key={p.player_id} className="flex min-h-[56px] items-center justify-between gap-3 border-b border-rule py-2">
                <span className="min-w-0">
                  <span className="block font-semibold text-fg">{name} <span className="font-normal text-fg-secondary">· OVR {p.overall_rating ?? '—'}</span></span>
                  <span className="block text-note text-fg-secondary">{[latest, p.in_season ? 'Already in this season' : !p.linked && 'No account linked yet'].filter(Boolean).join(' · ')}</span>
                </span>
                {!p.in_season && p.linked && <button type="button" disabled={busy} onClick={() => onAdd(p)} aria-label={`Add ${name} to ${team.name}`} className={secondaryClass}>Add</button>}
              </li>
            );
          })}
        </ul>
      )}
      <button type="button" onClick={onNew} className={`${secondaryClass} justify-self-start`}><UserPlus aria-hidden="true" className="size-4" /> New player</button>
    </div>
  );
}

export function AddPlayerPanel({ open, season, team, onClose, onChanged }) {
  const [mode, setMode] = useState('find');
  const [account, setAccount] = useState(null);
  const [draft, setDraft] = useState(blankPlayer);
  const [picture, setPicture] = useState(null); // { file, url, status: 'local' | 'failed', playerId, membershipId, name }
  const [editingPortrait, setEditingPortrait] = useState(false);
  useEffect(() => () => { if (picture?.url) URL.revokeObjectURL(picture.url); }, [picture?.url]);
  const [state, setState] = useState({ busy: false, error: '', notice: '' });
  useEffect(() => {
    if (!open) return;
    setMode('find'); setAccount(null); setDraft(blankPlayer()); setState({ busy: false, error: '', notice: '' });
    setPicture((old) => { if (old?.url) URL.revokeObjectURL(old.url); return null; });
  }, [open]);

  const run = async (work) => {
    setState({ busy: true, error: '', notice: '' });
    try { const notice = await work(); setState({ busy: false, error: '', notice: notice || '' }); }
    catch (failure) { setState({ busy: false, error: failure.message, notice: '' }); }
  };
  const refuse = (error) => { throw new Error(describeError(error)); };

  const addExisting = (player) => run(async () => {
    const { error } = await supabase.rpc('add_player_to_roster', { p_player: player.player_id, p_team_entry_id: team.id });
    if (error) refuse(error);
    await onChanged();
    return `${player.first_name} ${player.last_name} added to ${team.name}.`;
  });

  // The account already has a player (or a legacy player waits for it): put that player on this team instead.
  const addAccountPlayer = () => run(async () => {
    const waiting = !account.linked_player_id && account.key_player_id;
    const playerId = account.linked_player_id || account.key_player_id;
    const name = account.linked_player_name || account.key_player_name;
    if (waiting) {
      const { error } = await supabase.rpc('link_player_account', { p_player: playerId, p_user: account.user_id });
      if (error) refuse(error);
    }
    const { error } = await supabase.rpc('add_player_to_roster', { p_player: playerId, p_team_entry_id: team.id });
    if (error) refuse(error);
    setAccount(null); setMode('find');
    await onChanged();
    return `${name} ${waiting ? `is linked to ${account.email} and ` : ''}added to ${team.name}.`;
  });

  const uploadPicture = async (pending) => {
    if (!pending.membershipId) {
      const { data } = await supabase.from('roster_memberships').select('id').eq('player_id', pending.playerId).eq('season_id', season.id).maybeSingle();
      if (!data?.id) throw new Error('The player was added, but their roster place could not be loaded. Retry the portrait.');
      pending = { ...pending, membershipId: data.id };
    }
    const { problem, imageUrl } = await sendPortrait(pending.file, pending.membershipId, pending.playerId, pending.uploadedUrl);
    if (problem) { setPicture({ ...pending, status: 'failed', uploadedUrl: imageUrl }); throw new Error(`${pending.name} was added to ${team.name}, but the portrait did not save: ${problem}. Retry the portrait.`); }
    URL.revokeObjectURL(pending.url);
    setPicture(null);
    await onChanged();
    return `${pending.name} added to ${team.name} with their portrait.`;
  };

  const create = (event) => {
    event.preventDefault();
    if (editingPortrait || state.busy) return;
    const checked = validatePlayer(draft);
    if (checked.error) { setState({ busy: false, error: checked.error, notice: '' }); return; }
    const v = checked.value;
    const name = `${v.first_name} ${v.last_name}`.trim();
    run(async () => {
      const { data: playerId, error } = await supabase.rpc('create_player_for_account', {
        p_user: account.user_id, p_team_entry_id: team.id, p_first_name: v.first_name, p_last_name: v.last_name, p_jersey_number: v.jersey_number,
        p_position: v.position, p_overall_rating: v.overall_rating, p_attributes: v.attributes, p_image_url: null,
      });
      if (error) refuse(error);
      const email = account.email;
      setDraft(blankPlayer()); setAccount(null); setMode('find');
      await onChanged();
      if (!picture?.file || !playerId) return `${name} added to ${team.name}, linked to ${email}.`;
      const { data: placeRow } = await supabase.from('roster_memberships').select('id').eq('player_id', playerId).eq('season_id', season.id).maybeSingle();
      const pending = { ...picture, playerId, membershipId: placeRow?.id, name };
      if (!placeRow?.id) { setPicture({ ...pending, status: 'failed' }); throw new Error(`${name} was added, but the portrait could not be attached yet. Retry the portrait.`); }
      return uploadPicture(pending);
    });
  };

  const hasPlayer = account && (account.linked_player_id || account.key_player_id);
  const creating = mode === 'new' && account && !hasPlayer;
  return (
    <EditPanel id="add-player" open={open} title={mode === 'find' ? `Add a player to ${team.name}` : 'New player'} onClose={onClose}
      error={state.error} notice={state.notice}
      footer={creating ? <Button variant="primary" type="submit" form="new-player-form" loading={state.busy} disabled={editingPortrait}>Create player</Button> : null}>
      {picture?.status === 'failed' && (
        <div role="group" aria-label="New player portrait" className="flex flex-wrap items-center gap-3 text-cell text-danger">
          The portrait for {picture.name} is not saved.
          <button type="button" disabled={state.busy} onClick={() => run(() => uploadPicture(picture))} className={secondaryClass}>Retry portrait upload</button>
          <button type="button" onClick={() => setPicture(null)} className={secondaryClass}>Discard picture</button>
        </div>
      )}
      {mode === 'find' && <FindPlayer season={season} team={team} busy={state.busy} onAdd={addExisting} onNew={() => { setMode('new'); setState({ busy: false, error: '', notice: '' }); }} />}
      {mode === 'new' && (
        <div className="grid gap-5">
          <button type="button" onClick={() => setMode('find')} className={`${secondaryClass} justify-self-start`}>Find a player instead</button>
          {!account
            ? <AccountPicker label="Their verified account" idPrefix="New player" onPick={(a) => { setAccount(a); setState({ busy: false, error: '', notice: '' }); }}
              pickLabel={(a) => (a.linked_player_id || a.key_player_id ? 'Use their player' : 'Choose')} />
            : <p className="m-0 flex flex-wrap items-center gap-3 text-cell text-fg">Account <span className="font-semibold">{account.email}</span>
              <button type="button" onClick={() => setAccount(null)} className={secondaryClass}>Change</button></p>}
          {hasPlayer && (
            <div role="group" aria-label="Existing player for this account" className="grid gap-3">
              <p className="m-0 text-cell text-fg-secondary">{account.linked_player_id
                ? `This account already has a player: ${account.linked_player_name}${account.linked_player_place ? ` (${account.linked_player_place})` : ''}.`
                : `${account.key_player_name}${account.key_player_place ? ` (${account.key_player_place})` : ''} is waiting for this account (the same email).`}</p>
              <button type="button" onClick={addAccountPlayer} disabled={state.busy} className={`${primaryClass} justify-self-start`}>
                {account.linked_player_id ? `Add ${account.linked_player_name} to ${team.name}` : `Link ${account.key_player_name} and add to ${team.name}`}
              </button>
            </div>
          )}
          {creating && (
            <form id="new-player-form" noValidate aria-label="New player" onSubmit={create} className="grid gap-5">
              <div className="grid justify-items-start gap-3">
                <CardShowcase light={false} player={previewPlayer(draft, null)} portrait={picture?.status === 'local' ? picture : undefined} />
                <div className="flex flex-wrap items-center gap-3">
                  <PortraitEditor currentUrl={picture?.status === 'local' ? picture.url : null} card={{ player: previewPlayer(draft, null) }} label="New portrait file"
                    text={picture?.status === 'local' ? 'Change portrait' : 'Choose portrait'}
                    disabled={state.busy} onEditingChange={setEditingPortrait}
                    onUse={(file) => setPicture({ file, url: URL.createObjectURL(file), status: 'local' })} />
                  {picture?.status === 'local' && <button type="button" onClick={() => setPicture(null)} className={secondaryClass}>Remove portrait</button>}
                </div>
              </div>
              <PlayerFields value={draft} onChange={setDraft} idPrefix="New" />
            </form>
          )}
        </div>
      )}
    </EditPanel>
  );
}
