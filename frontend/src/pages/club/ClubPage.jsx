/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useLeague } from '../../context/LeagueContext';
import { useLiveApi } from '../../hooks/useApi';
import { Button, Crest, ErrorState, LeagueTable, MatchDays, PillTabs, SeasonSelect, Skeleton, Spotlight, StaleNote } from '../../components/ui';
import { staleClass } from '../../components/ui/useStaleWhileLoading';
import { pickClock } from '../../lib/matchClock';
import { clubPath, inSeason, playerPath } from '../../lib/routes';
import { Squad } from './Squad';

const ordinal = (n) => `${n}${['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) || n % 10 > 3 ? 0 : n % 10]}`;

export const toResult = (match) => ({
  id: match.id, date: match.date, minute: match.minute, status: match.status === 'forfeited' ? 'completed' : match.status,
  homeScore: match.home_score ?? 0, awayScore: match.away_score ?? 0,
  homePenalties: match.home_penalties, awayPenalties: match.away_penalties,
  home: { name: match.home_team }, away: { name: match.away_team },
  clock: match.status === 'live' ? pickClock(match) : null,
});

const leaderRows = (players, key, club, href) => [...players].filter((p) => p[key] > 0).sort((a, b) => b[key] - a[key] || a.name.localeCompare(b.name)).slice(0, 5)
  .map((p) => ({
    key: p.id, title: p.name, sub: p.position, stat: p[key], club, player: p, href: href(p.id),
    crest: <Crest name={club.name} logoUrl={club.logoUrl} color={club.color} size={35} />,
  }));

// One club's season: where it stands, what is next, the squad and who leads it.
export function ClubPage({ team, players, standings, playerId, onBack }) {
  const { seasonScope, setSeasonSlug } = useLeague();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [tab, setTab] = useState('squad');
  const matches = useLiveApi(tab === 'matches' ? `/teams/${team.id}/matches` : null);
  const playerHref = (id) => playerPath(seasonScope.division, seasonScope.season?.slug, team.id, id);
  const club = { name: team.name, logoUrl: team.logo_url, color: team.team_color };
  const table = standings ?? [];
  const row = table.find((r) => r.teamId === team.id);
  const list = matches.data?.data ?? [];

  // The club's colour is only an accent: the light on its stages and a short rule under its name.
  return (
    <div className="grid gap-4" style={team.team_color ? { '--club': team.team_color } : undefined}>
      <Button onClick={onBack} className="justify-self-start"><ArrowLeft aria-hidden="true" className="size-4" />All clubs</Button>
      <header className="stage flex items-center gap-4 rounded-card p-4 laptop:gap-6 laptop:p-6">
        <Crest name={team.name} logoUrl={team.logo_url} color={team.team_color} size={96} />
        <div className="min-w-0">
          {/* A long club name stays whole beside the crest on a phone. */}
          <h1 className="display-italic m-0 break-words text-xl leading-tight sm:text-h1 laptop:text-h1-lg">{team.name}</h1>
          <p className="m-0 mt-2 text-base text-fg-muted">
            {row && row.stats.matchesPlayed > 0 ? <><b className="text-fg">{ordinal(row.rank)}</b> · {row.stats.points} points · {row.stats.won}W {row.stats.drawn}D {row.stats.lost}L</> : 'No matches played yet'}
          </p>
          {team.team_color && <span aria-hidden="true" className="mt-3 block h-[3px] w-16 rounded-pill bg-(--club)" />}
        </div>
      </header>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PillTabs tabs={[{ key: 'squad', label: 'Squad' }, { key: 'matches', label: 'Matches' }]} value={tab} onChange={setTab} label="Club" idPrefix="club" />
        <SeasonSelect divisionName={seasonScope.divisionRecord?.name} seasons={seasonScope.seasons} value={seasonScope.season?.slug} onChange={(slug) => { setSeasonSlug(slug, seasonScope.division); navigate(inSeason(pathname, seasonScope.division, slug)); }} />
      </div>

      <div role="tabpanel" id={`club-panel-${tab}`} aria-labelledby={`club-tab-${tab}`} className="grid gap-4">
        {tab === 'squad' ? (
          <>
            <Squad key={`${team.id}/${seasonScope.season?.id}/${playerId}`} players={players} club={club} playerId={playerId} />
            <div className="grid items-start gap-4 laptop:grid-cols-2">
              <Spotlight title="Top scorers" titleAs="h2" statLabel="goals" empty="No goals recorded yet." rows={leaderRows(players, 'goals', club, playerHref)} />
              <Spotlight title="Assists" titleAs="h2" statLabel="assists" empty="No assists recorded yet." rows={leaderRows(players, 'assists', club, playerHref)} />
            </div>
          </>
        ) : (
          <>
            {matches.loading && !matches.data ? <Skeleton shape="card" label="Loading matches" />
              : matches.failure && !matches.data ? <ErrorState thing="the matches" onRetry={matches.refetch} />
                : <div className={`grid gap-4 ${staleClass(matches.refreshing)}`}>
                  {matches.staleSince && <StaleNote since={matches.staleSince} />}
                  <MatchDays matches={list.map(toResult)} scope={`${team.id}/${seasonScope.season?.id}`} empty="No matches found." />
                </div>}
            <LeagueTable rows={table} compact mine={team.id} href={(r) => clubPath(seasonScope.division, seasonScope.season?.slug, r.teamId)} />
          </>
        )}
      </div>
    </div>
  );
}
