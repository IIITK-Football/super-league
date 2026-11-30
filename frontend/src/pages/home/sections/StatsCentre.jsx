/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// The Stats centre: the table, fixtures, player and team boards of the selected season.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useApi } from '../../../hooks/useApi';
import { supabase } from '../../../lib/supabase';
import {
  Crest, DayStepper, ErrorState, LeagueTable, Leaderboard, PillTabs, ResultCard, SeasonSelect, SectionHead,
  Spotlight, EmptyState, matchDays, openingDay,
} from '../../../components/ui';
import { fairPlay } from '../divisionData';
import { Block, Loaded } from './Frame';

const MoreLink = ({ to, children }) => (
  <Link to={to} className="inline-flex min-h-target items-center gap-1 justify-self-center text-label font-bold uppercase text-fg-secondary no-underline hover:text-fg">
    {children}<ArrowRight aria-hidden="true" className="size-4" />
  </Link>
);

function useFutPlayer(id, seasonId) {
  const [player, setPlayer] = useState({ id: null, value: undefined });
  useEffect(() => {
    if (!id || !seasonId) return undefined;
    let cancelled = false;
    fetch(`/api/players/${id}?season_id=${seasonId}`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((r) => { if (!cancelled) setPlayer({ id, value: r?.data ?? null }); });
    return () => { cancelled = true; };
  }, [id, seasonId]);
  return player.id === id ? player.value : undefined;
}

function useCards(seasonId) {
  const [state, setState] = useState({ loading: true, rows: [], error: null, attempt: 0 });
  useEffect(() => {
    if (!seasonId) return undefined;
    let cancelled = false;
    supabase.from('match_events').select('kind, team_id, matches!inner(season_id)')
      .eq('matches.season_id', seasonId).is('voided_at', null).in('kind', ['yellow', 'red'])
      .then(({ data, error }) => { if (!cancelled) setState((s) => ({ ...s, loading: false, rows: data || [], error })); });
    return () => { cancelled = true; };
  }, [seasonId, state.attempt]);
  return { ...state, refetch: () => setState((s) => ({ ...s, loading: true, attempt: s.attempt + 1 })) };
}

export function StatsCentre({ division, season, seasons, setSeasonSlug, on, labelOf, href, clubs, matches, standings }) {
  const schedule = useApi('/schedule?limit=100');
  const leaders = useApi('/leaderboard');
  const cards = useCards(season?.id);

  const [tab, setTab] = useState('standings');
  const [day, setDay] = useState({ season: null, at: null });
  const days = matchDays(matches);
  const dayAt = day.season === season?.id && day.at !== null ? day.at : openingDay(days);
  const scorers = leaders.data?.data?.topScorers ?? [];
  const assisters = leaders.data?.data?.topAssists ?? [];
  const topScorerCard = useFutPlayer(scorers[0]?.id, season?.id);
  const topAssistCard = useFutPlayer(assisters[0]?.id, season?.id);

  const playerRows = (list, key, card) => list.filter((p) => p[key] > 0).slice(0, 5).map((p, i) => {
    const club = clubs.byName.get(p.club);
    return {
      key: p.id, title: p.name, sub: p.club, stat: p[key], href: href('stats'), color: club?.color,
      player: i === 0 ? card : undefined,
      crest: <Crest name={p.club} logoUrl={club?.logoUrl} color={club?.color} size={35} />,
    };
  });
  const clubRow = (team, stat, sub) => ({
    key: team.id, title: team.name, sub, stat, href: href('teams'),
    crest: <Crest name={team.name} logoUrl={team.logoUrl} color={team.color} size={35} />,
  });
  const table = standings.data?.data?.standings ?? [];
  const played = table.filter((r) => r.stats.matchesPlayed > 0);
  // While a division switches, the table can arrive before its clubs; the table's own name stands in.
  const clubOf = (teamId) => clubs.byId.get(teamId) ?? { id: teamId, name: table.find((r) => r.teamId === teamId)?.teamName ?? '' };


  const tabs = [
    { key: 'standings', label: labelOf('standings') ?? 'Table', hidden: !on('standings') },
    { key: 'fixtures', label: labelOf('fixtures') ?? 'Fixtures', hidden: !on('fixtures') },
    { key: 'stats', label: 'Player stats', hidden: !on('stats') },
    { key: 'teams', label: 'Team stats', hidden: !on('stats') },
  ];
  const shownTab = tabs.find((t) => t.key === tab && !t.hidden)?.key ?? tabs.find((t) => !t.hidden)?.key;

  if (!shownTab) return null;
  return (
    <Block>
      <SectionHead title="Stats centre" placement="title-block"
        action={seasons.length > 1 ? <SeasonSelect seasons={seasons} value={season?.slug} onChange={(slug) => setSeasonSlug(slug, division)} /> : null} />
      <PillTabs tabs={tabs} value={shownTab} onChange={setTab} label="Season statistics" idPrefix="division" className="mb-5" />
      <div role="tabpanel" id={`division-panel-${shownTab}`} aria-labelledby={`division-tab-${shownTab}`} className="grid gap-4">
        {shownTab === 'standings' && <Loaded request={standings} thing="the table" shape="table">{() => <>
          <LeagueTable rows={table} href={() => href('teams')} />
          <MoreLink to={href('standings')}>Full table</MoreLink>
        </>}</Loaded>}
        {shownTab === 'fixtures' && (
          <Loaded request={schedule.failure ? schedule : standings} thing="fixtures" shape="card">{() => (days.length ? <>
            <DayStepper days={days} value={dayAt} onChange={(at) => setDay({ season: season?.id, at })} />
            {days[dayAt]?.matches.map((m) => <ResultCard key={m.id} match={m} href={`/matches/${m.id}`} />)}
            <MoreLink to={href('fixtures')}>All fixtures</MoreLink>
          </> : <EmptyState body="No fixtures this season." />)}</Loaded>
        )}
        {shownTab === 'stats' && (
          <Loaded request={leaders} thing="the leaderboard" shape="row">{() => (
            <div className="grid gap-4 laptop:grid-cols-2">
              <Spotlight title="Goals" more={{ href: href('stats') }} statLabel="goals" rows={playerRows(scorers, 'goalsScored', topScorerCard)} empty="No goals recorded yet." />
              <Spotlight title="Assists" more={{ href: href('stats') }} statLabel="assists" rows={playerRows(assisters, 'assists', topAssistCard)} empty="No assists recorded yet." />
            </div>
          )}</Loaded>
        )}
        {shownTab === 'teams' && (
          <Loaded request={standings} thing="the leaderboard" shape="row">{() => (
            <div className="grid gap-4 sm:grid-cols-2 laptop:grid-cols-3">
              <Leaderboard title="Goals scored" more={{ href: href('stats') }} statLabel="goals" empty="No goals recorded yet."
                rows={[...played].sort((a, b) => b.stats.goalsFor - a.stats.goalsFor).slice(0, 5).map((r) => clubRow(clubOf(r.teamId), r.stats.goalsFor, `${r.stats.matchesPlayed} played`))} />
              <Leaderboard title="Fewest conceded" more={{ href: href('stats') }} statLabel="conceded" empty="No completed matches yet."
                rows={[...played].sort((a, b) => a.stats.goalsAgainst - b.stats.goalsAgainst).slice(0, 5).map((r) => clubRow(clubOf(r.teamId), r.stats.goalsAgainst, `${r.stats.matchesPlayed} played`))} />
              {cards.error ? <ErrorState thing="the cards" onRetry={cards.refetch} /> : (
                <Leaderboard title="Fair play" more={{ href: href('stats') }} statLabel="penalty points" empty="No completed matches yet." className="sm:col-span-2 laptop:col-span-1"
                  rows={fairPlay(played.map((r) => r.teamId), cards.rows).slice(0, 5).map((f) => clubRow(clubOf(f.teamId), f.points, `${f.yellow} yellow · ${f.red} red`))} />
              )}
            </div>
          )}</Loaded>
        )}
      </div>
    </Block>
  );
}
