import { SECTION_PAGES, sectionPath } from '../../lib/routes';

// The season's sections that have a page, in the season's configured order, with their addresses
// (/<division>/<season>/<page>). Labels, order and visibility come from the season's configuration.
export function sectionLinks(sections, { division, season }) {
  if (!division || !season) return [];
  return [...(sections ?? [])]
    .filter((s) => s.enabled && s.navVisible !== false && SECTION_PAGES[s.key])
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map((s) => ({ key: s.key, label: s.label, href: sectionPath(division, season, s.key), ...(s.requiresLogin ? { requiresLogin: true } : {}) }));
}

// A name of several words as two lines of similar length, for a narrow header ("Super" over "League").
export function twoLines(name) {
  const words = String(name ?? '').trim().split(/\s+/);
  if (words.length < 2) return words;
  const splits = words.slice(1).map((_, i) => [words.slice(0, i + 1).join(' '), words.slice(i + 1).join(' ')]);
  return splits.reduce((best, next) => (Math.max(...next.map((l) => l.length)) < Math.max(...best.map((l) => l.length)) ? next : best));
}

// Configured order, with the division marked current always last.
export const orderDivisions = (divisions) => [...divisions].sort((a, b) =>
  Number(Boolean(a.is_current)) - Number(Boolean(b.is_current)) || (a.sort_order ?? 0) - (b.sort_order ?? 0));
