import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { Button, Crest, EmptyState, ErrorState, LiveDot, Skeleton } from './ui';

export default function MatchTimeline() {
  const navigate = useNavigate();
  const { id } = useParams();
  const [matchData, setMatchData] = useState(null);
  const [goals, setGoals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const fetchTimeline = async () => {
      const raw = sessionStorage.getItem('selectedMatch');
      // Default to returning to teams if something goes wrong
      if (!raw && !id) { navigate('/matches', { replace: true }); return; }
      const matchId = id || JSON.parse(raw).id;

      try {
        const { data: match, error: matchError } = await supabase
          .from('matches')
          .select('id, season_id, status, date, home_score, away_score, minute, result_kind, result_reason, home_team_id, away_team_id, home:teams!home_team_id(name), away:teams!away_team_id(name), season:seasons!inner(section_flags, division:divisions!inner(id))')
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
        setError('The match could not be loaded. Please try again.');
      } finally {
        setLoading(false);
      }
    };

    fetchTimeline();
  }, [id, navigate]);

  // SMART BACK BUTTON: Reads where the user came from, defaults to 'matches'
  const handleBack = () => {
    const source = sessionStorage.getItem('matchSource') || 'matches';
    navigate(source === 'teams' ? '/teams' : '/matches');
  };

  if (loading) return <Skeleton shape="card" label="Loading the match" />;
  if (error) return <ErrorState problem={error} />;
  if (!matchData) return null;

  const awarded = matchData.result_kind && matchData.result_kind !== 'played';
  const live = matchData.status === 'live';
  const side = (name, end) => (
    <div className={`grid min-w-0 gap-2 ${end ? 'justify-items-start text-left' : 'justify-items-end text-right'}`}>
      <Crest name={name} size={56} />
      <h2 className="display m-0 break-words text-base leading-tight sm:text-2xl">{name}</h2>
    </div>
  );

  return (
    <div>
      <Button onClick={handleBack} className="mb-5"><ArrowLeft aria-hidden="true" className="size-4" />Back</Button>
      <h1 className="sr-only">{matchData.home?.name} against {matchData.away?.name}</h1>

      <section aria-label="Score" className="grid gap-4 rounded-card bg-surface-card p-4 sm:p-6">
        <p className="m-0 flex flex-wrap items-center justify-center gap-2 text-label font-bold uppercase text-fg-secondary">
          {live && <LiveDot />}{live ? `Live ${matchData.minute ?? ''}\u2032` : matchData.status === 'scheduled' ? 'Not started' : 'Full time'}
          {matchData.date && <span>· {new Date(matchData.date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</span>}
          {awarded && <span className="text-accent" title={matchData.result_reason || ''}>· {matchData.result_kind} awarded</span>}
        </p>
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 sm:gap-6">
          {side(matchData.home?.name)}
          {matchData.status === 'scheduled'
            ? <span className="display text-xl text-fg-secondary">vs</span>
            : <span className="display-italic text-stat text-accent">{matchData.home_score} - {matchData.away_score}</span>}
          {side(matchData.away?.name, true)}
        </div>
      </section>

      {goals.length === 0 ? (
        <EmptyState className="mt-4" body={awarded ? `Result awarded: ${matchData.result_reason || matchData.result_kind}` : 'No goals recorded yet.'} />
      ) : (
        <ol aria-label="Match events" className="mt-4 mb-0 grid list-none rounded-card bg-surface-card p-2">
          {goals.map((goal, idx) => {
            const isHome = goal.team_id === matchData.home_team_id;
            const teamName = isHome ? matchData.home?.name : matchData.away?.name;
            const card = goal.isCard;
            const what = card ? (goal.kind === 'red' ? 'Red card' : 'Yellow card') : goal.is_own_goal ? 'Own goal' : 'Goal';
            return (
              <li key={goal.id || idx} data-testid={card ? 'timeline-card' : 'timeline-goal'}
                className="grid grid-cols-[44px_1fr_auto] items-center gap-3 border-b border-row-line px-2 py-3 last:border-0 motion-safe:animate-fade-up">
                <span className="display-italic text-xl text-fg-secondary">{`${goal.minute ?? '?'}'`}</span>
                <div className="min-w-0">
                  <p className="m-0 text-label font-bold uppercase text-fg-secondary">
                    {card && <span aria-hidden="true" className={`mr-2 inline-block h-4 w-3 rounded-[2px] align-text-bottom ${goal.kind === 'red' ? 'bg-danger' : 'bg-card-yellow'}`} />}
                    {what} · {teamName}
                  </p>
                  <p className="display m-0 break-words text-name">{goal.playerName}{!card && goal.playerNumber !== '-' ? ` #${goal.playerNumber}` : ''}</p>
                  {goal.assistName && <p className="m-0 text-cell text-fg-muted">Assist: {goal.assistName}</p>}
                </div>
                {!card && <span className="display-italic text-xl text-accent">{goal.runningHome} - {goal.runningAway}</span>}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
