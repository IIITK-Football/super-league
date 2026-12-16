import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useLeague } from '../../context/LeagueContext';
import { useDivisions } from '../../hooks/useDivisions';
import { supabase } from '../../lib/supabase';
import { AccountCell, DivisionPicker, Sheet, SheetCell, SiteBar, sectionLinks, sheetLink } from '../ui';
import { seasonPath } from '../../lib/routes';
import { workspaceLinks } from './siteLinks';

function useMyPlayer(user) {
  const [player, setPlayer] = useState(null);
  useEffect(() => {
    if (!user) return undefined;
    let cancelled = false;
    supabase.rpc('my_player').then(({ data }) => { if (!cancelled) setPlayer(Array.isArray(data) ? data[0] : data); });
    return () => { cancelled = true; };
  }, [user]);
  return user ? player : null;
}

// The site's only header (the divisions, the account and the menu) with its menu sheet, and the season's section
// links that the footer shares. `divisionHref` says where choosing a division leads on this page.
export function useSiteHeader({ divisionHref } = {}) {
  const { user, roles } = useAuth();
  const { seasonScope } = useLeague();
  const { divisions } = useDivisions({ publicOnly: true, withSeasons: true });
  const { pathname } = useLocation();
  const mine = useMyPlayer(user);
  const [sheet, setSheet] = useState(null);
  useEffect(() => { setSheet(null); }, [pathname]);

  const work = user ? workspaceLinks(roles) : [];
  const { division, season, sections } = seasonScope;
  const links = sectionLinks(sections, { division, season: season?.slug });
  const navigate = useNavigate();
  const choose = (slug) => navigate(divisionHref ? divisionHref(slug, divisions.find((d) => d.slug === slug)) : `/${slug}`);
  // A division opened by its registration link is in no public list; the picker still names it while it is shown.
  const record = seasonScope.divisionRecord;
  const shown = !record || divisions.some((d) => d.slug === record.slug) ? divisions : [{ ...record, seasons: [] }, ...divisions];
  const header = (
    <SiteBar className="sticky top-0 z-(--z-chrome)" lead={<DivisionPicker divisions={shown} currentSlug={division} onChoose={choose} />}>
      <AccountCell account={user ? { player: mine } : null} />
      <SheetCell open={sheet === 'menu'} onToggle={() => setSheet(sheet === 'menu' ? null : 'menu')} controls="sl-sheet-menu" />
    </SiteBar>
  );
  const item = (href, label, requiresLogin) => <Link key={label} className={sheetLink} to={href} aria-current={pathname === href.split('?')[0] ? 'page' : undefined} onClick={() => setSheet(null)}>{label}{requiresLogin && !user && <span className="ml-auto pl-3 text-note normal-case">Sign in</span>}</Link>;
  const sheets = (
    <>
      <Sheet id="sl-sheet-menu" label="Menu" underBar open={sheet === 'menu'} onClose={() => setSheet(null)}>
        <nav aria-label="Menu" className="grid">
          {item(division && season && pathname !== '/' ? seasonPath(division, season.slug) : '/', 'Home')}
          {links.map((l) => item(l.href, l.label, l.requiresLogin))}
        </nav>
        {work.length > 0 && (
          <nav aria-label="Your workspaces" className="grid border-t border-rule pt-4">
            <p className="m-0 text-label font-bold uppercase text-fg-secondary">Your workspaces</p>
            {work.map((l) => item(l.href, l.label))}
          </nav>
        )}
      </Sheet>
    </>
  );
  return { header, sheets, links, mine, open: Boolean(sheet) };
}
