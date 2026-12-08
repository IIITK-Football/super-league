/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ImagePlus } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { API_BASE_URL } from '../../lib/api';
import { CARD_STATS, FEET, applyCardDraft, cardDraft } from '../../lib/playerCard';
import { PLAY_STYLES } from '../../data/playStyles';
import { Button, Choices, Field } from '../ui';
import FutCard from './FutCard';
import { useFieldErrors } from '../ui/useFieldErrors';

const caption = 'text-label font-bold uppercase text-fg-secondary';
const whole = (text) => /^[0-9]{1,2}$/.test(text) && Number(text) >= 1 && Number(text) <= 99;

async function uploadOwnPortrait(file) {
  const form = new FormData();
  form.append('image', file, 'portrait.png');
  const { data: { session } } = await supabase.auth.getSession();
  const response = await fetch(`${API_BASE_URL}/profile/player-portrait`, {
    method: 'POST', credentials: 'include', headers: { Authorization: `Bearer ${session?.access_token}` }, body: form,
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.imageUrl) throw new Error(result.message || result.error || `the upload was refused (HTTP ${response.status})`);
  return result.imageUrl;
}

const start = (player) => ({
  displayName: player.display_name || [player.first_name, player.last_name].filter(Boolean).join(' '),
  rating: player.overall_rating == null ? '' : String(player.overall_rating),
  card: cardDraft(player.attributes),
});

// The player's own card, edited live: what they may set (display name, rating, the six stats, foot, play style, portrait)
// beside the card it changes. `player` is the caller's own linked player (`my_player`); `position` is the season context
// for the card's corner. Problems show as the person types, with the same limits as the database; a save goes through the
// one audited function and reports back through `onSaved`.
export function CardEditor({ player, position, onSaved, saveLabel = 'Save my card', intro }) {
  const [draft, setDraft] = useState(() => start(player));
  const [portrait, setPortrait] = useState(null);
  const [removePortrait, setRemovePortrait] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  // A saved change or another device's change comes back as a new player; the form follows it.
  useEffect(() => { setDraft(start(player)); setPortrait(null); setRemovePortrait(false); }, [player]);

  const problems = useMemo(() => {
    const found = {};
    const name = draft.displayName.trim();
    if (name.length < 2 || name.length > 40) found.displayName = 'Enter the name for your card, 2 to 40 characters.';
    if (!whole(draft.rating.trim())) found.rating = 'Enter your overall rating, 1 to 99.';
    for (const { key } of CARD_STATS) {
      const text = draft.card.stats[key].trim();
      if (!whole(text)) found[key] = 'Enter 1 to 99.';
    }
    if (!draft.card.preferredFoot) found.preferredFoot = 'Choose your preferred foot.';
    if (!draft.card.playStyle) found.playStyle = 'Choose your play style.';
    return found;
  }, [draft]);

  const errors = useFieldErrors(problems);
  const form = useRef(null);
  const { reset } = errors;
  useEffect(() => { reset(); }, [player, reset]);
  const previewAttributes = applyCardDraft(player.attributes || {}, { ...draft.card, stats: Object.fromEntries(Object.entries(draft.card.stats).map(([k, v]) => [k, whole(v.trim()) ? v.trim() : ''])) });
  const preview = {
    ...player,
    display_name: draft.displayName.trim().length >= 2 ? draft.displayName.trim() : null,
    overall_rating: whole(draft.rating.trim()) ? Number(draft.rating.trim()) : null,
    image_url: removePortrait ? null : player.image_url,
    attributes: previewAttributes.value ?? player.attributes,
  };
  const saved = start(player);
  const changed = JSON.stringify(draft) !== JSON.stringify(saved) || Boolean(portrait) || removePortrait;
  const change = (patch) => { setDraft((d) => ({ ...d, ...patch })); setMessage(''); };
  const setCard = (patch) => change({ card: { ...draft.card, ...patch } });

  const choose = (file) => {
    if (!file) return;
    if (file.type && file.type !== 'image/png') { setError('Choose a PNG image (500 × 500).'); return; }
    setError(''); setMessage(''); setRemovePortrait(false);
    setPortrait({ file, url: URL.createObjectURL(file), status: 'local' });
  };

  const save = async () => {
    if (!errors.check(form.current)) { setError(''); return; }
    setSaving(true); setError(''); setMessage('');
    let imageUrl = removePortrait ? null : player.image_url;
    if (portrait) {
      setPortrait((p) => ({ ...p, status: 'uploading' }));
      try { imageUrl = await uploadOwnPortrait(portrait.file); } catch (e) {
        setPortrait((p) => ({ ...p, status: 'failed' }));
        setError(`Your portrait did not upload: ${String(e.message).replace(/\.$/, '')}. Nothing was changed; try again.`);
        setSaving(false);
        return;
      }
    }
    const stats = Object.fromEntries(CARD_STATS.map(({ key }) => [key, draft.card.stats[key].trim() ? Number(draft.card.stats[key].trim()) : null]));
    const { error: err } = await supabase.rpc('update_my_player', {
      p_image_url: imageUrl, p_display_name: draft.displayName.trim() || null,
      p_overall_rating: draft.rating.trim() ? Number(draft.rating.trim()) : null, p_stats: stats,
      p_preferred_foot: draft.card.preferredFoot || null, p_play_style: draft.card.playStyle || null,
    });
    setSaving(false);
    if (err) {
      if (portrait) setPortrait((p) => ({ ...p, status: 'failed' }));
      setError(`Your card was not saved: ${String(err.message || 'the change was refused').replace(/\.$/, '')}.`);
      return;
    }
    setMessage('Your card is saved.');
    onSaved?.();
  };

  const { shown, leave } = errors;
  return (
    <div className="grid gap-8 laptop:grid-cols-[260px_minmax(0,1fr)] laptop:gap-12">
      <div className="grid content-start justify-items-start gap-4 laptop:sticky laptop:top-24 laptop:justify-items-center">
        <FutCard details player={preview} position={position} portrait={portrait || undefined} />
        <div className="flex flex-wrap gap-2">
          <label className="display inline-flex min-h-target cursor-pointer items-center gap-2 rounded-pill border border-rule px-5 text-pill text-fg hover:bg-surface-row-hover">
            <ImagePlus size={14} aria-hidden="true" /> {portrait ? 'Choose another' : 'Add portrait'}
            <input type="file" accept="image/png" className="sr-only" aria-label="Portrait file" onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          {portrait && <Button onClick={() => setPortrait(null)}>Discard</Button>}
          {!portrait && player.image_url && !removePortrait && <Button onClick={() => setRemovePortrait(true)}>Remove</Button>}
          {removePortrait && <Button onClick={() => setRemovePortrait(false)}>Keep portrait</Button>}
        </div>
        <p className="m-0 text-note text-fg-secondary">500 × 500 PNG, shoulders up.</p>
      </div>
      <div ref={form} className="grid min-w-0 max-w-[640px] content-start gap-8">
        {intro && <p className="m-0 max-w-[60ch] text-base text-fg-muted">{intro}</p>}
        <div className="grid gap-5">
          <Field label="Name on your card" value={draft.displayName} maxLength={40} autoComplete="off" enterKeyHint="next" onBlur={leave('displayName')} onChange={(e) => change({ displayName: e.target.value })}
            error={shown('displayName')} />
          <p className="-mt-3 m-0 text-note text-fg-secondary">Shown wherever your name appears publicly.</p>
        </div>
        <fieldset className="m-0 grid gap-4 border-0 p-0">
          <legend className={`${caption} mb-3 p-0`}>Ratings</legend>
          <Field label="Overall" inputMode="numeric" pattern="[0-9]*" enterKeyHint="next" autoComplete="off" onBlur={leave('rating')} value={draft.rating} onChange={(e) => change({ rating: e.target.value.replace(/\D/g, '').slice(0, 2) })} error={shown('rating')} className="max-w-[160px]" />
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            {CARD_STATS.map(({ key, short }) => (
              <Field key={key} label={short} aria-label={key} inputMode="numeric" pattern="[0-9]*" enterKeyHint="next" autoComplete="off" onBlur={leave(key)} value={draft.card.stats[key]}
                onChange={(e) => setCard({ stats: { ...draft.card.stats, [key]: e.target.value.replace(/\D/g, '').slice(0, 2) } })} error={shown(key)} />
            ))}
          </div>
        </fieldset>
        <Choices label="Preferred foot" required error={shown('preferredFoot')} choices={FEET.map((f) => ({ value: f, label: f }))} value={draft.card.preferredFoot} onChange={(v) => setCard({ preferredFoot: v })} />
        <Field label="Play style" value={draft.card.playStyle} error={shown('playStyle')} onBlur={leave('playStyle')} onChange={(e) => setCard({ playStyle: e.target.value })}
          options={[{ value: '', label: 'Choose a play style' }, ...PLAY_STYLES.map((s) => ({ value: s.name, label: s.name }))]} />
        {error && <p role="alert" className="m-0 text-cell text-fg">{error}</p>}
        {message && <p role="status" className="m-0 text-cell text-fg">{message}</p>}
        <div><Button variant="primary" onClick={save} loading={saving} disabled={!changed} reason={changed ? undefined : 'Nothing has changed'}>
          {portrait?.status === 'failed' ? 'Retry' : saveLabel}
        </Button></div>
      </div>
    </div>
  );
}
