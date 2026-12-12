import { useEffect, useLayoutEffect } from 'react';
import { holdBoot, releaseBoot } from '../lib/boot';
import { Navigate, useParams, useSearchParams } from 'react-router-dom';
import { useLeague } from '../context/LeagueContext';
import { SLUG, clubPath, sectionPath, seasonPath } from '../lib/routes';
import { EmptyState } from '../components/ui';
import { PageSkeleton } from '../components/ui/states';

// A division's season slug to send a visitor to when they did not choose one: its current season, else its newest.
const landing = (scope) => scope.currentSeason?.slug ?? scope.seasons[0]?.slug ?? null;

function NotFound({ what }) { // eslint-disable-line react/prop-types
  return <div className="mx-auto max-w-3xl p-6"><EmptyState body={`${what} was not found.`} action={null} /></div>;
}

// /<division> leads to that division's current season. Every address names both, so this is the only short one.
export function DivisionRedirect() {
  const { division } = useParams();
  const { seasonScope, setDivision } = useLeague();
  const valid = SLUG.test(division ?? '');
  useEffect(() => { if (valid) setDivision(division); }, [valid, division, setDivision]);
  // On its way to the division's home, the boot screen stays for the opening; a missing division lets it go.
  const lost = !valid || (seasonScope.ready && seasonScope.division === division && !seasonScope.registrationOnly && (!seasonScope.divisionRecord || !landing(seasonScope)));
  useLayoutEffect(() => { if (lost) releaseBoot(); else holdBoot(); }, [lost]);
  if (!valid) return <NotFound what="That division" />;
  if (!seasonScope.ready || seasonScope.division !== division) return <PageSkeleton label="Loading the division" />;
  // A division reachable only by a registration link has no pages of its own to land on: the site's home opens.
  if (seasonScope.registrationOnly) return <Navigate to="/" replace />;
  const season = landing(seasonScope);
  if (!seasonScope.divisionRecord || !season) return <NotFound what="That division" />;
  return <Navigate to={seasonPath(division, season)} replace />;
}

// The addresses from before the division and season were part of the path (/matches?division=…&season=…,
// /standings/<division>, /teams?team=…). They lead to the same page at its canonical address, so bookmarks and shared
// links keep working. Without a division in the address the visitor's remembered one is used.
export function OldSectionRedirect({ section }) { // eslint-disable-line react/prop-types
  const [query] = useSearchParams();
  const { division: routeDivision } = useParams();
  const { division: remembered, seasonScope, setDivision, setSeasonSlug } = useLeague();
  const wantedDivision = routeDivision || query.get('division') || remembered;
  const wantedSeason = query.get('season');
  const valid = !wantedDivision || (SLUG.test(wantedDivision) && (!wantedSeason || SLUG.test(wantedSeason)));
  useEffect(() => {
    if (!valid || !wantedDivision) return;
    setDivision(wantedDivision);
    if (wantedSeason) setSeasonSlug(wantedSeason, wantedDivision);
  }, [valid, wantedDivision, wantedSeason, setDivision, setSeasonSlug]);
  if (!valid) return <NotFound what="That page" />;
  if (!wantedDivision || !seasonScope.ready || seasonScope.division !== wantedDivision) return <PageSkeleton label="Loading the page" />;
  const season = wantedSeason ?? seasonScope.season?.slug ?? landing(seasonScope);
  if (!seasonScope.divisionRecord || !season) return <NotFound what="That division" />;
  const team = query.get('team');
  const to = section === 'teams' && team ? clubPath(wantedDivision, season, team, query.get('player')) : sectionPath(wantedDivision, season, section);
  return <Navigate to={to} replace />;
}
