/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The public home page of the selected division, built from the design system. /design shows the same page. This file
// holds what the whole page shares; each section below the video is its own file in sections/, shown only when the
// season enables it. A new section is a new file and one line here.
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useLeague } from '../../context/LeagueContext';
import { useApi } from '../../hooks/useApi';
import { useDivisions } from '../../hooks/useDivisions';
import { supabase } from '../../lib/supabase';
import FutCard from '../../components/players/FutCard';
import {
  Button, ErrorState, Footer, NowBar, RegionBar, Sheet, Showcase, Skeleton, nowMatches, sectionLinks, sheetLink,
} from '../../components/ui';
import { shapeMatches, teamIndex } from './divisionData';
import { FOOTAGE } from './footage';
import { Block } from './sections/Frame';
import { NewsSection } from './sections/NewsSection';
import { StatsCentre } from './sections/StatsCentre';
import { FantasySection } from './sections/FantasySection';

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

// The video, the carousel's `stories` and the division marked current come from the dictator's settings.
export function DivisionHome({ footage = FOOTAGE, stories, currentDivision }) {
  const [params] = useSearchParams();
  const { user, profile } = useAuth();
  const { setDivision, setSeasonSlug, seasonScope } = useLeague();
  const wanted = params.get('division');
  useEffect(() => { if (wanted) setDivision(wanted); }, [wanted, setDivision]);

  const { divisions } = useDivisions({ publicOnly: true });
  const { division, season, seasons, sections, divisionRecord } = seasonScope;
  const dashboard = useApi('/home/dashboard');
  const standings = useApi('/standings');
  const teams = useApi('/teams');
  const mine = useMyPlayer(user);
  const [sheet, setSheet] = useState(null);

  const clubs = teamIndex(teams.data?.data, standings.data?.data?.standings);
  const matches = shapeMatches(standings.data?.data?.bracketMatches, clubs, dashboard.data?.data?.liveMatch);
  const now = nowMatches(matches);
  const links = sectionLinks(sections, { division, season: season?.slug });
  const on = (key) => sections.some((s) => s.key === key && s.enabled);
  const labelOf = (key) => sections.find((s) => s.key === key)?.label;
  const href = (key) => links.find((l) => l.key === key)?.href ?? '#';
  // The opening stays mounted while a division loads, so switching divisions never replays it.
  const missing = seasonScope.ready && (seasonScope.error || !divisionRecord);

  const header = (
    <RegionBar divisions={divisions.map((d) => ({ ...d, is_current: d.slug === currentDivision }))} currentSlug={division} account={user ? { player: mine } : null} open={sheet} onOpen={setSheet}
      divisionHref={(slug) => `?${new URLSearchParams({ ...Object.fromEntries(params), division: slug })}`} />
  );
  const band = on('fixtures') && <NowBar kind={now.kind} matches={now.matches} allHref={href('fixtures')} matchHref={(m) => `/matches/${m.id}`} loading={standings.loading} />;

  return (
    <div className="bg-surface-page">
      <Showcase footage={footage} header={header} band={band}>
        {!seasonScope.ready && <Block><Skeleton shape="table" label="Loading the division" /></Block>}
        {missing && <Block><ErrorState thing="the division" /></Block>}
        {on('news') && <NewsSection label={labelOf('news')} href={href('news')} stories={stories} />}
        <StatsCentre division={division} season={season} seasons={seasons} setSeasonSlug={setSeasonSlug}
          on={on} labelOf={labelOf} href={href} clubs={clubs} matches={matches} standings={standings} />
        {on('fantasy') && <FantasySection label={labelOf('fantasy')} href={href('fantasy')} request={dashboard} clubs={clubs} />}
        <Footer divisionName={divisionRecord?.name} links={links}
          teams={[...clubs.byId.values()].map((t) => ({ ...t, href: href('teams') }))} />
      </Showcase>

      <Sheet id="sl-sheet-menu" label="Menu" open={sheet === 'menu'} onClose={() => setSheet(null)}>
        <nav aria-label="Menu" className="grid">
          <a className={sheetLink} href={`/${division}`}>{divisionRecord?.name ?? 'Division'} home</a>
          {links.map((l) => <a key={l.key} className={sheetLink} href={l.href}>{l.label}</a>)}
        </nav>
      </Sheet>
      <Sheet id="sl-sheet-account" label="Account" open={sheet === 'account'} onClose={() => setSheet(null)}>
        {user ? (
          <div className="grid justify-items-start gap-4">
            {mine && <FutCard player={mine} size={150} />}
            <p className="display-italic m-0 text-h1">{profile?.nickname}</p>
            <nav aria-label="Account" className="grid">
              <a className={sheetLink} href={href('fantasy')}>{labelOf('fantasy') ?? 'Fantasy'}</a>
              <a className={sheetLink} href="/profile">Profile</a>
            </nav>
          </div>
        ) : (
          <div className="grid justify-items-start gap-4">
            <Button variant="primary" href="/login" arrow>Sign in</Button>
          </div>
        )}
      </Sheet>
    </div>
  );
}
