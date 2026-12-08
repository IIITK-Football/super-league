/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The fields of a player on a roster: this season's place (jersey, position) and the FUT card the player keeps across
// seasons (name, rating, the six stats, foot, play style). Empty means not set; nothing is filled in.
import { CARD_STATS, FEET, blankCardDraft } from '../../../lib/playerCard';
import { PLAY_STYLES } from '../../../data/playStyles';
import { fieldClass, fieldLabelClass } from '../../ui/controls';
import { StatField } from '../../ui/StatField';
import { POSITIONS } from './players';

const label = `grid gap-2 ${fieldLabelClass}`;

export function PlayerFields({ value, onChange, idPrefix }) {
  const set = (key) => (event) => onChange({ ...value, [key]: event.target.value });
  const card = value.card || blankCardDraft();
  const setCard = (next) => onChange({ ...value, card: { ...card, ...next } });
  return (
    <div className="grid grid-cols-1 gap-5">
      <fieldset className="m-0 grid grid-cols-2 gap-4 border-0 p-0">
        <legend className={`${fieldLabelClass} mb-3`}>This season</legend>
        <StatField label="Jersey" aria-label={`${idPrefix} jersey`} min={0} value={value.jersey_number ?? ''} onChange={(v) => onChange({ ...value, jersey_number: v })} />
        <label className={label}>Position
          <select aria-label={`${idPrefix} position`} value={value.position || ''} onChange={set('position')} className={fieldClass}>
            <option value="">Not set</option>
            {[...new Set([...POSITIONS, value.position].filter(Boolean))].map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </label>
      </fieldset>
      <fieldset className="m-0 grid grid-cols-2 gap-4 border-0 p-0">
        <legend className={`${fieldLabelClass} mb-3`}>Card, every season</legend>
        <label className={label}>First name<input aria-label={`${idPrefix} first name`} value={value.first_name} onChange={set('first_name')} className={fieldClass} /></label>
        <label className={label}>Last name<input aria-label={`${idPrefix} last name`} value={value.last_name} onChange={set('last_name')} className={fieldClass} /></label>
        <StatField label="Overall" aria-label={`${idPrefix} rating`} placeholder="—" value={value.overall_rating} onChange={(v) => onChange({ ...value, overall_rating: v })} />
        <label className={label}>Foot
          <select aria-label={`${idPrefix} preferred foot`} value={card.preferredFoot} onChange={(e) => setCard({ preferredFoot: e.target.value })} className={fieldClass}>
            <option value="">Not set</option>{FEET.map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
        </label>
        <div className="col-span-2 grid grid-cols-2 gap-3 min-[360px]:grid-cols-3">
          {CARD_STATS.map(({ key, short }) => (
            <StatField key={key} label={short} aria-label={`${idPrefix} ${key}`} placeholder="—" value={card.stats[key]}
              onChange={(v) => setCard({ stats: { ...card.stats, [key]: v } })} />
          ))}
        </div>
        <label className={`${label} col-span-2`}>Play style
          <select aria-label={`${idPrefix} play style`} value={card.playStyle} onChange={(e) => setCard({ playStyle: e.target.value })} className={fieldClass}>
            <option value="">Not set</option>{PLAY_STYLES.map((style) => <option key={style.id} value={style.name}>{style.name}</option>)}
          </select>
        </label>
      </fieldset>
    </div>
  );
}
