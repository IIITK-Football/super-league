/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The fields of a player on a roster: this season's place (jersey, position) and the FUT card the player keeps across
// seasons (name, rating, the six stats, foot, play style). Empty means not set; nothing is filled in.
import { CARD_STATS, FEET, blankCardDraft } from '../../../lib/playerCard';
import { PLAY_STYLES } from '../../../data/playStyles';
import { fieldClass, fieldLabelClass } from '../../ui/controls';
import { POSITIONS } from './players';

const label = `grid gap-2 ${fieldLabelClass}`;
// Numbers are typed, not stepped: no spin buttons (Safari draws them inside the field).
const number = `${fieldClass} [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none`;

export function PlayerFields({ value, onChange, idPrefix }) {
  const set = (key) => (event) => onChange({ ...value, [key]: event.target.value });
  const card = value.card || blankCardDraft();
  const setCard = (next) => onChange({ ...value, card: { ...card, ...next } });
  return (
    <div className="grid grid-cols-1 gap-5">
      <fieldset className="m-0 grid grid-cols-2 gap-4 border-0 p-0">
        <legend className={`${fieldLabelClass} mb-3`}>This season</legend>
        <label className={label}>Jersey<input aria-label={`${idPrefix} jersey`} type="number" inputMode="numeric" min="0" max="99" value={value.jersey_number ?? ''} onChange={set('jersey_number')} className={number} /></label>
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
        <label className={label}>Overall<input aria-label={`${idPrefix} rating`} type="number" inputMode="numeric" min="1" max="99" placeholder="Not set" value={value.overall_rating} onChange={set('overall_rating')} className={number} /></label>
        <label className={label}>Foot
          <select aria-label={`${idPrefix} preferred foot`} value={card.preferredFoot} onChange={(e) => setCard({ preferredFoot: e.target.value })} className={fieldClass}>
            <option value="">Not set</option>{FEET.map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
        </label>
        <div className="col-span-2 grid grid-cols-3 gap-3">
          {CARD_STATS.map(({ key, short }) => (
            <label key={key} className={label}>{short}
              <input aria-label={`${idPrefix} ${key}`} type="number" inputMode="numeric" min="1" max="99" placeholder="—" value={card.stats[key]}
                onChange={(e) => setCard({ stats: { ...card.stats, [key]: e.target.value } })} className={`${number} px-3 text-center tabular-nums`} />
            </label>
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
