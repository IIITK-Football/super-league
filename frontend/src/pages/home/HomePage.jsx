import { useImmersiveMeta } from '../../hooks/useImmersiveMeta';
import { ConfiguredHome } from './ConfiguredHome';

// The site's home page.
export function HomePage() {
  useImmersiveMeta();
  return (
    <div className="sl-root min-h-screen bg-surface-page">
      <main>
        <h1 className="sr-only">Super League</h1>
        <ConfiguredHome />
      </main>
    </div>
  );
}
