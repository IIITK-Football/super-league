/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { Suspense } from 'react';
import { useLocation } from 'react-router-dom';
import { useLeague } from '../../context/LeagueContext';
import { useImmersiveMeta } from '../../hooks/useImmersiveMeta';
import { PageFade } from '../ui/motion/PageFade';
import { cn } from '../../utils/cn';
import { Footer } from '../ui';
import { PageSkeleton } from '../ui/states';
import { divisionTarget } from './siteLinks';
import { seasonPath } from '../../lib/routes';
import { useSiteHeader } from './useSiteHeader';
import { HidingBar } from './HidingBar';

// Every public and account page: the header, the page in the content column, and the footer.
export function SiteShell({ children, width = 'content' }) {
  const { pathname } = useLocation();
  const { seasonScope } = useLeague();
  const { header, sheets, links, open } = useSiteHeader({ divisionHref: (slug, division) => divisionTarget(pathname, division ?? { slug }) });
  useImmersiveMeta();
  return (
    <div className="sl-root flex min-h-svh flex-col bg-surface-page">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-(--z-chrome) focus:rounded-input focus:bg-surface-chrome focus:px-4 focus:py-3 focus:text-fg-on-chrome">Skip to content</a>
      <HidingBar hold={open}>{header}</HidingBar>
      <main id="main" tabIndex={-1} className={cn('mx-auto w-full flex-1 px-gutter py-6 sm:px-gutter-md laptop:px-gutter-lg',
        width === 'narrow' ? 'max-w-3xl' : 'max-w-content')}><PageFade><Suspense fallback={<PageSkeleton className="px-0 py-0 sm:px-0 laptop:px-0" />}>{children}</Suspense></PageFade></main>
      <Footer divisionName={seasonScope.divisionRecord?.name} links={links}
        homeHref={seasonScope.division && seasonScope.season ? seasonPath(seasonScope.division, seasonScope.season.slug) : undefined} />
      {sheets}
    </div>
  );
}
