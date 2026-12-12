/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The squad as cards. A card opens the player in a sheet: their card shown large, and the fields a captain may change
// (position, jersey, rating, six stats, foot, play style, portrait). Names and accounts are not here: only a dictator
// changes who a player is. A completed season shows the same, read only.
import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { API_BASE_URL } from '../../lib/api';
import { CARD_STATS, FEET } from '../../lib/playerCard';
import { PLAY_STYLES } from '../../data/playStyles';
import { POSITIONS, attributesForSave, fromMember, isChanged, loadRoster } from '../../lib/captainRoster';
import { rosterPlayerRpcArgs } from '../../lib/rosterPlayerUpdate';
import { Button, Choices, Field } from '../ui';
import { PlayerLink } from '../ui/EntityLink';
import { StatField } from '../ui/StatField';
import { EmptyState, ErrorState, Skeleton } from '../ui/states';
import { EditPanel, PageHeader, Section } from '../admin/kit';
import FutCard from '../players/FutCard';
import CardShowcase from '../players/CardShowcase';
import { teamNote, useCaptainScope } from './scope';

const asCard = (player) => {
  const [first = '', ...rest] = (player.fullName || '').split(' ');
  return { first_name: first, last_name: rest.join(' '), overall_rating: player.overallRating === '' ? null : Number(player.overallRating),
    image_url: player.imageUrl, attributes: attributesForSave(player).value ?? player.attributes };
};

async function checkPortrait(file) {
  if (!file.type.includes('png') && !file.name.toLowerCase().endsWith('.png')) throw new Error('The portrait must be a PNG file.');
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.src = url;
  await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = () => reject(new Error('That image could not be opened.')); });
  URL.revokeObjectURL(url);
  if (image.width !== 500 || image.height !== 500) throw new Error(`The portrait must be exactly 500 × 500 pixels; this one is ${image.width} × ${image.height}.`);
  return null;
}

function PlayerSheet({ player, readOnly, onClose, onSaved }) {
  const [draft, setDraft] = useState(player);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const set = (patch) => { setDraft((d) => ({ ...d, ...patch })); setNotice(''); };
  const dirty = isChanged(draft);

  const upload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy('portrait'); setError('');
    try {
      await checkPortrait(file);
      const form = new FormData();
      form.append('membership_id', draft.id);
      form.append('image', file, 'portrait.png');
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch(`${API_BASE_URL}/admin/player-image`, { method: 'POST', credentials: 'include', headers: { Authorization: `Bearer ${session?.access_token}` }, body: form });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message || result.error || 'The portrait was refused.');
      set({ imageUrl: result.imageUrl });
    } catch (failure) {
      setError(`The portrait did not upload: ${String(failure.message).replace(/\.$/, '')}. Nothing was changed.`);
    } finally { setBusy(''); }
  };

  const save = async (event) => {
    event.preventDefault();
    const rating = Number(draft.overallRating);
    if (draft.overallRating !== '' && (!Number.isInteger(rating) || rating < 1 || rating > 99)) { setError('The overall rating is from 1 to 99, or leave it empty.'); return; }
    const attributes = attributesForSave(draft);
    if (attributes.error) { setError(attributes.error); return; }
    setBusy('save'); setError('');
    // The database decides who may change what; there is deliberately no direct-update fallback.
    const { error: failure } = await supabase.rpc('captain_update_roster_player', rosterPlayerRpcArgs(draft, attributes.value));
    setBusy('');
    if (failure) { setError(`${draft.fullName} was not saved: ${String(failure.message || 'the change was refused').replace(/\.$/, '')}.`); return; }
    const saved = fromMember({ id: draft.id, player_id: draft.playerId, name: draft.fullName, position: draft.position, jersey_number: draft.jerseyNumber, image_url: draft.imageUrl,
      overall_rating: draft.overallRating === '' ? null : Number(draft.overallRating), attributes: attributes.value });
    setDraft(saved);
    setNotice(`${draft.fullName} is saved.`);
    onSaved(saved);
  };

  return (
    <EditPanel open id="squad-player" title={draft.fullName} onClose={onClose} dirty={dirty} error={error} notice={notice}
      footer={readOnly ? undefined : <Button variant="primary" type="submit" form="squad-player-form" loading={busy === 'save'} disabled={!dirty || busy === 'portrait'}>Save</Button>}>
      <div className="grid justify-items-center gap-3">
        <CardShowcase light={false} size={180} player={asCard(draft)} position={draft.position || undefined} jersey={draft.jerseyNumber === '' ? undefined : draft.jerseyNumber} />
        {!readOnly && (
          <label className="display inline-flex min-h-target cursor-pointer items-center rounded-pill border border-rule px-5 text-pill text-fg hover:bg-surface-row-hover">
            {busy === 'portrait' ? 'Uploading…' : draft.imageUrl ? 'Change portrait' : 'Add portrait'}
            <input type="file" accept="image/png" className="sr-only" aria-label="Portrait file" disabled={Boolean(busy)} onChange={upload} />
          </label>
        )}
        <p className="m-0 text-note text-fg-secondary">500 × 500 PNG, shoulders up.</p>
      </div>
      <form id="squad-player-form" onSubmit={save} className="grid gap-5">
        <fieldset disabled={readOnly || Boolean(busy)} className="m-0 grid min-w-0 gap-5 border-0 p-0">
          <div className="grid grid-cols-2 gap-4">
            <Field label="Position" value={draft.position} onChange={(e) => set({ position: e.target.value })}
              options={[{ value: '', label: 'Not set' }, ...POSITIONS.map((p) => ({ value: p, label: p }))]} />
            <StatField label="Jersey" min={0} value={draft.jerseyNumber} onChange={(v) => set({ jerseyNumber: v })} />
            <StatField label="Overall" placeholder="—" value={draft.overallRating} onChange={(v) => set({ overallRating: v })} />
          </div>
          <div className="grid grid-cols-2 gap-3 min-[360px]:grid-cols-3">
            {CARD_STATS.map(({ key, short }) => (
              <StatField key={key} label={short} aria-label={key} placeholder="—" value={draft.stats[key]} onChange={(v) => set({ stats: { ...draft.stats, [key]: v } })} />
            ))}
          </div>
          <Choices label="Preferred foot" choices={FEET.map((f) => ({ value: f, label: f }))} value={draft.preferredFoot} onChange={(v) => set({ preferredFoot: v })} />
          <Field label="Play style" value={draft.playStyleId} onChange={(e) => set({ playStyleId: e.target.value })}
            options={[{ value: '', label: 'Not set' }, ...PLAY_STYLES.map((s) => ({ value: s.id, label: s.name }))]} />
        </fieldset>
      </form>
    </EditPanel>
  );
}

export default function SquadPage() {
  const { current, readOnly } = useCaptainScope();
  const [players, setPlayers] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let live = true;
    setPlayers(null); setError('');
    loadRoster(current).then((roster) => { if (live) setPlayers(roster.map(fromMember)); })
      .catch((failure) => { if (live) setError(failure.message || 'The roster could not be loaded.'); });
    return () => { live = false; };
  }, [current, reload]);

  const publicScope = { division: current?.season?.division?.slug, season: current?.season?.slug };
  const sheet = players?.find((p) => p.id === open);
  return (
    <div className="grid min-w-0 gap-6">
      <PageHeader title="Squad" meta={teamNote(current)} />
      {readOnly && <p role="status" className="m-0 rounded-card border border-rule p-4 text-cell text-fg">This is a past season: you can look at the squad but not change it.</p>}
      <Section title="Players">
        {error ? <ErrorState thing="the squad" problem={error} onRetry={() => setReload((n) => n + 1)} />
          : !players ? <Skeleton shape="fut" count={4} label="Loading the squad" />
            : players.length === 0 ? <EmptyState body="The squad is empty. Sign players from the Signings page." />
              : (
                <ul aria-label="Squad" className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-4 p-0">
                  {players.map((p) => (
                    <li key={p.id} className="grid min-w-0 justify-items-center rounded-card bg-surface-card-2">
                      <button type="button" aria-label={`${p.fullName}${p.jerseyNumber !== '' ? `, number ${p.jerseyNumber}` : ''}`} onClick={() => setOpen(p.id)}
                        className="group grid w-full justify-items-center gap-2 rounded-card bg-surface-card-2 p-3 text-left transition-colors hover:bg-surface-row-hover">
                        <span aria-hidden="true" className="block"><FutCard size={120} player={asCard(p)} position={p.position || undefined} /></span>
                      </button>
                      <PlayerLink scope={publicScope} team={current?.team_id} player={p.playerId} className="w-full truncate px-3 pb-3 text-center text-cell font-semibold">{p.fullName}</PlayerLink>
                    </li>
                  ))}
                </ul>
              )}
      </Section>
      {sheet && <PlayerSheet key={sheet.id} player={sheet} readOnly={readOnly} onClose={() => setOpen(null)}
        onSaved={(saved) => setPlayers((all) => all.map((p) => (p.id === saved.id ? saved : p)))} />}
    </div>
  );
}
