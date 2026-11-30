import { useNavigate, useParams } from 'react-router-dom';
import { useLeague } from '../context/LeagueContext';
import { useImmersiveMeta } from '../hooks/useImmersiveMeta';
import { DivisionHome } from './home/DivisionHome';

// A division's page (/wsl, /wsl/2027): the home page's sections for the season in the address, without the video.
export function DivisionPage() {
  const { division } = useParams();
  const { seasonScope } = useLeague();
  const navigate = useNavigate();
  useImmersiveMeta();
  // Choosing a season puts it in the address, so the page can be shared; the current season is the plain address.
  const chooseSeason = (slug) => navigate(slug === seasonScope.currentSeason?.slug ? `/${division}` : `/${division}/${slug}`);
  return (
    <div className="sl-root min-h-screen bg-surface-page">
      <main>
        <h1 className="sr-only">{seasonScope.divisionRecord?.name}</h1>
        <DivisionHome footage={null} divisionHref={(slug) => `/${slug}`} onSeason={chooseSeason} />
      </main>
    </div>
  );
}
