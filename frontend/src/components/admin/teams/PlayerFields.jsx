/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The fields of a player on a roster: this season's place (jersey, position) and the FUT card the player keeps across
// seasons (name, rating, the six stats, foot, play style). Empty means not set; nothing is filled in.
import { cardStats, FEET, blankCardDraft } from '../../../lib/playerCard';
import { PLAY_STYLES } from '../../../data/playStyles';
import { fieldClass, fieldLabelClass } from '../../ui/controls';
import { Field } from '../../ui/Field';
import { StatField } from '../../ui/StatField';
import { POSITIONS } from './players';

const label = `grid gap-2 ${fieldLabelClass}`;

export function PlayerFields({ value, onChange, idPrefix }) {
  const set = (key) => (event) => onChange({ ...value, [key]: event.target.value });
  const card = value.card || blankCardDraft({ allStats: true });
  const setCard = (next) => onChange({ ...value, card: { ...card, ...next } });
  return (
    <div className="grid grid-cols-1 gap-5">
      <fieldset className="m-0 grid grid-cols-2 gap-4 border-0 p-0">
        <legend className={`${fieldLabelClass} mb-3`}>This season</legend>
        <StatField label="Jersey" aria-label={`${idPrefix} jersey`} min={0} value={value.jersey_number ?? ''} onChange={(v) => onChange({ ...value, jersey_number: v })} />
        <Field label="Position" value={value.position || ''} onChange={set('position')}
          options={[{ value: '', label: 'Not set' }, ...[...new Set([...POSITIONS, value.position].filter(Boolean))].map((p) => ({ value: p, label: p }))]} />
      </fieldset>
      <fieldset className="m-0 grid grid-cols-2 gap-4 border-0 p-0">
        <legend className={`${fieldLabelClass} mb-3`}>Card, every season</legend>
        <label className={label}>First name<input aria-label={`${idPrefix} first name`} value={value.first_name} onChange={set('first_name')} className={fieldClass} /></label>
        <label className={label}>Last name<input aria-label={`${idPrefix} last name`} value={value.last_name} onChange={set('last_name')} className={fieldClass} /></label>
        <StatField label="Overall" aria-label={`${idPrefix} rating`} placeholder="—" value={value.overall_rating} onChange={(v) => onChange({ ...value, overall_rating: v })} />
        <Field label="Foot" value={card.preferredFoot} onChange={(e) => setCard({ preferredFoot: e.target.value })}
          options={[{ value: '', label: 'Not set' }, ...FEET.map((f) => ({ value: f, label: f }))]} />
        <div className="col-span-2 grid grid-cols-2 gap-3 min-[360px]:grid-cols-3">
          {cardStats(value.position).map(({ key, short }) => (
            <StatField key={key} label={short} aria-label={`${idPrefix} ${key}`} placeholder="—" value={card.stats[key]}
              onChange={(v) => setCard({ stats: { ...card.stats, [key]: v } })} />
          ))}
        </div>
        <Field className="col-span-2" label="Play style" value={card.playStyle} onChange={(e) => setCard({ playStyle: e.target.value })}
          options={[{ value: '', label: 'Not set' }, ...PLAY_STYLES.map((style) => ({ value: style.name, label: style.name }))]} />
      </fieldset>
    </div>
  );
}
