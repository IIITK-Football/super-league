import { useCallback } from 'react';
import { useLeague } from '../context/LeagueContext';
import { sectionPath } from '../lib/routes';

// The address of a section in the season the visitor has selected, for pages that belong to no season (an article).
// Until the seasons load, or without one, it leads to the home page.
export function useSectionPath() {
  const { seasonScope } = useLeague();
  const season = seasonScope.season?.slug ?? seasonScope.currentSeason?.slug;
  const division = seasonScope.division;
  return useCallback((section) => (division && season ? sectionPath(division, season, section) : '/'), [division, season]);
}
