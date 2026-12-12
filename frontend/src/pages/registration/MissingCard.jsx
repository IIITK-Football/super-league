/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { FEET } from '../../lib/playerCard';
import { PLAY_STYLES } from '../../data/playStyles';
import { missingCard } from '../../lib/registrationAnswers';
import { ImagePlus } from 'lucide-react';
import { Choices, Field } from '../../components/ui';

// The portrait: a 500 x 500 PNG the player prepares, uploaded at once (`onPortrait(file)`); the server refuses anything else.
function PortraitPick({ fill, error, uploading, onPortrait }) {
  return (
    <div className="grid justify-items-start gap-3">
      {fill.portraitPreview && <img src={fill.portraitPreview} alt="Your portrait" className="size-32 rounded-card border border-rule object-cover" />}
      <label className="display inline-flex min-h-target cursor-pointer items-center gap-2 rounded-pill border border-rule px-5 text-pill text-fg hover:bg-surface-row-hover">
        <ImagePlus size={14} aria-hidden="true" /> {uploading ? 'Uploading…' : fill.portrait ? 'Choose another' : 'Choose a PNG'}
        <input type="file" accept="image/png" className="sr-only" aria-label="Portrait photo" disabled={uploading}
          onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) onPortrait(file); }} />
      </label>
      <p className="m-0 text-note text-fg-secondary">500 × 500 PNG, shoulders up.</p>
      {error && <p role="alert" className="m-0 text-cell text-fg">{error}</p>}
    </div>
  );
}

// `only` draws just those parts: 'foot', 'style', 'rating', 'stats', 'portrait'.
export function MissingCard({ player, fill, onChange, errors, only, uploading, onPortrait }) {
  const all = missingCard(player);
  const wanted = (k) => !only || only.includes(k);
  const missing = { ...all, foot: all.foot && wanted('foot'), style: all.style && wanted('style'), rating: all.rating && wanted('rating'), portrait: all.portrait && wanted('portrait'), stats: wanted('stats') ? all.stats : [] };
  if (!(missing.foot || missing.style || missing.rating || missing.portrait || missing.stats.length)) return null;
  return (
    <div className="grid gap-6">
      {missing.portrait && <PortraitPick fill={fill} error={errors.portrait} uploading={uploading} onPortrait={onPortrait} />}
      {missing.foot && <Choices hideLabel={Boolean(only)} label="Preferred foot" required error={errors.foot} choices={FEET.map((f) => ({ value: f, label: f }))} value={fill.foot} onChange={(v) => onChange({ ...fill, foot: v })} />}
      {missing.style && <Field big={Boolean(only)} hideLabel={Boolean(only)} label="Play style" value={fill.style} error={errors.style} onChange={(e) => onChange({ ...fill, style: e.target.value })}
        options={[{ value: '', label: 'Choose a play style' }, ...PLAY_STYLES.map((x) => ({ value: x.name, label: x.name }))]} />}
      {missing.rating && <Field big={Boolean(only)} hideLabel={Boolean(only)} placeholder="1–99" label="Overall rating" inputMode="numeric" autoComplete="off" value={fill.rating} error={errors.rating} className="max-w-[160px]"
        onChange={(e) => onChange({ ...fill, rating: e.target.value.replace(/\D/g, '').slice(0, 2) })} />}
      {missing.stats.length > 0 && (
        <div className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3">
          {missing.stats.map(({ key }) => (
            <Field key={key} label={key} placeholder="1–99" inputMode="numeric" autoComplete="off" value={fill.stats[key] || ''} error={errors[key]}
              onChange={(e) => onChange({ ...fill, stats: { ...fill.stats, [key]: e.target.value.replace(/\D/g, '').slice(0, 2) } })} />
          ))}
        </div>
      )}
    </div>
  );
}
