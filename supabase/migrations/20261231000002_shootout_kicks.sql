-- A penalty shoot-out recorded kick by kick (SL-121):
-- * shootout_kick: one kick, the taker in player_id, the team's nth kick in kick_order and whether it went in in
--   kick_scored. Neither column is used by any other kind. A kick has no assist, detail or minute.
-- * A new kick needs a played match whose score is level; a kick never becomes another kind, nor the reverse.
-- * The shoot-out totals (matches.home_penalties, away_penalties) follow the kicks: once a match has a kick, the score
--   writer sets them to the scored kicks that stand once they decide a winner, and to null while none stands, while
--   the kicks so far are level, or once the score is no longer level (matches_penalties_valid: stored totals always
--   name a winner, which the bracket advances). A match that never had a kick keeps the totals entered by hand, and
--   while a kick stands the totals cannot be changed by hand.
-- A kick is never a goal: the score cache, standings, grading and season statistics count goals by explicit kind.
-- Forward-only and additive.

ALTER TABLE public.match_events
  ADD COLUMN kick_order smallint CONSTRAINT match_events_kick_order_range CHECK (kick_order BETWEEN 1 AND 30),
  ADD COLUMN kick_scored boolean,
  ADD CONSTRAINT match_events_kick_fields CHECK ((kind = 'shootout_kick') = (kick_order IS NOT NULL)
    AND (kind = 'shootout_kick') = (kick_scored IS NOT NULL)),
  ADD CONSTRAINT match_events_kick_alone CHECK (kind <> 'shootout_kick'
    OR (assist_player_id IS NULL AND detail IS NULL AND minute IS NULL AND added_minute IS NULL));

ALTER TABLE public.match_events DROP CONSTRAINT match_events_kind_check;
ALTER TABLE public.match_events ADD CONSTRAINT match_events_kind_check
  CHECK (kind IN ('goal', 'own_goal', 'yellow', 'red', 'penalty_miss', 'sub', 'half_time', 'shootout_kick'));

-- One standing kick per team and place in the order, so two phones cannot record the same kick.
CREATE UNIQUE INDEX match_events_one_kick_per_turn ON public.match_events (match_id, team_id, kick_order)
  WHERE kind = 'shootout_kick' AND voided_at IS NULL;

COMMENT ON COLUMN public.match_events.kick_order IS 'For a shoot-out kick: the team''s nth kick (1 is its first). Null for every other kind.';
COMMENT ON COLUMN public.match_events.kick_scored IS 'For a shoot-out kick: true when it went in, false when it was missed or saved. Null for every other kind.';
COMMENT ON TABLE public.match_events IS 'What happened in a match: goals, own goals, cards, missed penalties, substitutions, half time and shoot-out kicks. team_id is the team of the player involved (the scorer''s own team for an own goal), and null only for half time. A goal with no player is an unattributed goal. Only goals and own goals count toward the score; shoot-out kicks make the shoot-out totals. Voided rows stay.';

CREATE OR REPLACE FUNCTION public.match_events_before_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  m record;
  v_voiding boolean := false;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.match_id <> OLD.match_id THEN
      RAISE EXCEPTION 'An event cannot move to another match' USING ERRCODE = '23514';
    END IF;
    IF OLD.voided_at IS NOT NULL THEN
      RAISE EXCEPTION 'A voided event cannot be edited' USING ERRCODE = '23514';
    END IF;
    IF (NEW.kind = 'shootout_kick') <> (OLD.kind = 'shootout_kick') THEN
      RAISE EXCEPTION 'A shoot-out kick stays a shoot-out kick; remove it and record the event instead' USING ERRCODE = '23514';
    END IF;
    v_voiding := NEW.voided_at IS NOT NULL;
    NEW.version := OLD.version + 1;
    NEW.updated_at := now();
    IF v_voiding AND NEW.voided_by IS NULL THEN
      NEW.voided_by := auth.uid();
    END IF;
  END IF;

  SELECT home_team_id, away_team_id, season_id, result_kind, home_score, away_score INTO m FROM public.matches WHERE id = NEW.match_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Match not found' USING ERRCODE = 'P0002';
  END IF;
  IF m.result_kind <> 'played' AND NOT v_voiding THEN
    RAISE EXCEPTION 'An awarded result (walkover or forfeit) has no match events' USING ERRCODE = '23514';
  END IF;
  IF NEW.team_id NOT IN (m.home_team_id, m.away_team_id) THEN
    RAISE EXCEPTION 'The team is not playing in this match' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'INSERT' AND NEW.kind = 'shootout_kick' AND m.home_score IS DISTINCT FROM m.away_score THEN
    RAISE EXCEPTION 'A shoot-out follows a level match; the score is not level' USING ERRCODE = '23514';
  END IF;

  -- The people involved hold a roster place for that team in the match's season (migrated history is reported, not refused).
  IF NEW.source <> 'migration' AND NOT v_voiding THEN
    IF NEW.player_id IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM public.roster_memberships rm JOIN public.team_entries te ON te.id = rm.team_entry_id
         WHERE rm.player_id = NEW.player_id AND te.team_id = NEW.team_id AND rm.season_id = m.season_id) THEN
      RAISE EXCEPTION 'The player is not on this team''s roster for the match''s season' USING ERRCODE = '23514';
    END IF;
    IF NEW.assist_player_id IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM public.roster_memberships rm JOIN public.team_entries te ON te.id = rm.team_entry_id
         WHERE rm.player_id = NEW.assist_player_id AND te.team_id = NEW.team_id AND rm.season_id = m.season_id) THEN
      RAISE EXCEPTION 'The assisting player is not on this team''s roster for the match''s season' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.match_events_before_write() FROM PUBLIC, anon, authenticated;

-- The score from the goals, as before, and now the shoot-out totals from the kicks when the match has any.
CREATE OR REPLACE FUNCTION public.recompute_match_score(p_match uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  m record;
  v_home integer;
  v_away integer;
  v_kicks boolean;
  v_standing integer;
  v_home_pens integer;
  v_away_pens integer;
BEGIN
  SELECT id, home_team_id, away_team_id, result_kind, home_penalties, away_penalties INTO m FROM public.matches WHERE id = p_match FOR UPDATE;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  SELECT count(*) FILTER (WHERE (kind = 'goal' AND team_id = m.home_team_id) OR (kind = 'own_goal' AND team_id = m.away_team_id)),
         count(*) FILTER (WHERE (kind = 'goal' AND team_id = m.away_team_id) OR (kind = 'own_goal' AND team_id = m.home_team_id)),
         count(*) FILTER (WHERE kind = 'shootout_kick'),
         count(*) FILTER (WHERE kind = 'shootout_kick' AND kick_scored AND team_id = m.home_team_id),
         count(*) FILTER (WHERE kind = 'shootout_kick' AND kick_scored AND team_id = m.away_team_id)
  INTO v_home, v_away, v_standing, v_home_pens, v_away_pens
  FROM public.match_events WHERE match_id = p_match AND voided_at IS NULL;
  v_kicks := EXISTS (SELECT 1 FROM public.match_events WHERE match_id = p_match AND kind = 'shootout_kick');
  IF NOT v_kicks THEN
    -- Never a kick: the totals entered by hand stay.
    v_home_pens := m.home_penalties;
    v_away_pens := m.away_penalties;
  ELSIF v_standing = 0 OR v_home_pens = v_away_pens OR v_home <> v_away THEN
    -- No kick stands, the shoot-out is level so far, or the score is no longer level: no winner on penalties
    -- (matches_penalties_valid). The kicks stay; the pages count them as they stand.
    v_home_pens := NULL;
    v_away_pens := NULL;
  END IF;
  PERFORM set_config('sl.score_writer', 'on', true);
  IF m.result_kind = 'played' THEN
    UPDATE public.matches SET home_score = v_home, away_score = v_away, home_penalties = v_home_pens, away_penalties = v_away_pens,
      events_version = events_version + 1 WHERE id = p_match;
  ELSE
    UPDATE public.matches SET events_version = events_version + 1 WHERE id = p_match;
  END IF;
  PERFORM set_config('sl.score_writer', 'off', true);
END;
$$;
REVOKE ALL ON FUNCTION public.recompute_match_score(uuid) FROM PUBLIC, anon, authenticated;

-- While a kick stands, the totals are the kicks': no hand change, for any role, the server key included.
CREATE FUNCTION public.matches_guard_shootout()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  IF coalesce(current_setting('sl.score_writer', true), '') = 'on' THEN
    RETURN NEW;
  END IF;
  IF (NEW.home_penalties IS DISTINCT FROM OLD.home_penalties OR NEW.away_penalties IS DISTINCT FROM OLD.away_penalties)
     AND EXISTS (SELECT 1 FROM public.match_events e WHERE e.match_id = OLD.id AND e.kind = 'shootout_kick' AND e.voided_at IS NULL) THEN
    RAISE EXCEPTION 'The shoot-out totals follow the kicks; correct a kick instead' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.matches_guard_shootout() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER matches_guard_shootout BEFORE UPDATE OF home_penalties, away_penalties ON public.matches
  FOR EACH ROW EXECUTE FUNCTION public.matches_guard_shootout();
