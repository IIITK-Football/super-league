/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useLocation } from 'react-router-dom';
import { useLeague } from '../../context/LeagueContext';
import { useImmersiveMeta } from '../../hooks/useImmersiveMeta';
import { PageFade } from '../ui/motion/PageFade';
import { cn } from '../../utils/cn';
import { Footer } from '../ui';
import { divisionTarget } from './siteLinks';
import { useSiteHeader } from './useSiteHeader';

// Every public and account page: the header, the page in the content column, and the footer.
export function SiteShell({ children, width = 'content' }) {
  const { pathname } = useLocation();
  const { seasonScope } = useLeague();
  const { header, sheets, links } = useSiteHeader({ divisionHref: (slug, division) => divisionTarget(pathname, division ?? { slug }) });
  useImmersiveMeta();
  return (
    <div className="sl-root flex min-h-screen flex-col bg-surface-page">
      {header}
      <main className={cn('mx-auto w-full flex-1 px-gutter py-6 sm:px-gutter-md laptop:px-gutter-lg',
        width === 'narrow' ? 'max-w-3xl' : 'max-w-content')}><PageFade>{children}</PageFade></main>
      <Footer divisionName={seasonScope.divisionRecord?.name} links={links} />
      {sheets}
    </div>
  );
}
