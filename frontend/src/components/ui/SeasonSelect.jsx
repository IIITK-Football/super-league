/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The public season picker: the same drop-down as the dashboard's (a pill that opens a short list, a tray on phones),
// the current season marked. With one season it is plain text; with none it is not shown. Same contract as the older
// components/SeasonSelect: `onChange` gets the chosen slug.
import { Menu } from './Menu';

export function SeasonSelect({ seasons, value, onChange, className }) {
  if (!seasons?.length) return null;
  return (
    <Menu label="Season" value={value || ''} onChange={onChange} className={className} placeholder="Choose a season"
      options={seasons.map((season) => ({ value: season.slug, label: season.name, note: season.is_current ? 'Current' : null }))} />
  );
}
