/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The public season picker opens in place like the dashboard's, with the current season marked.
// With one season it is plain text; with none it is not shown. Same contract as the older
// components/SeasonSelect: `onChange` gets the chosen slug.
import { Menu } from './Menu';
import { seasonLabel } from '../../lib/seasonLabel';

export function SeasonSelect({ seasons, value, onChange, className, divisionName }) {
  if (!seasons?.length) return null;
  return (
    <Menu label="Season" value={value || ''} onChange={onChange} className={className} placeholder="Choose a season"
      options={seasons.map((season) => ({ value: season.slug, label: seasonLabel(season.name, divisionName), note: season.is_current ? 'Current' : null }))} />
  );
}
