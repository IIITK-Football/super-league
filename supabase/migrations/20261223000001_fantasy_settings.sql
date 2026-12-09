-- Division fantasy settings per season: which prediction types are on (a scoreline, or a win/draw/loss call), what each
-- is worth, and when a pick is locked. The settings live in season_sections.settings of the 'fantasy' section, so
-- the one switch that hides the section also stops new picks; saving goes through a dictator-only function.
-- Defaults reproduce the points the game has always given, so nothing already graded changes.

ALTER TABLE public.predictions
  ALTER COLUMN predicted_home_score DROP NOT NULL,
  ALTER COLUMN predicted_away_score DROP NOT NULL,
  ADD COLUMN predicted_outcome text CONSTRAINT predictions_outcome_values CHECK (predicted_outcome IN ('home', 'draw', 'away')),
  ADD CONSTRAINT predictions_call_present CHECK (
    (predicted_home_score IS NOT NULL AND predicted_away_score IS NOT NULL) OR predicted_outcome IS NOT NULL);

CREATE FUNCTION public.fantasy_settings(p_season uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO '' AS $$
  SELECT jsonb_build_object('scoreline_enabled', true, 'outcome_enabled', true, 'exact_points', 300,
                            'outcome_points', 100, 'goal_penalty', 10, 'scorer_points', 100, 'assist_points', 50)
    || COALESCE((SELECT s.settings - 'enabled' FROM public.season_sections s WHERE s.season_id = p_season AND s.section_key = 'fantasy'), '{}'::jsonb)
$$;

-- Points for one prediction under a season's settings. A scoreline call earns the exact-score points, or the outcome
-- points less the goal penalty; a win/draw/loss call earns the outcome points; correct scorers and assists add on.
CREATE FUNCTION public.prediction_points(
  p_pred_home integer, p_pred_away integer, p_pred_outcome text, p_scorers jsonb, p_assists jsonb,
  p_home integer, p_away integer, p_actual_scorers uuid[], p_actual_assists uuid[], p_settings jsonb
)
RETURNS integer LANGUAGE plpgsql IMMUTABLE SET search_path TO '' AS $$
DECLARE
  v_home integer := COALESCE(p_home, 0);
  v_away integer := COALESCE(p_away, 0);
  v_actual text := CASE sign(v_home - v_away) WHEN 1 THEN 'home' WHEN -1 THEN 'away' ELSE 'draw' END;
  v_called text := COALESCE(p_pred_outcome, CASE WHEN p_pred_home IS NULL OR p_pred_away IS NULL THEN NULL
    ELSE CASE sign(p_pred_home - p_pred_away) WHEN 1 THEN 'home' WHEN -1 THEN 'away' ELSE 'draw' END END);
  v_outcome integer := CASE WHEN (p_settings->>'outcome_enabled')::boolean AND v_called = v_actual THEN (p_settings->>'outcome_points')::integer ELSE 0 END;
  v_points integer;
BEGIN
  IF (p_settings->>'scoreline_enabled')::boolean AND p_pred_home IS NOT NULL AND p_pred_away IS NOT NULL THEN
    IF p_pred_home = v_home AND p_pred_away = v_away THEN
      v_points := (p_settings->>'exact_points')::integer;
    ELSE
      v_points := v_outcome - (abs(p_pred_home - v_home) + abs(p_pred_away - v_away)) * (p_settings->>'goal_penalty')::integer;
    END IF;
  ELSE
    v_points := v_outcome;
  END IF;
  RETURN v_points
    + public.prediction_player_hits(p_scorers, p_actual_scorers) * (p_settings->>'scorer_points')::integer
    + public.prediction_player_hits(p_assists, p_actual_assists) * (p_settings->>'assist_points')::integer;
END;
$$;

-- The original rule, kept as the default settings so existing callers and checks agree.
CREATE OR REPLACE FUNCTION public.prediction_points(
  p_pred_home integer, p_pred_away integer, p_scorers jsonb, p_assists jsonb,
  p_home integer, p_away integer, p_actual_scorers uuid[], p_actual_assists uuid[]
)
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT public.prediction_points(p_pred_home, p_pred_away, NULL, p_scorers, p_assists, p_home, p_away, p_actual_scorers, p_actual_assists,
    '{"scoreline_enabled":true,"outcome_enabled":true,"exact_points":300,"outcome_points":100,"goal_penalty":10,"scorer_points":100,"assist_points":50}'::jsonb)
$$;

CREATE OR REPLACE FUNCTION public.grade_match(p_match uuid, p_only_graded boolean DEFAULT false)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  m record;
  v_scorers uuid[];
  v_assists uuid[];
  v_count integer;
  v_settings jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can grade predictions.' USING ERRCODE = '42501';
  END IF;
  SELECT id, season_id, home_score, away_score, status, events_version INTO m FROM public.matches WHERE id = p_match;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Match not found.' USING ERRCODE = 'P0002';
  END IF;
  IF m.status <> 'completed' THEN
    RAISE EXCEPTION 'Match must be marked ''completed'' before grading.' USING ERRCODE = '22023';
  END IF;
  v_settings := public.fantasy_settings(m.season_id);
  SELECT array_agg(e.player_id) FILTER (WHERE e.player_id IS NOT NULL),
         array_agg(e.assist_player_id) FILTER (WHERE e.assist_player_id IS NOT NULL)
    INTO v_scorers, v_assists
  FROM public.match_events e
  WHERE e.match_id = p_match AND e.kind = 'goal' AND e.voided_at IS NULL;

  UPDATE public.predictions p
  SET points_awarded = public.prediction_points(p.predicted_home_score, p.predicted_away_score, p.predicted_outcome, p.predicted_scorers,
                                                p.predicted_assists, m.home_score, m.away_score, v_scorers, v_assists, v_settings),
      status = 'graded',
      graded_events_version = m.events_version
  WHERE p.match_id = p_match AND (NOT p_only_graded OR p.status = 'graded');
  GET DIAGNOSTICS v_count = ROW_COUNT;

  UPDATE public.matches SET is_graded = true WHERE id = p_match;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.fantasy_settings(uuid), public.prediction_points(integer, integer, text, jsonb, jsonb, integer, integer, uuid[], uuid[], jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fantasy_settings(uuid), public.prediction_points(integer, integer, text, jsonb, jsonb, integer, integer, uuid[], uuid[], jsonb) TO authenticated;
-- Anyone may read the settings of a season they can see (the game's rules are shown on the page).
GRANT EXECUTE ON FUNCTION public.fantasy_settings(uuid) TO anon;

-- A dictator turns the game on or off for a season and sets its types and points. Switching it off hides the
-- navigation entry and stops new or changed picks; saved picks and the leaderboard stay readable.
CREATE FUNCTION public.save_fantasy_settings(p_season uuid, p_enabled boolean, p_settings jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_key text;
  v_value jsonb;
  v_clean jsonb := '{}'::jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can change fantasy settings.' USING ERRCODE = '42501';
  END IF;
  IF p_enabled IS NULL OR jsonb_typeof(p_settings) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Send whether fantasy is on and its settings.' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.seasons WHERE id = p_season) THEN
    RAISE EXCEPTION 'Season not found.' USING ERRCODE = 'P0002';
  END IF;
  FOREACH v_key IN ARRAY ARRAY['scoreline_enabled', 'outcome_enabled'] LOOP
    v_value := p_settings -> v_key;
    IF jsonb_typeof(v_value) IS DISTINCT FROM 'boolean' THEN
      RAISE EXCEPTION '% must be true or false.', v_key USING ERRCODE = '22023';
    END IF;
    v_clean := v_clean || jsonb_build_object(v_key, v_value);
  END LOOP;
  IF NOT (v_clean->>'scoreline_enabled')::boolean AND NOT (v_clean->>'outcome_enabled')::boolean THEN
    RAISE EXCEPTION 'Keep at least one prediction type on.' USING ERRCODE = '22023';
  END IF;
  FOREACH v_key IN ARRAY ARRAY['exact_points', 'outcome_points', 'goal_penalty', 'scorer_points', 'assist_points'] LOOP
    v_value := p_settings -> v_key;
    IF jsonb_typeof(v_value) IS DISTINCT FROM 'number' OR (v_value::text) !~ '^[0-9]{1,4}$' THEN
      RAISE EXCEPTION '% must be a whole number from 0 to 9999.', v_key USING ERRCODE = '22023';
    END IF;
    v_clean := v_clean || jsonb_build_object(v_key, v_value);
  END LOOP;
  UPDATE public.season_sections
  SET enabled = p_enabled, nav_visible = p_enabled, settings = settings || v_clean
  WHERE season_id = p_season AND section_key = 'fantasy';
  IF NOT FOUND THEN
    INSERT INTO public.season_sections (season_id, section_key, enabled, nav_visible, sort_order, settings)
    SELECT p_season, t.key, p_enabled, p_enabled, t.default_sort_order, v_clean FROM public.section_types t WHERE t.key = 'fantasy';
  END IF;
  RETURN public.fantasy_settings(p_season);
END;
$$;
REVOKE ALL ON FUNCTION public.save_fantasy_settings(uuid, boolean, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_fantasy_settings(uuid, boolean, jsonb) TO authenticated;

-- The one place a pick is locked and shaped: the earlier of kickoff and the match going live. A pick can be saved and
-- changed until then; an ordinary delay never reopens it, and switching fantasy back on cannot reopen a match that has
-- passed its deadline. Players cannot touch their own points. Only a signed-in client is restricted: the server key, the grading functions and dictators are not.
CREATE FUNCTION public.guard_prediction_write()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path TO '' AS $$
DECLARE
  m record;
  v_settings jsonb;
  v_enabled boolean;
BEGIN
  IF current_user <> 'authenticated' OR auth.uid() IS NULL OR public.is_dictator() THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.user_id <> OLD.user_id OR NEW.match_id <> OLD.match_id THEN
      RAISE EXCEPTION 'A prediction cannot move to another match or person.' USING ERRCODE = '42501';
    END IF;
    NEW.points_awarded := OLD.points_awarded;
    NEW.status := OLD.status;
    NEW.graded_events_version := OLD.graded_events_version;
    IF NEW.predicted_home_score IS NOT DISTINCT FROM OLD.predicted_home_score
       AND NEW.predicted_away_score IS NOT DISTINCT FROM OLD.predicted_away_score
       AND NEW.predicted_outcome IS NOT DISTINCT FROM OLD.predicted_outcome
       AND NEW.predicted_scorers IS NOT DISTINCT FROM OLD.predicted_scorers
       AND NEW.predicted_assists IS NOT DISTINCT FROM OLD.predicted_assists THEN
      RETURN NEW;
    END IF;
  ELSE
    NEW.points_awarded := 0;
    NEW.status := 'pending';
  END IF;
  SELECT mt.status, mt.date, mt.season_id INTO m FROM public.matches mt WHERE mt.id = NEW.match_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Match not found.' USING ERRCODE = 'P0002'; END IF;
  IF m.status <> 'scheduled' OR m.date <= now() THEN
    RAISE EXCEPTION 'This match has started, so predictions are closed.' USING ERRCODE = '22023';
  END IF;
  SELECT COALESCE(s.enabled, t.default_enabled) INTO v_enabled
  FROM public.section_types t LEFT JOIN public.season_sections s ON s.season_id = m.season_id AND s.section_key = t.key
  WHERE t.key = 'fantasy';
  IF NOT COALESCE(v_enabled, false) THEN
    RAISE EXCEPTION 'Fantasy is switched off for this season.' USING ERRCODE = '22023';
  END IF;
  v_settings := public.fantasy_settings(m.season_id);
  IF (v_settings->>'scoreline_enabled')::boolean THEN
    IF NEW.predicted_home_score IS NULL OR NEW.predicted_away_score IS NULL OR NEW.predicted_home_score < 0 OR NEW.predicted_away_score < 0 THEN
      RAISE EXCEPTION 'Predict both scores.' USING ERRCODE = '22023';
    END IF;
    NEW.predicted_outcome := NULL;
  ELSE
    IF NEW.predicted_outcome IS NULL THEN
      RAISE EXCEPTION 'Pick a home win, a draw or an away win.' USING ERRCODE = '22023';
    END IF;
    NEW.predicted_home_score := NULL;
    NEW.predicted_away_score := NULL;
    NEW.predicted_scorers := '[]'::jsonb;
    NEW.predicted_assists := '[]'::jsonb;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_prediction_write() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER predictions_guard BEFORE INSERT OR UPDATE ON public.predictions
  FOR EACH ROW EXECUTE FUNCTION public.guard_prediction_write();
