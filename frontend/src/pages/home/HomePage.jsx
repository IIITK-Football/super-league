import { Navigate, useParams, useSearchParams } from 'react-router-dom';
import { useImmersiveMeta } from '../../hooks/useImmersiveMeta';
import { SLUG, seasonPath } from '../../lib/routes';
import { ConfiguredHome } from './ConfiguredHome';
import { OneTapPrompt } from '../../components/OneTapPrompt';

// The site's home page: / shows the division the dictator set, and /<division>/<season> the home of that season. The
// old /?division=…&season=… address leads to the new one.
export function HomePage() {
  useImmersiveMeta();
  const { division } = useParams();
  const [query] = useSearchParams();
  const old = query.get('division');
  if (!division && old && SLUG.test(old)) {
    const season = query.get('season');
    return <Navigate to={season && SLUG.test(season) ? seasonPath(old, season) : `/${old}`} replace />;
  }
  return (
    <div className="sl-root min-h-svh bg-surface-page">
      <OneTapPrompt afterScrollEnd />
      <main>
        <h1 className="sr-only">Super League</h1>
        <ConfiguredHome />
      </main>
    </div>
  );
}
