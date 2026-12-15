/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// One player on a team's roster, opened from the roster: the card as it will look, this season's place and the card's
// fields, the portrait, the linked account, and the rarer changes (another team, off the roster, delete) at the foot,
// each asking first. Saving sends the card and the place in one database call, so a refusal changes nothing.
import { Button } from '../../ui/Button';
import { useToast } from '../../ui/Toast';
import { useEffect, useState } from 'react';
import PortraitEditor from '../../players/PortraitEditor';
import { supabase } from '../../../lib/supabase';
import { Field } from '../../ui/Field';
import CardShowcase from '../../players/CardShowcase';
import { secondaryClass } from '../../ui/controls';
import { EditPanel, useConfirm } from '../kit';
import { cn } from '../../../utils/cn';
import PlayerAccountLink from '../PlayerAccountLink';
import { PlayerFields } from './PlayerFields';
import { describeError, placeDraft, playerName, previewPlayer, sendPortrait, validatePlayer } from './players';

const dangerClass = cn(secondaryClass, 'border-danger text-danger hover:bg-surface-row-hover');

export function PlayerPanel({ place, team, otherTeams, linkError, onClose, onChanged }) {
  const confirm = useConfirm();
  const toast = useToast();
  const [draft, setDraft] = useState(() => (place ? placeDraft(place) : null));
  const [state, setState] = useState({ busy: '', error: '', notice: '' });
  const [portrait, setPortrait] = useState(null);
  useEffect(() => () => { if (portrait?.url) URL.revokeObjectURL(portrait.url); }, [portrait?.url]); // { file, url, status: 'uploading' | 'failed' }
  const [moveTo, setMoveTo] = useState('');
  useEffect(() => {
    setDraft(place ? placeDraft(place) : null);
    setState({ busy: '', error: '', notice: '' });
    setMoveTo('');
    setPortrait((old) => { if (old?.url) URL.revokeObjectURL(old.url); return null; });
  }, [place?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!place || !draft) return <EditPanel open={false} title="" onClose={onClose} />;

  const name = playerName(place.player);
  const dirty = JSON.stringify(draft) !== JSON.stringify(placeDraft(place));
  const run = async (busy, work) => {
    setState({ busy, error: '', notice: '' });
    try { await work(); } catch (failure) { setState({ busy: '', error: failure.message, notice: '' }); }
  };
  const done = (notice) => setState({ busy: '', error: '', notice });
  const refuse = (error) => { throw new Error(describeError(error)); };

  const save = (event) => {
    event.preventDefault();
    const checked = validatePlayer(draft);
    if (checked.error) { setState({ busy: '', error: checked.error, notice: '' }); return; }
    const v = checked.value;
    run('save', async () => {
      const { error } = await supabase.rpc('update_rostered_player', {
        p_membership_id: place.id, p_first_name: v.first_name, p_last_name: v.last_name, p_overall_rating: v.overall_rating,
        p_attributes: v.attributes, p_jersey_number: v.jersey_number, p_position: v.position,
      });
      if (error) refuse(error);
      await onChanged();
      done(`${v.first_name} saved.`);
    });
  };

  const upload = (file) => {
    if (!file) return;
    const url = portrait?.file === file ? portrait.url : URL.createObjectURL(file);
    setPortrait({ file, url, status: 'uploading' });
    run('portrait', async () => {
      const { problem, imageUrl } = await sendPortrait(file, place.id, place.player_id, portrait?.file === file ? portrait.uploadedUrl : undefined);
      if (problem) {
        setPortrait({ file, url, status: 'failed', uploadedUrl: imageUrl });
        throw new Error(imageUrl ? `The portrait uploaded, but the card did not save: ${problem}.` : `The portrait did not save: ${problem}. Try again.`);
      }
      await onChanged();
      setPortrait({ file, url });
      done('Portrait saved.');
    });
  };

  const move = () => run('move', async () => {
    const target = otherTeams.find((t) => t.id === moveTo);
    if (!target) throw new Error('Choose the team to move the player to.');
    if (!(await confirm({ title: `Move ${name} to ${target.name}?`, confirmLabel: 'Move' }))) { done(''); return; }
    const { data, error } = await supabase.from('roster_memberships').update({ team_entry_id: target.id }).eq('id', place.id).select('id');
    if (error || !data?.length) refuse(error || { code: '42501' });
    await onChanged();
    onClose();
    toast(`${name} moved to ${target.name}.`);
  });

  const remove = () => run('remove', async () => {
    if (!(await confirm({ title: `Take ${name} off ${team.name}?`, body: 'The player and their card are kept and can join another team.', confirmLabel: 'Take off', danger: true }))) { done(''); return; }
    const { data, error } = await supabase.from('roster_memberships').delete().eq('id', place.id).select('id');
    if (error || !data?.length) refuse(error || { code: '42501' });
    await onChanged();
    onClose();
    toast(`${name} taken off the roster.`);
  });

  const destroy = () => run('delete', async () => {
    if (!(await confirm({ title: `Delete ${name} for good?`, body: 'Only a player with no other season and no match history can be deleted.', confirmLabel: 'Delete', danger: true }))) { done(''); return; }
    const { error } = await supabase.rpc('delete_unplayed_player', { p_player_id: place.player_id });
    if (error) refuse(error);
    await onChanged();
    onClose();
    toast(`${name} deleted.`);
  });

  const busy = Boolean(state.busy);
  return (
    <EditPanel id="player" open title={name} onClose={onClose} dirty={dirty} error={state.error} notice={state.notice}
      footer={<Button variant="primary" type="submit" form="player-form" loading={state.busy === 'save'} disabled={!dirty || (busy && state.busy !== 'save')}>Save</Button>}>
      <div className="grid justify-items-start gap-3">
        <CardShowcase light={false} player={previewPlayer(draft, place.player?.image_url)} portrait={portrait ?? undefined} />
        <div className="flex flex-wrap items-center gap-3">
          <PortraitEditor currentUrl={portrait?.url || place.player?.image_url} playerId={place.player_id}
            card={{ player: previewPlayer(draft, place.player?.image_url) }}
            text={state.busy === 'portrait' ? 'Uploading…' : 'Choose portrait'} disabled={busy} onUse={upload} />
          {portrait?.status === 'failed' && (
            <button type="button" onClick={() => upload(portrait.file)} className={secondaryClass}>Retry portrait upload</button>
          )}
        </div>
      </div>

      <form id="player-form" noValidate onSubmit={save}>
        <PlayerFields value={draft} onChange={setDraft} idPrefix="Edit" />
      </form>

      {place.player && (
        <div className="border-t border-rule pt-5">
          <PlayerAccountLink key={place.player_id} player={place.player} status={place.link} statusError={linkError} onChanged={onChanged} />
        </div>
      )}

      <div className="grid gap-4 border-t border-rule pt-5">
        {otherTeams.length > 0 && (
          <div className="flex flex-wrap items-end gap-3">
            <Field className="min-w-0 flex-1" label="Move to" value={moveTo} onChange={(e) => setMoveTo(e.target.value)}
              options={[{ value: '', label: 'Another team' }, ...otherTeams.map((t) => ({ value: t.id, label: t.name }))]} />
            <button type="button" onClick={move} disabled={busy || !moveTo} className={secondaryClass}>Move</button>
          </div>
        )}
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={remove} disabled={busy} className={dangerClass}>Take off the roster</button>
          <button type="button" onClick={destroy} disabled={busy} className={dangerClass}>Delete player</button>
        </div>
      </div>
    </EditPanel>
  );
}
