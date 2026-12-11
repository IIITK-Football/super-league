/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useEffect } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { useLeague } from '../context/LeagueContext';
import { SLUG, seasonPath } from '../lib/routes';
import { EmptyState } from '../components/ui';
import { PageSkeleton } from '../components/ui/states';

// A page of a division's season (/<division>/<season>/<page>). The address is the selection: it chooses the division and
// season for everything below, then the page shows once those are loaded and the season has the section enabled.
// Sections that stay readable after a dictator switches them off, so people can still open what they saved there. The
// page and the API decide whether anything is left to show.
const KEEPS_READING = ['fantasy'];

export function SectionGate({ section, children }) {
  const { seasonScope, setDivision, setSeasonSlug } = useLeague();
  const { division, season } = useParams();
  // A page with no season in its address (an article) follows the season the visitor has selected.
  const named = Boolean(division);
  const valid = !named || (SLUG.test(division) && SLUG.test(season ?? ''));

  useEffect(() => {
    if (!named || !valid) return;
    setDivision(division);
    setSeasonSlug(season, division);
  }, [named, valid, division, season, setDivision, setSeasonSlug]);

  if (!valid) return <p role="status" className="p-6">Season not found.</p>;
  if (!seasonScope.ready || (named && (division !== seasonScope.division || season !== seasonScope.requestedSeasonSlug))) {
    return <PageSkeleton label="Loading seasons" />;
  }
  if (seasonScope.error) return <p role="alert" className="p-6">The season could not be loaded.</p>;
  if (!seasonScope.divisionRecord) return <EmptyState body="That division was not found." />;
  if (!seasonScope.season) {
    const current = seasonScope.currentSeason ?? seasonScope.seasons[0];
    return (
      <EmptyState body={`${seasonScope.divisionRecord.name} has no season "${season ?? seasonScope.requestedSeasonSlug}".`}
        action={current ? <Link className="text-accent" to={seasonPath(seasonScope.division, current.slug)}>Go to {current.name}</Link> : null} />
    );
  }
  // A season reachable only by its registration link shows its registration page and nothing else.
  if (seasonScope.registrationOnly && section !== 'registration') return <Navigate to="/" replace />;
  const available = seasonScope.sections.find((item) => item.key === section)?.enabled;
  if (!available && !KEEPS_READING.includes(section)) return <p role="status" className="p-6">This section is not available for this season.</p>;
  return children;
}
