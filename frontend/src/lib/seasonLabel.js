// A season is listed inside its division, so its name never repeats the division's: "Men's League 2026" under the Men's
// League drop-down reads "2026". A name that is only the division's name, or does not start with it, stays as it is.
export function seasonLabel(seasonName, divisionName) {
  const name = String(seasonName ?? '').trim();
  const division = String(divisionName ?? '').trim();
  if (!name || !division || !name.toLowerCase().startsWith(division.toLowerCase())) return name;
  const rest = name.slice(division.length).replace(/^[\s\-–—:·|,/]+/, '');
  return rest || name;
}
