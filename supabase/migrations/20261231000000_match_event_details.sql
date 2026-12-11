-- Match events tell more of the story (SL-120):
-- * a goal may say how it was scored: detail = penalty, free_kick or header;
-- * penalty_miss: a penalty taken and not scored (the taker in player_id);
-- * sub: a substitution, the player who went off in player_id and the player who came on in assist_player_id;
-- * half_time: the break, written once per match by the live route's half_time action at the clock's minute. It belongs
--   to neither team, so team_id is null for it and only for it.
-- None of the new kinds is a goal: the score cache, standings, prediction grading and season_player_stats count goals,
-- own goals and cards by explicit kind, and the stats view now also leaves out rows made only of the new kinds.
-- Forward-only and additive: existing rows keep their kind, team and constraints.

ALTER TABLE public.match_events
  ADD COLUMN detail text CONSTRAINT match_events_detail_check CHECK (detail IN ('penalty', 'free_kick', 'header')),
  ADD CONSTRAINT match_events_detail_on_goal CHECK (detail IS NULL OR kind = 'goal');

ALTER TABLE public.match_events DROP CONSTRAINT match_events_kind_check;
ALTER TABLE public.match_events ADD CONSTRAINT match_events_kind_check
  CHECK (kind IN ('goal', 'own_goal', 'yellow', 'red', 'penalty_miss', 'sub', 'half_time'));

ALTER TABLE public.match_events ALTER COLUMN team_id DROP NOT NULL;
ALTER TABLE public.match_events ADD CONSTRAINT match_events_team_unless_half_time CHECK ((kind = 'half_time') = (team_id IS NULL));
ALTER TABLE public.match_events ADD CONSTRAINT match_events_half_time_alone
  CHECK (kind <> 'half_time' OR (player_id IS NULL AND assist_player_id IS NULL));

ALTER TABLE public.match_events DROP CONSTRAINT match_events_player_needed;
ALTER TABLE public.match_events ADD CONSTRAINT match_events_player_needed
  CHECK (kind IN ('goal', 'own_goal', 'half_time') OR player_id IS NOT NULL);

-- The second player is a goal's assist or a substitution's player coming on; a substitution needs both players.
ALTER TABLE public.match_events DROP CONSTRAINT match_events_assist_on_goal;
ALTER TABLE public.match_events ADD CONSTRAINT match_events_assist_on_goal
  CHECK (assist_player_id IS NULL OR kind IN ('goal', 'sub'));
ALTER TABLE public.match_events ADD CONSTRAINT match_events_sub_needs_both
  CHECK (kind <> 'sub' OR assist_player_id IS NOT NULL);

-- One half time per match among the events that stand.
CREATE UNIQUE INDEX match_events_one_half_time ON public.match_events (match_id) WHERE kind = 'half_time' AND voided_at IS NULL;

COMMENT ON COLUMN public.match_events.detail IS 'How a goal was scored: penalty, free_kick or header; null when not said. Only on goals.';
COMMENT ON COLUMN public.match_events.assist_player_id IS 'For a goal, the assisting player; for a substitution (kind sub), the player who came on.';
COMMENT ON TABLE public.match_events IS 'What happened in a match: goals, own goals, cards, missed penalties, substitutions and half time. team_id is the team of the player involved (the scorer''s own team for an own goal), and null only for half time. A goal with no player is an unattributed goal. Only goals and own goals count toward the score. Voided rows stay.';

-- Season statistics count goals, own goals, cards and assists only: a player whose only events are new kinds gets no line.
CREATE OR REPLACE VIEW public.season_player_stats WITH (security_invoker = true) AS
WITH lines AS (
  SELECT m.season_id, e.player_id,
         count(*) FILTER (WHERE e.kind = 'goal')::integer AS goals,
         count(*) FILTER (WHERE e.kind = 'own_goal')::integer AS own_goals,
         count(*) FILTER (WHERE e.kind = 'yellow')::integer AS yellow_cards,
         count(*) FILTER (WHERE e.kind = 'red')::integer AS red_cards,
         (array_agg(e.team_id ORDER BY e.team_id))[1] AS event_team_id
  FROM public.match_events e
  JOIN public.matches m ON m.id = e.match_id
  WHERE e.voided_at IS NULL AND e.player_id IS NOT NULL AND m.season_id IS NOT NULL
    AND e.kind IN ('goal', 'own_goal', 'yellow', 'red')
  GROUP BY m.season_id, e.player_id
), assists AS (
  SELECT m.season_id, e.assist_player_id AS player_id,
         count(*)::integer AS assists,
         (array_agg(e.team_id ORDER BY e.team_id))[1] AS event_team_id
  FROM public.match_events e
  JOIN public.matches m ON m.id = e.match_id
  WHERE e.voided_at IS NULL AND e.assist_player_id IS NOT NULL AND e.kind = 'goal' AND m.season_id IS NOT NULL
  GROUP BY m.season_id, e.assist_player_id
), combined AS (
  SELECT COALESCE(l.season_id, a.season_id) AS season_id,
         COALESCE(l.player_id, a.player_id) AS player_id,
         COALESCE(l.goals, 0) AS goals,
         COALESCE(a.assists, 0) AS assists,
         COALESCE(l.own_goals, 0) AS own_goals,
         COALESCE(l.yellow_cards, 0) AS yellow_cards,
         COALESCE(l.red_cards, 0) AS red_cards,
         COALESCE(l.event_team_id, a.event_team_id) AS event_team_id
  FROM lines l
  FULL JOIN assists a ON a.season_id = l.season_id AND a.player_id = l.player_id
)
SELECT c.season_id,
       p.id AS player_id,
       (p.first_name::text || ' ' || p.last_name::text) AS name,
       COALESCE(rt.name, et.name)::text AS club,
       c.goals,
       c.assists,
       c.own_goals,
       c.yellow_cards,
       c.red_cards
FROM combined c
JOIN public.players p ON p.id = c.player_id
LEFT JOIN public.roster_memberships rm ON rm.player_id = c.player_id AND rm.season_id = c.season_id
LEFT JOIN public.team_entries te ON te.id = rm.team_entry_id
LEFT JOIN public.teams rt ON rt.id = te.team_id
LEFT JOIN public.teams et ON et.id = c.event_team_id;
