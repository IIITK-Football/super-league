/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The public home page of the selected division, built from the design system. /design shows the same page. This file
// holds what the whole page shares; each section below the video is its own file in sections/, shown only when the
// season enables it. A new section is a new file and one line here.
import { useEffect } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useLeague } from '../../context/LeagueContext';
import { useApi, useLiveApi } from '../../hooks/useApi';
import { useSiteHeader } from '../../components/site/useSiteHeader';
import { Button, EmptyState, ErrorState, Footer, NowBar, SeasonSelect, SectionHead, Showcase, Skeleton, nowMatches } from '../../components/ui';
import { seasonPath, sectionPath } from '../../lib/routes';
import { shapeMatches, teamIndex } from './divisionData';
import { FOOTAGE } from './footage';
import { Block } from './sections/Frame';
import { NewsSection } from './sections/NewsSection';
import { StatsCentre } from './sections/StatsCentre';
import { FantasySection } from './sections/FantasySection';
import { RegistrationSection } from './sections/RegistrationSection';

// The video, the carousel's `stories` and the division marked current come from the dictator's settings.
export function DivisionHome({ footage = FOOTAGE, stories, currentDivision, startDocked }) {
  // /<division>/<season> chooses the division and season; the site's own home (/) shows the division the dictator set.
  const { division: wanted, season: wantedSeason } = useParams();
  const navigate = useNavigate();
  const { setDivision, setSeasonSlug, seasonScope } = useLeague();
  useEffect(() => { if (wanted) setDivision(wanted); }, [wanted, setDivision]);
  useEffect(() => { if (wanted) setSeasonSlug(wantedSeason ?? null, wanted); }, [wanted, wantedSeason, setSeasonSlug]);

  const { division, season, seasons, sections, divisionRecord } = seasonScope;
  const user = useAuth()?.user;
  const on = (key) => sections.some((section) => section.key === key && section.enabled && (!section.requiresLogin || user));
  // Choosing a season puts it in the address, so the page can be shared; the site's own home (/) just selects it.
  const chooseSeason = (slug) => (wanted ? navigate(seasonPath(division, slug)) : setSeasonSlug(slug, division));
  const dashboard = useApi('/home/dashboard');
  const standings = useLiveApi('/standings');
  const teamsLocked = !user && sections.some((section) => section.key === 'teams' && section.requiresLogin);
  const teams = useApi(teamsLocked ? null : '/teams');
  const { header, sheets, links } = useSiteHeader({
    currentDivision,
    divisionHref: (slug, next) => (next?.landing_season ? seasonPath(slug, next.landing_season) : `/${slug}`),
  });

  const clubs = teamIndex(teams.data?.data, standings.data?.data?.standings);
  const matches = shapeMatches(standings.data?.data?.bracketMatches, clubs);
  const now = nowMatches(matches);
  const labelOf = (key) => sections.find((s) => s.key === key)?.label;
  const href = (key) => links.find((l) => l.key === key)?.href ?? '#';
  // The opening stays mounted while a division loads, so switching divisions never replays it.
  const missing = seasonScope.ready && (seasonScope.error || !divisionRecord);

  // A season reachable only by its registration link has no home page: the site's home opens instead.
  if (wanted && seasonScope.ready && seasonScope.registrationOnly) return <Navigate to="/" replace />;

  const band = on('fixtures') && <NowBar kind={now.kind} matches={now.matches} allHref={href('fixtures')}
    loading={standings.loading && !standings.data} refreshing={standings.refreshing} staleSince={standings.staleSince} />;

  return (
    <div className="bg-surface-page">
      <Showcase footage={footage} logo={divisionRecord ? divisionRecord.logo_url || null : undefined} header={header} band={band} startDocked={startDocked}>
        {!seasonScope.ready && <Block><Skeleton shape="table" label="Loading the division" /></Block>}
        {missing && <Block><ErrorState thing="the division" /></Block>}
        {season && on('registration') && <RegistrationSection key={`${division}/${season.slug}`} href={sectionPath(division, season.slug, 'registration')} />}
        {on('news') && <NewsSection label={labelOf('news')} href={href('news')} stories={stories} />}
        <StatsCentre division={division} season={season} seasons={seasons}
          on={on} labelOf={labelOf} href={href} clubs={clubs} matches={matches} standings={standings}
          quietGoals={band && now.kind === 'live' ? now.matches.slice(0, 2).map((match) => match.id) : undefined} />
        {seasonScope.ready && divisionRecord && !season && (
          <Block>
            <SectionHead title={divisionRecord.name} placement="title-block"
              action={<SeasonSelect seasons={seasons} value="" onChange={chooseSeason} />} />
            <EmptyState body={seasonScope.seasonMissing ? `There is no season "${seasonScope.requestedSeasonSlug}" in ${divisionRecord.name}. Choose one above.`
              : seasons.length ? 'Choose a season above.' : 'No public seasons yet.'}
              action={seasonScope.seasonMissing && seasonScope.currentSeason ? <Button href={seasonPath(division, seasonScope.currentSeason.slug)}>Go to the current season</Button> : null} />
          </Block>
        )}
        {on('fantasy') && <FantasySection label={labelOf('fantasy')} href={href('fantasy')} request={dashboard} clubs={clubs} division={division} season={season} seasons={seasons} />}
        <Footer divisionName={divisionRecord?.name} links={links}
          teams={[...clubs.byId.values()].map((t) => ({ ...t, href: href('teams') }))} />
      </Showcase>

      {sheets}
    </div>
  );
}
