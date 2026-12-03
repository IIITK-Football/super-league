import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { clubPath, sectionPath } from '../lib/routes';
import { Button, Crest, EmptyState, ErrorState, LiveDot, Skeleton } from './ui';
import { Timeline } from './match/Timeline';
import { GoalBurst } from './celebrate/GoalBurst';

// A live match is read again this often, so new events and corrections appear without a reload.
export const LIVE_REFRESH_MS = 15000;

export default function MatchTimeline() {
  const navigate = useNavigate();
  const { id } = useParams();
  const [matchData, setMatchData] = useState(null);
  const [goals, setGoals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const refresh = useRef(null);

  useEffect(() => {
    const fetchTimeline = async ({ quiet = false } = {}) => {
      const raw = sessionStorage.getItem('selectedMatch');
      // Default to returning to teams if something goes wrong
      if (!raw && !id) { navigate('/', { replace: true }); return; }
      const matchId = id || JSON.parse(raw).id;

      try {
        const { data: match, error: matchError } = await supabase
          .from('matches')
          .select('id, season_id, status, date, home_score, away_score, home_penalties, away_penalties, minute, result_kind, result_reason, home_team_id, away_team_id, home:teams!home_team_id(name, logo_url), away:teams!away_team_id(name, logo_url), season:seasons!inner(slug, section_flags, division:divisions!inner(id, slug))')
          .eq('id', matchId)
          .eq('season.visibility', 'public').is('season.archived_at', null)
          .eq('season.division.visibility', 'public').is('season.division.archived_at', null)
          .single();

        if (matchError?.code !== 'PGRST116' && matchError) throw matchError;
        if (!match?.season?.section_flags?.fixtures) {
          setError('This section is not available for this season.');
          return;
        }

        // Goals, own goals and cards of the match; a voided event is a correction and is never shown.
        const { data: rawGoals, error: eventsError } = await supabase
          .from('match_events')
          .select('id, team_id, kind, player_id, assist_player_id, minute, added_minute')
          .eq('match_id', matchId)
          .is('voided_at', null);
        if (eventsError) throw eventsError;

        // The players in this match, with their number and position in the match's season (a roster place).
        const ids = [...new Set((rawGoals || []).flatMap((g) => [g.player_id, g.assist_player_id]).filter(Boolean))];
        const [{ data: cards }, { data: places }] = ids.length
          ? await Promise.all([
            supabase.from('players').select('id, first_name, last_name').in('id', ids),
            supabase.from('roster_memberships').select('player_id, jersey_number, position').in('player_id', ids).eq('season_id', match?.season_id ?? ''),
          ])
          : [{ data: [] }, { data: [] }];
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

        mappedGoals.sort((a, b) => (a.minute ?? 0) - (b.minute ?? 0));

        let currentHome = 0;
        let currentAway = 0;
        
        const goalsWithScore = mappedGoals.map(g => {
          const isHomeTeam = g.team_id === match.home_team_id;
          if (g.isCard) return { ...g, runningHome: currentHome, runningAway: currentAway };
          
          if (g.is_own_goal) {
            if (isHomeTeam) currentAway += 1;
            else currentHome += 1;
          } else {
            if (isHomeTeam) currentHome += 1;
            else currentAway += 1;
          }

          return { ...g, runningHome: currentHome, runningAway: currentAway };
        });

        setMatchData(match);
        setGoals(goalsWithScore);
      } catch (err) {
        console.error("Timeline Error:", err);
        // A refresh that fails keeps what is on screen; the next one tries again.
        if (!quiet) setError('The match could not be loaded. Please try again.');
      } finally {
        setLoading(false);
      }
    };

    fetchTimeline();
    refresh.current = () => fetchTimeline({ quiet: true });
  }, [id, navigate]);

  const divisionSlug = matchData?.season?.division?.slug;
  const seasonSlug = matchData?.season?.slug;
  const watching = matchData?.status === 'live';
  useEffect(() => {
    if (!watching) return undefined;
    const timer = setInterval(() => { if (!document.hidden) refresh.current?.(); }, LIVE_REFRESH_MS);
    return () => clearInterval(timer);
  }, [watching]);

  // SMART BACK BUTTON: Reads where the user came from, defaults to 'matches'
  const handleBack = () => {
    const source = sessionStorage.getItem('matchSource') || 'matches';
    navigate(source === 'teams' ? sectionPath(divisionSlug, seasonSlug, 'teams') : sectionPath(divisionSlug, seasonSlug, 'fixtures'));
  };

  if (loading) return <Skeleton shape="scoreline" label="Loading the match" />;
  if (error) return <ErrorState problem={error} />;
  if (!matchData) return null;

  const awarded = matchData.result_kind && matchData.result_kind !== 'played';
  const live = matchData.status === 'live';
  // The result in words once a match is over: the higher score, then penalties.
  const by = (matchData.home_score ?? 0) - (matchData.away_score ?? 0) || (matchData.home_penalties ?? 0) - (matchData.away_penalties ?? 0);
  const over = matchData.status === 'completed';
  const winner = !over || by === 0 ? null : by > 0 ? matchData.home_team_id : matchData.away_team_id;
  const onPenalties = over && matchData.home_penalties != null && matchData.away_penalties != null;
  const side = (team) => (
    <Link to={clubPath(divisionSlug, seasonSlug, team.id)} className="group grid min-w-0 justify-items-center gap-2 text-center text-fg no-underline">
      <span className="block transition-[scale] duration-600 ease-out-expo motion-safe:group-hover:scale-[1.08]"><Crest name={team.name} logoUrl={team.logo} size={72} /></span>
      <h2 className={`display m-0 break-words text-base leading-tight sm:text-2xl ${winner === team.id ? 'text-accent' : winner ? 'text-fg-secondary' : ''}`}>{team.name}</h2>
    </Link>
  );
  const home = { id: matchData.home_team_id, name: matchData.home?.name, logo: matchData.home?.logo_url };
  const away = { id: matchData.away_team_id, name: matchData.away?.name, logo: matchData.away?.logo_url };

  return (
    <div className="grid gap-4">
      <Button onClick={handleBack} className="justify-self-start"><ArrowLeft aria-hidden="true" className="size-4" />Back</Button>
      <h1 className="sr-only">{home.name} against {away.name}</h1>

      <section aria-label="Score" className="stage grid gap-4 rounded-card p-5 sm:p-8">
        <p className="m-0 flex flex-wrap items-center justify-center gap-2 text-label font-bold uppercase text-fg-secondary">
          {live && <LiveDot />}{live ? `Live ${matchData.minute ?? ''}\u2032` : matchData.status === 'scheduled' ? 'Not started' : 'Full time'}
          {matchData.date && <span>· {new Date(matchData.date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</span>}
          {awarded && <span className="text-accent" title={matchData.result_reason || ''}>· {matchData.result_kind} awarded</span>}
        </p>
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 sm:gap-8">
          {side(home)}
          {matchData.status === 'scheduled'
            ? <span className="display text-xl text-fg-secondary">vs</span>
            : <span className="display-italic text-stat text-accent laptop:text-h1-lg">{matchData.home_score} - {matchData.away_score}</span>}
          {side(away)}
        </div>
        {over && (
          <p className="m-0 text-center text-base font-bold uppercase text-fg motion-safe:animate-fade-in">
            {winner ? `${winner === home.id ? home.name : away.name} win` : 'Draw'}
            {onPenalties && <span className="text-fg-secondary"> · {matchData.home_penalties} - {matchData.away_penalties} on penalties</span>}
          </p>
        )}
      </section>
      <GoalBurst key={matchData.id} events={goals} home={home} away={away} live={live} />

      {goals.length === 0 ? (
        <EmptyState body={awarded ? `Result awarded: ${matchData.result_reason || matchData.result_kind}` : 'No goals recorded yet.'} />
      ) : (
        <Timeline events={goals} home={home} away={away} seasonId={matchData.season_id} />
      )}
    </div>
  );
}
