import { Navigate, useParams } from 'react-router-dom';
import { useLeague } from '../context/LeagueContext';

// There is one home page. A division's address (/some-division, /some-division/2027) leads to it with that division
// and season chosen.
export function DivisionRedirect() {
  const { division, season } = useParams();
  const query = new URLSearchParams({ division, ...(season ? { season } : {}) });
  return <Navigate to={`/?${query}`} replace />;
}

// /standings alone leads to the standings of the visitor's selected division (the first division until one is chosen).
export function StandingsRedirect() {
  const { division } = useLeague();
  return division ? <Navigate to={`/standings/${division}`} replace /> : null;
}
