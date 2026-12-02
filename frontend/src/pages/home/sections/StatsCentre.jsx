/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The Stats centre: the table, fixtures, player and team boards of the selected season.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useApi } from '../../../hooks/useApi';
import {
  LeagueTable, MatchDays, PillTabs, SeasonSelect, SectionHead,
} from '../../../components/ui';
import { PlayerBoards, TeamBoards } from './boards';
import { Block, Loaded } from './Frame';

const MoreLink = ({ to, children }) => (
  <Link to={to} className="inline-flex min-h-target items-center gap-1 justify-self-center text-label font-bold uppercase text-fg-secondary no-underline hover:text-fg">
    {children}<ArrowRight aria-hidden="true" className="size-4" />
  </Link>
);

export function StatsCentre({ division, season, seasons, setSeasonSlug, on, labelOf, href, clubs, matches, standings }) {
  const schedule = useApi('/schedule?limit=100');
  const leaders = useApi('/leaderboard');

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
      <SectionHead title="Stats centre" placement="title-block"
        action={<SeasonSelect seasons={seasons} value={season?.slug} onChange={(slug) => setSeasonSlug(slug, division)} />} />
      <PillTabs tabs={tabs} value={shownTab} onChange={setTab} label="Season statistics" idPrefix="division" className="mb-5" />
      <div role="tabpanel" id={`division-panel-${shownTab}`} aria-labelledby={`division-tab-${shownTab}`} className="grid gap-4">
        {shownTab === 'standings' && <Loaded request={standings} thing="the table" shape="table">{() => <>
          <LeagueTable rows={table} href={() => href('teams')} />
          <MoreLink to={href('standings')}>Full table</MoreLink>
        </>}</Loaded>}
        {shownTab === 'fixtures' && (
          <Loaded request={schedule.failure ? schedule : standings} thing="fixtures" shape="card">{() => <>
            <MatchDays matches={matches} scope={season?.id} />
            <MoreLink to={href('fixtures')}>All fixtures</MoreLink>
          </>}</Loaded>
        )}
        {shownTab === 'stats' && (
          <Loaded request={leaders} thing="the leaderboard" shape="boards">{(data) => (
            <PlayerBoards leaders={data} seasonId={season?.id} clubs={clubs} clubHref={(id) => `${href('teams')}&team=${id}`} more={{ href: href('stats') }} />
          )}</Loaded>
        )}
        {shownTab === 'teams' && (
          <Loaded request={standings} thing="the leaderboard" shape="row">{() => (
            <TeamBoards table={table} seasonId={season?.id} clubs={clubs} href={() => href('teams')} more={{ href: href('stats') }} />
          )}</Loaded>
        )}
      </div>
    </Block>
  );
}
