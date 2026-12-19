/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useCallback, useEffect, useState, useRef } from 'react';
import { MatchScore } from './ui/MatchScore';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { clubPath, playerPath, sectionPath } from '../lib/routes';
import { Button, Crest, EmptyState, ErrorState, LiveDot, PillTabs, Skeleton, StaleNote, clockSpoken, useMatchClock } from './ui';
import { fetchApi } from '../hooks/useApi';
import { loadMatchPage } from '../lib/matchPage';
import { MatchPitch } from './match/MatchPitch';
import { MatchTable, matchTableContent, useMatchStandings } from './match/MatchTable';
import { HeadToHead, useMeetings } from './match/HeadToHead';
import { badgesByPlayer } from './match/badges';
import { Timeline } from './match/Timeline';
import { Substitutions } from './match/Substitutions';
import { ScoreLines } from './match/ScoreLines';
import ShareMatch from './match/ShareMatch';
import { GoalBurst } from './celebrate/GoalBurst';
import { useLiveRead } from '../hooks/useLiveRead';
import { staleClass } from './ui/useStaleWhileLoading';

// `usePage`: the first load asks the API for everything in one call. Refreshes while the match is watched read the
// database directly, so a crowd following a live match does not spend the Worker's daily requests.
async function readTimeline(id, signal, usePage) {
  const page = usePage ? await loadMatchPage(id, signal) : null;
  if (page?.unavailable) return { unavailable: true };
  if (page) return { ...shapeTimeline(page.match, page.events, page.players, page.places), meetings: page.meetings ?? null };
  // The API could not answer: read the database directly.
  // The match and what happened in it (goals, cards, substitutions, missed penalties, half time) are read together; a
  // voided event is a correction and is never shown. An unpublished match shows neither.
  const [{ data: match, error: matchError }, { data: rawGoals, error: eventsError }] = await Promise.all([
    supabase
      .from('matches')
      .select('id, season_id, status, date, home_score, away_score, home_penalties, away_penalties, minute, period, half_minutes, extra_half_minutes, added_minutes, period_started_at, period_elapsed_seconds, live_deadline_at, result_kind, result_reason, home_team_id, away_team_id, home:teams!home_team_id(name, short_name, logo_url), away:teams!away_team_id(name, short_name, logo_url), season:seasons!inner(slug, section_flags, division:divisions!inner(id, slug))')
      .eq('id', id)
      .eq('season.visibility', 'public').is('season.archived_at', null)
      .eq('season.division.visibility', 'public').is('season.division.archived_at', null)
      .abortSignal(signal).single(),
    supabase
      .from('match_events')
      .select('id, team_id, kind, player_id, assist_player_id, detail, kick_order, kick_scored, minute, added_minute, created_at')
      .eq('match_id', id)
      .is('voided_at', null).abortSignal(signal),
  ]);

  if (matchError?.code !== 'PGRST116' && matchError) throw matchError;
  if (!match?.season?.section_flags?.fixtures) {
    return { unavailable: true };
  }
  if (eventsError) throw eventsError;

  // The players in this match, with their number and position in the match's season (a roster place).
  const ids = [...new Set((rawGoals || []).flatMap((g) => [g.player_id, g.assist_player_id]).filter(Boolean))];
  const [{ data: cards, error: cardsError }, { data: places, error: placesError }] = ids.length
    ? await Promise.all([
      supabase.from('players').select('id, first_name, last_name').in('id', ids).abortSignal(signal),
      supabase.from('roster_memberships').select('player_id, jersey_number, position').in('player_id', ids).eq('season_id', match.season_id).abortSignal(signal),
    ])
    : [{ data: [] }, { data: [] }];
  if (cardsError || placesError) throw cardsError || placesError;
  return shapeTimeline(match, rawGoals, cards, places);
}

// The rows as read, made into what the page shows.
function shapeTimeline(match, rawGoals, cards, places) {
  const placeOf = new Map((places || []).map((r) => [r.player_id, r]));
  const players = (cards || []).map((p) => ({ ...p, jersey_number: placeOf.get(p.id)?.jersey_number, position: placeOf.get(p.id)?.position }));

  const mappedGoals = (rawGoals || []).map(g => {
    const scorer = players?.find(p => p.id === g.player_id);
    const assister = players?.find(p => p.id === g.assist_player_id);
    return {
      ...g,
      is_own_goal: g.kind === 'own_goal',
      isCard: g.kind === 'yellow' || g.kind === 'red',
      playerName: scorer ? `${scorer.first_name} ${scorer.last_name}` : 'Unknown scorer',
      playerNumber: scorer?.jersey_number || '-',
      playerPosition: scorer?.position || 'PLY',
      assistName: assister ? `${assister.first_name} ${assister.last_name}` : null,
      assistNumber: assister?.jersey_number || '-'
    };
  });

  // Shoot-out kicks are shown on their own, team by team in the order taken; they are never goals.
  const kicks = mappedGoals.filter((e) => e.kind === 'shootout_kick')
    .sort((a, b) => (a.kick_order ?? 0) - (b.kick_order ?? 0) || String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')));
  const played = mappedGoals.filter((e) => e.kind !== 'shootout_kick');

  // In the order it happened: by minute and added time, then as recorded; half time after anything in its own minute.
  const at = (e) => (e.minute ?? 0) * 100 + (e.added_minute ?? 0) + (e.kind === 'half_time' ? 99 : 0);
  played.sort((a, b) => at(a) - at(b) || String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')));

  let currentHome = 0;
  let currentAway = 0;

  const goalsWithScore = played.map(g => {
    const isHomeTeam = g.team_id === match.home_team_id;
    if (g.kind !== 'goal' && g.kind !== 'own_goal') return { ...g, runningHome: currentHome, runningAway: currentAway };

    if (g.is_own_goal) {
      if (isHomeTeam) currentAway += 1;
      else currentHome += 1;
    } else {
      if (isHomeTeam) currentHome += 1;
      else currentAway += 1;
    }

    return { ...g, runningHome: currentHome, runningAway: currentAway };
  });
  return { match, goals: goalsWithScore, kicks };
}

// The live line of the score stage (SL-122): the live dot, the period and its clock ticking in seconds, and the board's
// added time once it is up. A match still on the old minute shows the minute it has.
function MatchClockLine({ match }) {
  const clock = useMatchClock(match);
  if (clock.expired) return <>Awaiting result</>;
  if (!match.period || match.period === 'not_started') {
    return <><LiveDot />Live {match.minute ? `${String(match.minute).replace(/['\u2032]$/, '')}\u2032` : ''}</>;
  }
  return (
    <>
      <LiveDot />
      <span className="sr-only">Live, {clockSpoken(clock)}</span>
      <span aria-hidden="true">{clock.label}</span>
      {clock.playing && (
        <time aria-hidden="true" data-testid="match-clock" className="display-italic text-score leading-none tracking-normal text-fg tabular-nums normal-case">{clock.display}</time>
      )}
      {clock.playing && match.added_minutes != null && <span aria-hidden="true" className="rounded-pill border border-outline px-2 py-0.5 text-fg">+{match.added_minutes}</span>}
    </>
  );
}

// The line-ups and every player card of the match (SL-124): the line-ups read and the one players read. Read again
// when the match's status changes, so a line-up published at kick-off appears.
function useMatchSquads(matchId, status) {
  const [squads, setSquads] = useState({ lineups: null, players: null, failed: false });
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!matchId) return undefined;
    const controller = new AbortController();
    // Each read stands alone: the cards failing still shows the line-ups (named, without portraits), and the other way round.
    Promise.allSettled([fetchApi(`/matches/${matchId}/lineups`, { signal: controller.signal }), fetchApi(`/matches/${matchId}/players`, { signal: controller.signal })])
      .then(([lineups, players]) => {
        if (controller.signal.aborted) return;
        setSquads((s) => ({
          lineups: lineups.status === 'fulfilled' ? lineups.value?.data ?? null : s.lineups,
          players: players.status === 'fulfilled' ? players.value?.data?.players ?? [] : s.players,
          failed: lineups.status === 'rejected' && ![401, 403, 404].includes(lineups.reason?.status),
        }));
      });
    return () => controller.abort();
  }, [matchId, status, retry]);
  return { ...squads, retry: () => setRetry((n) => n + 1) };
}

const LINEUP_NOTES = {
  waiting: 'The line-up is shown once both teams have submitted, or at kick-off.',
  missing: 'No line-up was submitted for this match.',
};
const TABS = [{ key: 'timeline', label: 'Timeline' }, { key: 'lineups', label: 'Line-ups' }, { key: 'table', label: 'Table' }, { key: 'h2h', label: 'H2H' }];

const watchMatch = (snapshot) => !snapshot || ['live', 'scheduled', 'awaiting_result'].includes(snapshot.match?.status);

export default function MatchTimeline() {
  const navigate = useNavigate();
  const { id } = useParams();
  const loaded = useRef(null);
  const read = useCallback(async (signal) => {
    const snapshot = await readTimeline(id, signal, loaded.current !== id);
    if (!signal?.aborted) loaded.current = id;
    return snapshot;
  }, [id]);
  const { data, loading, failure, refreshing, staleSince, refetch } = useLiveRead(id, read, watchMatch);
  const matchData = data?.match;
  const goals = data?.goals ?? [];
  const kicks = data?.kicks ?? [];
  const divisionSlug = matchData?.season?.division?.slug;
  const seasonSlug = matchData?.season?.slug;
  const squads = useMatchSquads(matchData?.id, matchData?.status);
  const [query, setQuery] = useSearchParams();
  const standings = useMatchStandings(divisionSlug, seasonSlug);
  const meetings = useMeetings(matchData?.id, matchData?.home_team_id, matchData?.away_team_id, data?.meetings);

  // SMART BACK BUTTON: Reads where the user came from, defaults to 'matches'
  const handleBack = () => {
    const source = sessionStorage.getItem('matchSource') || 'matches';
    navigate(source === 'teams' ? sectionPath(divisionSlug, seasonSlug, 'teams') : sectionPath(divisionSlug, seasonSlug, 'fixtures'));
  };

  if (loading && !data) return <Skeleton shape="scoreline" label="Loading the match" />;
  if (failure && !data) return <ErrorState thing="the match" onRetry={refetch} />;
  if (data?.unavailable) return <ErrorState problem="This section is not available for this season." />;
  if (!matchData) return null;

  const awarded = matchData.result_kind && matchData.result_kind !== 'played';
  const live = matchData.status === 'live';
  // The result in words once a match is over: the higher score, then penalties.
  const by = (matchData.home_score ?? 0) - (matchData.away_score ?? 0) || (matchData.home_penalties ?? 0) - (matchData.away_penalties ?? 0);
  const over = matchData.status === 'completed';
  const winner = !over || by === 0 ? null : by > 0 ? matchData.home_team_id : matchData.away_team_id;
  const onPenalties = over && matchData.home_penalties != null && matchData.away_penalties != null;
  // A shoot-out still level (or not decided yet): the kicks so far.
  const kicksSoFar = !onPenalties && kicks.length > 0
    ? `${kicks.filter((k) => k.team_id === matchData.home_team_id && k.kick_scored).length} - ${kicks.filter((k) => k.team_id === matchData.away_team_id && k.kick_scored).length}`
    : null;
  const side = (team) => (
    <Link to={clubPath(divisionSlug, seasonSlug, team.id)} className="group grid min-w-0 justify-items-center gap-2 text-center text-fg no-underline [container-type:inline-size]">
      <span className="block transition-[scale] duration-600 ease-out-expo motion-safe:group-hover:scale-[1.08]"><Crest name={team.name} logoUrl={team.logo} size={56} className="sm:size-[72px]!" /></span>
      <h2 lang="en" className={`display m-0 min-w-0 max-w-full break-words hyphens-auto text-[clamp(0.75rem,15cqi,0.8125rem)] leading-tight sm:text-[clamp(0.8125rem,13cqi,1.15rem)] laptop:text-2xl ${winner === team.id ? 'text-accent' : winner ? 'text-fg-secondary' : ''}`}>
        {/* A phone shows the club's short name, as the live bar does: a full name broke mid-word in the narrow column. */}
        {team.short ? <><span className="sr-only sm:not-sr-only">{team.name}</span><span aria-hidden="true" className="sm:hidden">{team.short}</span></> : team.name}
      </h2>
    </Link>
  );
  const home = { id: matchData.home_team_id, name: matchData.home?.name, short: matchData.home?.short_name, logo: matchData.home?.logo_url };
  const away = { id: matchData.away_team_id, name: matchData.away?.name, short: matchData.away?.short_name, logo: matchData.away?.logo_url };
  const scope = { division: divisionSlug, season: seasonSlug };
  // The line-ups.
  const lineupTeams = squads.lineups?.teams ?? [];
  const published = lineupTeams.some((t) => t.state === 'published' && t.formation);
  const formations = new Map((squads.lineups?.formations ?? []).map((f) => [f.key, f]));
  const sideOf = (key, team) => {
    const t = lineupTeams.find((x) => x.side === key);
    return { team: { id: team.id, name: team.name, short: matchData[key]?.short_name || team.name }, formation: t?.state === 'published' ? formations.get(t.formation) : null, slots: t?.state === 'published' ? t.slots : [] };
  };
  const sides = { home: sideOf('home', home), away: sideOf('away', away) };
  const badges = badgesByPlayer(goals);
  const cardsById = Object.fromEntries((squads.players ?? []).map((p) => [p.id, p]));

  // A tab is shown only when it has something in it (owner, 2026-12-12); with one left there is no tab bar.
  const has = {
    timeline: goals.some((e) => e.kind !== 'half_time') || kicks.length > 0 || live || awarded,
    lineups: published || lineupTeams.some((t) => t.can_edit) || squads.failed,
    table: Boolean(matchTableContent(standings.data?.data?.competition, home, away)),
    h2h: (meetings.meetings?.length ?? 0) > 0,
  };
  const tabs = TABS.filter((t) => has[t.key]);
  const asked = query.get('tab');
  const tab = tabs.some((t) => t.key === asked) ? asked : tabs[0]?.key;

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button onClick={handleBack}><ArrowLeft aria-hidden="true" className="size-4" />Back</Button>
        <ShareMatch division={divisionSlug} season={seasonSlug} match={id} />
      </div>
      <h1 className="sr-only">{home.name} against {away.name}</h1>

      {staleSince && <StaleNote since={staleSince} />}
      <div className={`grid gap-4 ${staleClass(refreshing)}`}>
        <section aria-label="Score" className="stage grid gap-4 rounded-card p-5 sm:p-8">
          <p className="m-0 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-label font-bold uppercase text-fg-secondary">
            {live ? <MatchClockLine match={matchData} /> : matchData.status === 'scheduled' ? 'Not started' : matchData.status === 'awaiting_result' ? 'Awaiting result' : 'Full time'}
            {matchData.date && !live && <span>· {new Date(matchData.date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</span>}
            {awarded && <span className="text-accent" title={matchData.result_reason || ''}>· {matchData.result_kind} awarded</span>}
          </p>
          <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 max-[359px]:gap-1.5 sm:gap-8">
            {side(home)}
            {matchData.status === 'scheduled'
              ? <span className="display text-xl text-fg-secondary">vs</span>
              : <span className="grid justify-items-center"><span className="sr-only">{matchData.home_score ?? 0} to {matchData.away_score ?? 0}</span><MatchScore home={matchData.home_score ?? 0} away={matchData.away_score ?? 0} className="text-stat max-[359px]:text-2xl laptop:text-h1-lg" /></span>}
            {side(away)}
          </div>
          {matchData.status !== 'scheduled' && goals.length > 0 && (
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-4 border-t border-row-line pt-3 sm:gap-8">
              <ScoreLines events={goals} side={home.id} home={home.id} away={away.id} scope={scope} />
              <ScoreLines events={goals} side={away.id} home={home.id} away={away.id} scope={scope} align="end" />
            </div>
          )}
          {over && (
            <p className="m-0 text-center text-base font-bold uppercase text-fg motion-safe:animate-fade-in">
              {winner ? `${winner === home.id ? home.name : away.name} win` : 'Draw'}
              {onPenalties && <span className="text-fg-secondary"> · {matchData.home_penalties} - {matchData.away_penalties} on penalties</span>}
              {kicksSoFar && <span className="text-fg-secondary"> · shoot-out {kicksSoFar} so far</span>}
            </p>
          )}
        </section>
        <GoalBurst key={matchData.id} events={goals} home={home} away={away} live={live} />

        {tabs.length > 1 && (
          <PillTabs fit tabs={tabs} value={tab}
            onChange={(key) => setQuery((q) => { const next = new URLSearchParams(q); next.set('tab', key); return next; }, { replace: true })}
            label="Match" idPrefix="match" />
        )}
        {tab && (
        <div role={tabs.length > 1 ? 'tabpanel' : undefined} id={`match-panel-${tab}`} aria-labelledby={tabs.length > 1 ? `match-tab-${tab}` : undefined} className="grid min-w-0 gap-3">
          {tab === 'timeline' && (awarded && !goals.length && !kicks.length
            ? <EmptyState body={`Result awarded: ${matchData.result_reason || matchData.result_kind}`} />
            : <Timeline events={goals} kicks={kicks} home={home} away={away} match={matchData} scope={scope} cards={cardsById} />)}
          {tab === 'lineups' && squads.failed && <ErrorState thing="the line-ups" onRetry={squads.retry} />}
          {tab === 'lineups' && !squads.failed && (published
            ? (
              <>
                <MatchPitch sides={sides} badges={badges} href={(teamId, playerId) => playerPath(divisionSlug, seasonSlug, teamId, playerId)} />
                <Substitutions events={goals} home={home} away={away} scope={scope} cards={cardsById} />
              </>
            )
            : (
              <div className="grid gap-2">
                {lineupTeams.filter((t) => t.can_edit).map((t) => (
                  <div key={t.side} className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-rule p-4">
                    <p className="m-0 text-cell text-fg-secondary"><b className="text-fg">{(t.side === 'home' ? home : away).name}</b>: {LINEUP_NOTES[t.state] ?? LINEUP_NOTES.waiting}</p>
                    <Button href={`/captain/${t.team_entry_id}/lineups/${matchData.id}`}>Edit line-up</Button>
                  </div>
                ))}
              </div>
            ))}
          {tab === 'table' && <MatchTable division={divisionSlug} season={seasonSlug} home={home} away={away} read={standings} />}
          {tab === 'h2h' && <HeadToHead home={home} away={away} state={meetings} />}
        </div>
        )}
      </div>
    </div>
  );
}
