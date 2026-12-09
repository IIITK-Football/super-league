import { Navigate, useParams } from 'react-router-dom';

// Old addresses that now live elsewhere. /admin was the dashboard's address before roles were settled; the dashboard
// is /dictator, and admin is not a role. The captain's Team builder became "Your team" at /captain, one page per job;
// `:name` parts of `to` take the old address's parameters.
export const LEGACY_REDIRECTS = [
  { from: '/admin', to: '/dictator' },
  { from: '/team-builder', to: '/captain' },
  { from: '/team-builder/squad/:entry', to: '/captain/:entry/signings' },
  { from: '/team-builder/lineup/:matchId/:entry', to: '/captain/:entry/lineups/:matchId' },
];

export function LegacyRedirect({ to }) { // eslint-disable-line react/prop-types
  const params = useParams();
  return <Navigate to={to.replace(/:(\w+)/g, (_, name) => encodeURIComponent(params[name] ?? ''))} replace />;
}
