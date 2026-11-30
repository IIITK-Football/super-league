import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useLeague } from '../../context/LeagueContext';
import { useDivisions } from '../../hooks/useDivisions';
import { supabase } from '../../lib/supabase';
import FutCard from '../players/FutCard';
import { Button, RegionBar, Sheet, sectionLinks, sheetLink } from '../ui';
import { workspaceLinks } from './siteLinks';

// The signed-in account's own card, on their profile.
const PLAYER_CARD = '/profile#player-card';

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

// The site's only header (the divisions, the account and the menu) with its two sheets, and the season's section
// links that the footer shares. `divisionHref` says where choosing a division leads on this page.
export function useSiteHeader({ divisionHref, currentDivision } = {}) {
  const { user, profile, roles } = useAuth();
  const { seasonScope } = useLeague();
  const { divisions } = useDivisions({ publicOnly: true });
  const { pathname } = useLocation();
  const mine = useMyPlayer(user);
  const [sheet, setSheet] = useState(null);
  useEffect(() => { setSheet(null); }, [pathname]);

  const work = user ? workspaceLinks(roles) : [];
  const { division, season, sections } = seasonScope;
  const links = sectionLinks(sections, { division, season: season?.slug });
  const fantasy = links.find((l) => l.key === 'fantasy');
  const header = (
    <RegionBar divisions={divisions.map((d) => ({ ...d, is_current: d.slug === currentDivision }))} currentSlug={division}
      account={user ? { player: mine } : null} open={sheet} onOpen={setSheet} divisionHref={divisionHref} />
  );
  const item = (href, label) => <Link key={label} className={sheetLink} to={href} aria-current={pathname === href.split('?')[0] ? 'page' : undefined} onClick={() => setSheet(null)}>{label}</Link>;
  const sheets = (
    <>
      <Sheet id="sl-sheet-menu" label="Menu" open={sheet === 'menu'} onClose={() => setSheet(null)}>
        <nav aria-label="Menu" className="grid">
          {item(division && pathname !== '/' ? `/?division=${division}` : '/', 'Home')}
          {links.map((l) => item(l.href, l.label))}
          {item('/wc', 'World Cup')}
        </nav>
        {work.length > 0 && (
          <nav aria-label="Your workspaces" className="grid border-t border-rule pt-4">
            <p className="m-0 text-label font-bold uppercase text-fg-secondary">Your workspaces</p>
            {work.map((l) => item(l.href, l.label))}
          </nav>
        )}
      </Sheet>
      <Sheet id="sl-sheet-account" label="Account" open={sheet === 'account'} onClose={() => setSheet(null)}>
        {user ? (
          <div className="grid justify-items-start gap-4">
            {mine && (
              <Link to={PLAYER_CARD} onClick={() => setSheet(null)} aria-label="Open your player card" className="block transition-[scale] duration-600 ease-out-expo motion-safe:hover:scale-[1.04]">
                <FutCard player={mine} size={150} />
              </Link>
            )}
            <p className="display-italic m-0 text-h1">{profile?.nickname}</p>
            <nav aria-label="Account" className="grid">
              {item(PLAYER_CARD, 'Player card')}
              {fantasy && item(fantasy.href, fantasy.label)}
              {item('/profile', 'Profile')}
              {work.map((l) => item(l.href, l.label))}
            </nav>
          </div>
        ) : (
          <div className="grid justify-items-start gap-4">
            <Button variant="primary" href="/login" arrow>Sign in</Button>
          </div>
        )}
      </Sheet>
    </>
  );
  return { header, sheets, links, mine };
}
