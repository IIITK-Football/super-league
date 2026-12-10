/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { FEET } from '../../lib/playerCard';
import { PLAY_STYLES } from '../../data/playStyles';
import { missingCard } from '../../lib/registrationAnswers';
import { Choices, Field } from '../../components/ui';

// `only` draws just those parts: 'foot', 'style', 'rating', 'stats'.
export function MissingCard({ player, fill, onChange, errors, only }) {
  const all = missingCard(player);
  const wanted = (k) => !only || only.includes(k);
  const missing = { ...all, foot: all.foot && wanted('foot'), style: all.style && wanted('style'), rating: all.rating && wanted('rating'), stats: wanted('stats') ? all.stats : [] };
  if (!(missing.foot || missing.style || missing.rating || missing.stats.length)) return null;
  return (
    <div className="grid gap-6">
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
