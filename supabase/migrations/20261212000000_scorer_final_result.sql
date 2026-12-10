-- The scorer owns the whole result of the matches assigned to them (CLAUDE.md: scorers change every match-related
-- field), so the phone scorer workspace can set or correct the final result after full time:
--
-- * award_match_result (walkover, forfeit, or back to played) is open to whoever may score the match (can_score: a
--   dictator, or a scorer with an unexpired assignment to the match or its season). It still bumps events_version,
--   so a correction to a graded match flags the fantasy regrade (D-08). Creating an awarded fixture
--   (create_awarded_match) stays with dictators: the fixture is theirs.
-- * my_scorable_matches lists every match the caller may score, across divisions and seasons: a dictator's are the
--   matches of each division's current season, a scorer's those of their live assignments.
--
-- Shootout totals were already a scorer's to change (column grants and "Scorers update assigned matches"); they do not
-- enter fantasy grading, so they need no version bump.

CREATE OR REPLACE FUNCTION public.award_match_result(p_match uuid, p_kind text, p_home integer, p_away integer, p_reason text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  IF NOT public.can_score(p_match) THEN
    RAISE EXCEPTION 'Only a dictator or a scorer assigned to the match can award a result' USING ERRCODE = '42501';
  END IF;
  IF p_kind NOT IN ('played', 'walkover', 'forfeit') THEN
    RAISE EXCEPTION 'Choose played, walkover or forfeit' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM public.matches WHERE id = p_match FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Match not found' USING ERRCODE = 'P0002';
  END IF;
  IF p_kind = 'played' THEN
    PERFORM set_config('sl.score_writer', 'on', true);
    UPDATE public.matches SET result_kind = 'played', result_reason = NULL WHERE id = p_match;
    PERFORM set_config('sl.score_writer', 'off', true);
    PERFORM public.recompute_match_score(p_match);
    RETURN;
  END IF;
  IF p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'An awarded result needs a reason' USING ERRCODE = '22023';
  END IF;
  IF p_home IS NULL OR p_away IS NULL OR p_home < 0 OR p_away < 0 THEN
    RAISE EXCEPTION 'The awarded score must be two non-negative numbers' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.match_events WHERE match_id = p_match AND voided_at IS NULL AND kind IN ('goal', 'own_goal')) THEN
    RAISE EXCEPTION 'This match has goal events; void them before awarding a result' USING ERRCODE = '23514';
  END IF;
  PERFORM set_config('sl.score_writer', 'on', true);
  UPDATE public.matches
  SET result_kind = p_kind, result_reason = btrim(p_reason), home_score = p_home, away_score = p_away,
      status = 'completed', events_version = events_version + 1
  WHERE id = p_match;
  PERFORM set_config('sl.score_writer', 'off', true);
END;
$$;
REVOKE ALL ON FUNCTION public.award_match_result(uuid, text, integer, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.award_match_result(uuid, text, integer, integer, text) TO authenticated, service_role;

-- The guard's message named the dictator alone; the rule (only through award_match_result) is unchanged.
CREATE OR REPLACE FUNCTION public.matches_guard_score()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  IF coalesce(current_setting('sl.score_writer', true), '') = 'on' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.result_kind <> 'played' OR coalesce(NEW.home_score, 0) <> 0 OR coalesce(NEW.away_score, 0) <> 0 THEN
      RAISE EXCEPTION 'A new match starts at 0-0; goals add to the score, and a walkover or forfeit is awarded afterwards' USING ERRCODE = '23514';
    END IF;
  ELSE
    IF NEW.home_score IS DISTINCT FROM OLD.home_score OR NEW.away_score IS DISTINCT FROM OLD.away_score THEN
      RAISE EXCEPTION 'The score follows the match events; record or correct a goal instead' USING ERRCODE = '23514';
    END IF;
    IF NEW.result_kind IS DISTINCT FROM OLD.result_kind OR NEW.result_reason IS DISTINCT FROM OLD.result_reason
       OR NEW.events_version IS DISTINCT FROM OLD.events_version THEN
      RAISE EXCEPTION 'An awarded result is set only through award_match_result' USING ERRCODE = '23514';
    END IF;
    IF (NEW.home_team_id IS DISTINCT FROM OLD.home_team_id OR NEW.away_team_id IS DISTINCT FROM OLD.away_team_id)
       AND EXISTS (SELECT 1 FROM public.match_events e WHERE e.match_id = OLD.id) THEN
      RAISE EXCEPTION 'The teams of a match cannot change once it has events' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- Every match the caller may score: the same rule as can_score, read the other way round. It returns the match rows,
-- so the API embeds the teams and season in one request (matches are public to read).
CREATE FUNCTION public.my_scorable_matches()
RETURNS SETOF public.matches
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO ''
SET row_security TO 'off'
AS $$
  SELECT m.* FROM public.matches m
  WHERE m.id IN (
    SELECT mm.id FROM public.matches mm JOIN public.seasons s ON s.id = mm.season_id
    WHERE public.is_dictator() AND s.is_current
    UNION
    SELECT mm.id FROM public.scorer_assignments sa
    JOIN public.matches mm ON mm.id = sa.match_id OR mm.season_id = sa.season_id
    WHERE public.has_role('scorer') AND sa.user_id = auth.uid() AND (sa.expires_at IS NULL OR sa.expires_at > now()))
$$;
REVOKE ALL ON FUNCTION public.my_scorable_matches() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_scorable_matches() TO authenticated, service_role;
