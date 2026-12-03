/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { FEET } from '../../lib/playerCard';
import { PLAY_STYLES } from '../../data/playStyles';
import { missingCard } from '../../lib/registrationAnswers';
import { Choices, Field } from '../../components/ui';

export function MissingCard({ player, fill, onChange, errors }) {
  const missing = missingCard(player);
  if (!missing.any) return null;
  return (
    <div className="grid gap-6">
      {missing.foot && <Choices label="Preferred foot" required error={errors.foot} choices={FEET.map((f) => ({ value: f, label: f }))} value={fill.foot} onChange={(v) => onChange({ ...fill, foot: v })} />}
      {missing.style && <Field label="Play style" value={fill.style} error={errors.style} onChange={(e) => onChange({ ...fill, style: e.target.value })}
        options={[{ value: '', label: 'Choose a play style' }, ...PLAY_STYLES.map((x) => ({ value: x.name, label: x.name }))]} />}
      {missing.rating && <Field label="Overall rating" inputMode="numeric" autoComplete="off" value={fill.rating} error={errors.rating} className="max-w-[160px]"
        onChange={(e) => onChange({ ...fill, rating: e.target.value.replace(/\D/g, '').slice(0, 2) })} />}
      {missing.stats.length > 0 && (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          {missing.stats.map(({ key, short }) => (
            <Field key={key} label={short} aria-label={key} inputMode="numeric" autoComplete="off" value={fill.stats[key] || ''} error={errors[key]}
              onChange={(e) => onChange({ ...fill, stats: { ...fill.stats, [key]: e.target.value.replace(/\D/g, '').slice(0, 2) } })} />
          ))}
        </div>
      )}
    </div>
  );
}
