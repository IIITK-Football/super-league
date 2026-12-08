// The rules a season's settings follow, shared by the Overview's season editor and the Divisions page.
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export const SEASON_STATUSES = ['planned', 'registration', 'active', 'completed'];
export const SEASON_FORMATS = [
  { value: 'league', label: 'League' },
  { value: 'knockout', label: 'Knockout' },
  { value: 'league_knockout', label: 'League + knockout' },
];

export function validateSeason(s) {
  if (!s.name.trim()) return 'Enter a season name.';
  if (!SLUG.test(s.slug)) return 'The slug may use lowercase letters, numbers and single hyphens (for example "2026-27").';
  if (s.starts_on && s.ends_on && s.ends_on < s.starts_on) return 'The end date must not be before the start date.';
  return '';
}
