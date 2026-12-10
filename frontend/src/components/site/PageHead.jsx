/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useNavigate, useLocation } from 'react-router-dom';
import { useLeague } from '../../context/LeagueContext';
import { inSeason } from '../../lib/routes';
import { SeasonSelect, SectionHead } from '../ui';

// A page's title, with the season picker when the division has more than one season. Choosing a season puts it in
// the address, so the page can be shared.
export function PageHead({ title, season = false }) {
  const { seasonScope, setSeasonSlug } = useLeague();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const choose = (slug) => {
    setSeasonSlug(slug, seasonScope.division);
    navigate(inSeason(pathname, seasonScope.division, slug));
  };
  return (
    <SectionHead as="h1" title={title} placement="title-block"
      action={season && seasonScope.seasons?.length > 0
        ? <SeasonSelect divisionName={seasonScope.divisionRecord?.name} seasons={seasonScope.seasons} value={seasonScope.season?.slug} onChange={choose} /> : null} />
  );
}
