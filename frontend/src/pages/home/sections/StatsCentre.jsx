/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The Stats centre: the table, fixtures, player and team boards of the selected season.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useApi, useLiveApi } from '../../../hooks/useApi';
import { clubPath } from '../../../lib/routes';
import {
  LeagueTable, MatchDays, PillTabs, SeasonSelect, SectionHead,
} from '../../../components/ui';
import { shapeMatches, teamIndex } from '../divisionData';
import { PlayerBoards, TeamBoards } from './boards';
import { Block, Loaded } from './Frame';
import { useSectionSeason } from './sectionSeason';

const MoreLink = ({ to, children }) => (
  <Link to={to} className="inline-flex min-h-target items-center gap-1 justify-self-center text-label font-bold uppercase text-fg-secondary no-underline hover:text-fg">
    {children}<ArrowRight aria-hidden="true" className="size-4" />
  </Link>
);

export function StatsCentre({ division, season, seasons, on, labelOf, href, clubs: pageClubs, matches: pageMatches, standings: pageStandings, quietGoals }) {
  // Its own season: another one is fetched here for this section only.
  const own = useSectionSeason(division, season, seasons);
  const scoped = (path) => (own.query ? `${path}${path.includes('?') ? '&' : '?'}${own.query}` : path);
  const leaders = useApi(on('stats') ? scoped('/leaderboard') : null);
  const otherStandings = useLiveApi(own.query ? scoped('/standings') : null);
  const otherTeams = useApi(own.query ? scoped('/teams') : null);
  const standings = own.query ? otherStandings : pageStandings;
  const clubs = own.query ? teamIndex(otherTeams.data?.data, otherStandings.data?.data?.standings) : pageClubs;
  const matches = own.query ? shapeMatches(otherStandings.data?.data?.bracketMatches, clubs, null) : pageMatches;
  const shown = own.shown;
  const scope = { division, season: shown?.slug };

  const [tab, setTab] = useState('stats');
  const table = standings.data?.data?.standings ?? [];

  const tabs = [
    { key: 'stats', label: 'Player stats', hidden: !on('stats') },
    { key: 'standings', label: labelOf('standings') ?? 'Table', hidden: !on('standings') },
    { key: 'fixtures', label: labelOf('fixtures') ?? 'Fixtures', hidden: !on('fixtures') },
    { key: 'teams', label: 'Team stats', hidden: !on('stats') },
  ];
  const shownTab = tabs.find((t) => t.key === tab && !t.hidden)?.key ?? tabs.find((t) => !t.hidden)?.key;

  if (!shownTab) return null;
  return (
    <Block>
      <SectionHead title="Stats centre" placement="title-block" className="mb-0 border-b-0 pb-0" />
      <div className="mb-5 mt-3 flex border-b border-outline pb-4">
        <SeasonSelect seasons={seasons} value={own.slug} onChange={own.choose} />
      </div>
      <PillTabs tabs={tabs} value={shownTab} onChange={setTab} label="Season statistics" idPrefix="division" className="mb-5" />
      <div role="tabpanel" id={`division-panel-${shownTab}`} aria-labelledby={`division-tab-${shownTab}`} className="grid gap-4">
        {shownTab === 'standings' && <Loaded request={standings} thing="the table" shape="table">{() => <>
          <LeagueTable rows={table} href={(row) => clubPath(division, shown?.slug, row.teamId)} />
          <MoreLink to={href('standings')}>Full table</MoreLink>
        </>}</Loaded>}
        {shownTab === 'fixtures' && (
          <Loaded request={standings} thing="fixtures" shape="card">{() => <>
            <MatchDays matches={matches} scope={shown?.id} quietGoals={own.query ? undefined : quietGoals} />
            <MoreLink to={href('fixtures')}>All fixtures</MoreLink>
          </>}</Loaded>
        )}
        {shownTab === 'stats' && (
          <Loaded request={leaders} thing="the leaderboard" shape="boards">{(data) => (
            <PlayerBoards leaders={data} seasonId={shown?.id} clubs={clubs} scope={scope} more={{ href: href('stats') }} />
          )}</Loaded>
        )}
        {shownTab === 'teams' && (
          <Loaded request={standings} thing="the leaderboard" shape="row">{() => (
            <TeamBoards table={table} seasonId={shown?.id} clubs={clubs} scope={scope} more={{ href: href('stats') }} />
          )}</Loaded>
        )}
      </div>
    </Block>
  );
}
