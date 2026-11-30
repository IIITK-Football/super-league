/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useLeague } from '../../context/LeagueContext';
import { useApi } from '../../hooks/useApi';
import { Button, Crest, EmptyState, ErrorState, LeagueTable, PillTabs, ResultCard, SeasonSelect, Skeleton, Spotlight } from '../../components/ui';
import { Squad } from './Squad';

const ordinal = (n) => `${n}${['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) || n % 10 > 3 ? 0 : n % 10]}`;

export const toResult = (match) => ({
  id: match.id, date: match.date, minute: match.minute, status: match.status === 'forfeited' ? 'completed' : match.status,
  homeScore: match.home_score ?? 0, awayScore: match.away_score ?? 0,
  home: { name: match.home_team }, away: { name: match.away_team },
});

// The live or soonest match still to come, and the latest one played. `matches` come newest first.
export function nextAndLast(matches) {
  const open = matches.filter((m) => m.status === 'live' || m.status === 'scheduled');
  return { next: open.find((m) => m.status === 'live') ?? open.at(-1), last: matches.find((m) => m.status === 'completed' || m.status === 'forfeited') };
}

function Fixture({ label, match, action }) {
  const side = (name) => (
    <span className="grid min-w-0 justify-items-center gap-2"><Crest name={name} size={48} /><b className="display line-clamp-2 text-center text-label">{name}</b></span>
  );
  const day = new Date(match.date);
  const played = match.status !== 'scheduled';
  return (
    <section aria-label={label} className="grid gap-3 rounded-card bg-surface-card p-4">
      <h2 className="m-0 border-b border-rule pb-2 text-label font-bold uppercase text-fg-secondary">{label}</h2>
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
        {side(match.home_team)}
        <span className="grid justify-items-center">
          <span className="text-note font-bold uppercase text-fg-secondary">{day.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</span>
          <span className={`display-italic text-score ${played ? 'text-accent' : 'text-fg'}`}>
            {played ? `${match.home_score ?? 0} - ${match.away_score ?? 0}` : day.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
          </span>
        </span>
        {side(match.away_team)}
      </div>
      {action}
    </section>
  );
}

const leaderRows = (players, key, club) => [...players].filter((p) => p[key] > 0).sort((a, b) => b[key] - a[key] || a.name.localeCompare(b.name)).slice(0, 5)
  .map((p) => ({
    key: p.id, title: p.name, sub: p.position, stat: p[key], club, player: p,
    crest: <Crest name={club.name} logoUrl={club.logoUrl} color={club.color} size={35} />,
  }));

// One club's season: where it stands, what is next, the squad and who leads it.
export function ClubPage({ team, players, standings, onBack }) {
  const { seasonScope, setSeasonSlug } = useLeague();
  const matches = useApi(`/teams/${team.id}/matches`);
  const club = { name: team.name, logoUrl: team.logo_url, color: team.team_color };
  const table = standings ?? [];
  const row = table.find((r) => r.teamId === team.id);
  const list = matches.data?.data ?? [];
  const { next, last } = nextAndLast(list);
  const [tab, setTab] = useState('squad');

  // The club's colour is only an accent: the light on its stages and a short rule under its name.
  return (
    <div className="grid gap-4" style={team.team_color ? { '--club': team.team_color } : undefined}>
      <Button onClick={onBack} className="justify-self-start"><ArrowLeft aria-hidden="true" className="size-4" />All clubs</Button>
      <header className="stage flex items-center gap-4 rounded-card p-4 laptop:gap-6 laptop:p-6">
        <Crest name={team.name} logoUrl={team.logo_url} color={team.team_color} size={96} />
        <div className="min-w-0">
          <h1 className="display-italic m-0 break-words text-h1 leading-none laptop:text-h1-lg">{team.name}</h1>
          <p className="m-0 mt-2 text-base text-fg-muted">
            {row && row.stats.matchesPlayed > 0 ? <><b className="text-fg">{ordinal(row.rank)}</b> · {row.stats.points} points · {row.stats.won}W {row.stats.drawn}D {row.stats.lost}L</> : 'No matches played yet'}
          </p>
          {team.team_color && <span aria-hidden="true" className="mt-3 block h-[3px] w-16 rounded-pill bg-(--club)" />}
        </div>
      </header>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PillTabs tabs={[{ key: 'squad', label: 'Squad' }, { key: 'matches', label: 'Matches' }]} value={tab} onChange={setTab} label="Club" idPrefix="club" />
        <SeasonSelect seasons={seasonScope.seasons} value={seasonScope.season?.slug} onChange={(slug) => setSeasonSlug(slug, seasonScope.division)} />
      </div>

      <div role="tabpanel" id={`club-panel-${tab}`} aria-labelledby={`club-tab-${tab}`} className="grid gap-4">
        {tab === 'squad' ? (
          <>
            <Squad key={`${team.id}/${seasonScope.season?.id}`} players={players} club={club} />
            <div className="grid items-start gap-4 laptop:grid-cols-2">
              <Spotlight title="Top scorers" titleAs="h2" statLabel="goals" empty="No goals recorded yet." rows={leaderRows(players, 'goals', club)} />
              <Spotlight title="Assists" titleAs="h2" statLabel="assists" empty="No assists recorded yet." rows={leaderRows(players, 'assists', club)} />
            </div>
          </>
        ) : (
          <>
            <div className="grid items-start gap-4 laptop:grid-cols-2">
              <div className="grid gap-4">
                {matches.loading ? <Skeleton shape="card" count={2} label="Loading matches" />
                  : matches.failure ? <ErrorState thing="the matches" onRetry={matches.refetch} />
                    : !list.length ? <EmptyState body="No matches found." />
                      : <>
                        {next && <Fixture label={next.status === 'live' ? 'Playing now' : 'Next gameday'} match={next} action={<Button variant="primary" href={`/matches/${next.id}`} arrow>Match centre</Button>} />}
                        {last && <Fixture label="Last game" match={last} action={<Button href={`/matches/${last.id}`} arrow>Match report</Button>} />}
                      </>}
              </div>
              <LeagueTable rows={table} compact mine={team.id} href={(r) => `/teams?division=${seasonScope.division}&team=${r.teamId}`} />
            </div>
            {list.map((match) => (
              <div key={match.id} className="grid gap-1">
                <span className="text-label font-bold uppercase text-fg-secondary">{new Date(match.date).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</span>
                <ResultCard href={`/matches/${match.id}`} match={toResult(match)} />
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
