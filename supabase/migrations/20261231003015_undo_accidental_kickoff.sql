-- Keep the cutoff for picks and lineups after returning the clock to its pre-match state.
ALTER TABLE public.matches ADD COLUMN kickoff_undone_at timestamptz;

CREATE OR REPLACE FUNCTION public.match_clock(p_match uuid, p_action text, p_args jsonb DEFAULT '{}'::jsonb, p_at timestamptz DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  m public.matches%ROWTYPE;
  at timestamptz;
  elapsed numeric;
  mins integer[];
  n integer;
  playing boolean;
  level boolean;
  choice text;
BEGIN
  IF NOT (public.can_score(p_match) OR public.can_referee(p_match)) THEN
    RAISE EXCEPTION 'Only a dictator or this match''s scorer or referee runs its clock' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO m FROM public.matches WHERE id = p_match FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Match not found' USING ERRCODE = 'P0002';
  END IF;
  IF m.result_kind <> 'played' THEN
    RAISE EXCEPTION 'This match has an awarded result and no clock' USING ERRCODE = '23514';
  END IF;

  IF m.status = 'awaiting_result' OR m.live_deadline_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'The match clock has expired. The scorer can confirm the result.' USING ERRCODE = '22023';
  END IF;

  at := least(now(), greatest(coalesce(p_at, now()), now() - interval '6 hours', coalesce(m.period_started_at, '-infinity')));
  elapsed := least(35999.999, public.clock_elapsed(m.period_started_at, m.period_elapsed_seconds, at));
  playing := m.period IN ('first_half', 'second_half', 'extra_first', 'extra_second');
  level := m.home_score IS NOT DISTINCT FROM m.away_score;

  CASE p_action
  WHEN 'start' THEN
    IF m.period = 'not_started' THEN
      n := coalesce((p_args->>'half_minutes')::integer, m.half_minutes);
      IF n NOT BETWEEN 1 AND 60 THEN
        RAISE EXCEPTION 'A half is from 1 to 60 minutes' USING ERRCODE = '22023';
      END IF;
      UPDATE public.matches SET period = 'first_half', half_minutes = n, period_started_at = at,
        period_elapsed_seconds = 0, added_minutes = NULL, status = 'live' WHERE id = p_match;
    ELSIF m.period IN ('half_time', 'extra_break') THEN
      UPDATE public.matches SET period = CASE m.period WHEN 'half_time' THEN 'second_half' ELSE 'extra_second' END,
        period_started_at = at, period_elapsed_seconds = 0, added_minutes = NULL, status = 'live' WHERE id = p_match;
    ELSE
      RAISE EXCEPTION 'There is no period to start now' USING ERRCODE = '22023';
    END IF;

  WHEN 'undo_kickoff' THEN
    IF m.status <> 'live' OR m.period <> 'first_half' OR m.live_deadline_at IS NULL
       OR m.live_deadline_at IS DISTINCT FROM (p_args->>'expected_deadline')::timestamptz
       OR m.events_version <> 0
       OR EXISTS (SELECT 1 FROM public.match_events e WHERE e.match_id = p_match)
       OR EXISTS (SELECT 1 FROM public.match_action_receipts r
                  WHERE r.match_id = p_match AND r.applied_at IS NULL
                    AND r.action_id IS DISTINCT FROM (p_args->>'action_id')::uuid
                    AND r.claimed_at > now() - interval '2 minutes') THEN
      RAISE EXCEPTION 'Kick-off cannot be undone in the current match state. Reload the match and try again.'
        USING ERRCODE = '22023';
    END IF;
    UPDATE public.matches SET status = 'scheduled', period = 'not_started', minute = NULL,
      period_started_at = NULL, period_elapsed_seconds = 0, added_minutes = NULL,
      live_deadline_at = NULL, kickoff_undone_at = clock_timestamp()
    WHERE id = p_match;

  WHEN 'pause' THEN
    IF NOT playing OR m.period_started_at IS NULL THEN
      RAISE EXCEPTION 'The clock is not running' USING ERRCODE = '22023';
    END IF;
    UPDATE public.matches SET period_started_at = NULL, period_elapsed_seconds = elapsed WHERE id = p_match;

  WHEN 'resume' THEN
    IF NOT playing OR m.period_started_at IS NOT NULL THEN
      RAISE EXCEPTION 'The clock is not paused' USING ERRCODE = '22023';
    END IF;
    UPDATE public.matches SET period_started_at = at, status = 'live' WHERE id = p_match;

  WHEN 'set_clock' THEN
    n := (p_args->>'seconds')::integer;
    IF NOT playing THEN
      RAISE EXCEPTION 'The clock can be corrected only during a period' USING ERRCODE = '22023';
    END IF;
    IF n IS NULL OR n < 0 OR n >= 36000 THEN
      RAISE EXCEPTION 'Enter the seconds played in this period' USING ERRCODE = '22023';
    END IF;
    UPDATE public.matches SET period_elapsed_seconds = n,
      period_started_at = CASE WHEN m.period_started_at IS NULL THEN NULL ELSE at END WHERE id = p_match;

  WHEN 'end' THEN
    IF NOT playing THEN
      RAISE EXCEPTION 'There is no period to end now' USING ERRCODE = '22023';
    END IF;
    IF m.period = 'first_half' AND NOT EXISTS (SELECT 1 FROM public.match_events e
         WHERE e.match_id = p_match AND e.kind = 'half_time' AND e.voided_at IS NULL) THEN
      mins := public.clock_minute(m.period, m.half_minutes, m.extra_half_minutes, elapsed);
      INSERT INTO public.match_events (id, match_id, team_id, kind, minute, added_minute)
        VALUES (gen_random_uuid(), p_match, NULL, 'half_time', mins[1], mins[2]);
    END IF;
    UPDATE public.matches SET period_started_at = NULL, period_elapsed_seconds = elapsed, added_minutes = NULL,
      period = CASE m.period
        WHEN 'first_half' THEN 'half_time'
        WHEN 'extra_first' THEN 'extra_break'
        WHEN 'extra_second' THEN CASE WHEN level AND m.after_level = 'extra_time_then_penalties' THEN 'penalties'
                                      ELSE 'full_time_pending' END
        ELSE 'full_time_pending' END
      WHERE id = p_match;

  WHEN 'choose' THEN
    choice := p_args->>'choice';
    IF m.period <> 'full_time_pending' THEN
      RAISE EXCEPTION 'Extra time or penalties are chosen at full time' USING ERRCODE = '22023';
    END IF;
    IF NOT level THEN
      RAISE EXCEPTION 'The score is not level; finish the match instead' USING ERRCODE = '23514';
    END IF;
    IF choice IN ('extra_time', 'extra_time_then_penalties') THEN
      IF m.after_level IN ('extra_time', 'extra_time_then_penalties') THEN
        RAISE EXCEPTION 'Extra time was already played; go to penalties or finish' USING ERRCODE = '23514';
      END IF;
      n := coalesce((p_args->>'extra_half_minutes')::integer, m.extra_half_minutes, 15);
      IF n NOT BETWEEN 1 AND 30 THEN
        RAISE EXCEPTION 'A half of extra time is from 1 to 30 minutes' USING ERRCODE = '22023';
      END IF;
      UPDATE public.matches SET period = 'extra_first', extra_half_minutes = n, after_level = choice,
        period_started_at = NULL, period_elapsed_seconds = 0, added_minutes = NULL WHERE id = p_match;
    ELSIF choice = 'penalties' THEN
      UPDATE public.matches SET period = 'penalties', after_level = coalesce(m.after_level, 'penalties'),
        period_started_at = NULL WHERE id = p_match;
    ELSE
      RAISE EXCEPTION 'Choose extra_time, extra_time_then_penalties or penalties' USING ERRCODE = '22023';
    END IF;

  WHEN 'added' THEN
    n := (p_args->>'minutes')::integer;
    IF NOT playing THEN
      RAISE EXCEPTION 'Added time is announced during a period' USING ERRCODE = '22023';
    END IF;
    IF n IS NOT NULL AND n NOT BETWEEN 0 AND 30 THEN
      RAISE EXCEPTION 'Added time is from 0 to 30 minutes' USING ERRCODE = '22023';
    END IF;
    UPDATE public.matches SET added_minutes = n WHERE id = p_match;

  WHEN 'half_minutes' THEN
    n := (p_args->>'minutes')::integer;
    IF n IS NULL OR n NOT BETWEEN 1 AND 60 THEN
      RAISE EXCEPTION 'A half is from 1 to 60 minutes' USING ERRCODE = '22023';
    END IF;
    UPDATE public.matches SET half_minutes = n WHERE id = p_match;

  ELSE
    RAISE EXCEPTION 'Unknown clock action %', p_action USING ERRCODE = '22023';
  END CASE;
END;
$$;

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

  SELECT home_team_id, away_team_id, season_id, result_kind, home_score, away_score, kickoff_undone_at, period INTO m
    FROM public.matches WHERE id = NEW.match_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Match not found' USING ERRCODE = 'P0002';
  END IF;
  IF TG_OP = 'INSERT' AND m.kickoff_undone_at IS NOT NULL AND m.period = 'not_started' THEN
    RAISE EXCEPTION 'Kick off again before recording a match event' USING ERRCODE = '22023';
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

CREATE OR REPLACE FUNCTION public.guard_prediction_write()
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
  SELECT mt.status, mt.date, mt.season_id, mt.kickoff_undone_at INTO m FROM public.matches mt WHERE mt.id = NEW.match_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Match not found.' USING ERRCODE = 'P0002'; END IF;
  IF m.kickoff_undone_at IS NOT NULL OR m.status <> 'scheduled' OR m.date <= now() THEN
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

CREATE OR REPLACE FUNCTION public.save_match_lineup(p_match uuid, p_entry uuid, p_formation text, p_slots jsonb, p_submit boolean DEFAULT false)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_dictator boolean := public.is_dictator();
  v_match public.matches;
  v_entry public.team_entries;
  v_form public.lineup_formations;
  v_lineup public.match_lineups;
  v_submit boolean;
  v_players uuid[] := '{}';
  v_player uuid;
  v_at integer := 0;
  v_item jsonb;
  v_other boolean;
BEGIN
  IF NOT (v_dictator OR public.is_captain_of(p_entry)) THEN
    RAISE EXCEPTION 'Only the captain of this team can set its lineup' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_match FROM public.matches WHERE id = p_match FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Match not found' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO v_entry FROM public.team_entries WHERE id = p_entry;
  IF NOT FOUND OR v_entry.season_id IS DISTINCT FROM v_match.season_id
     OR v_entry.team_id NOT IN (v_match.home_team_id, v_match.away_team_id) THEN
    RAISE EXCEPTION 'That team does not play in this match' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_form FROM public.lineup_formations WHERE key = p_formation;
  IF NOT FOUND THEN RAISE EXCEPTION 'Choose one of the formations' USING ERRCODE = '22023'; END IF;
  IF jsonb_typeof(p_slots) IS DISTINCT FROM 'array' OR jsonb_array_length(p_slots) <> v_form.size THEN
    RAISE EXCEPTION 'A % lineup has % positions', v_form.label, v_form.size USING ERRCODE = '22023';
  END IF;

  IF NOT v_dictator AND (v_match.kickoff_undone_at IS NOT NULL OR v_match.status <> 'scheduled' OR (v_match.date IS NOT NULL AND v_match.date <= now())) THEN
    RAISE EXCEPTION 'The lineup is locked: the match has started' USING ERRCODE = '42501';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_slots) LOOP
    v_at := v_at + 1;
    IF jsonb_typeof(v_item) = 'null' THEN
      v_players := v_players || NULL::uuid;
      CONTINUE;
    END IF;
    IF jsonb_typeof(v_item) <> 'string' OR (v_item #>> '{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      RAISE EXCEPTION 'Each position takes a player' USING ERRCODE = '22023';
    END IF;
    v_player := (v_item #>> '{}')::uuid;
    IF v_player = ANY (v_players) THEN
      RAISE EXCEPTION 'A player can fill only one position' USING ERRCODE = '22023';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.roster_memberships WHERE team_entry_id = p_entry AND player_id = v_player) THEN
      RAISE EXCEPTION 'Choose players from this team''s squad' USING ERRCODE = '22023';
    END IF;
    v_players := v_players || v_player;
  END LOOP;

  SELECT * INTO v_lineup FROM public.match_lineups WHERE match_id = p_match AND team_entry_id = p_entry FOR UPDATE;
  v_submit := coalesce(p_submit, false) OR (FOUND AND v_lineup.status = 'submitted');

  IF v_submit THEN
    IF array_position(v_players, NULL) IS NOT NULL THEN
      RAISE EXCEPTION 'Choose a player for every position before submitting' USING ERRCODE = '22023';
    END IF;
    IF NOT v_dictator THEN
      IF v_match.date IS NULL THEN
        RAISE EXCEPTION 'The match has no kickoff time yet, so a lineup cannot be submitted' USING ERRCODE = '22023';
      END IF;
      IF now() < v_match.date - interval '30 minutes' THEN
        RAISE EXCEPTION 'Lineups can be submitted from 30 minutes before kickoff' USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  IF v_lineup.id IS NULL THEN
    INSERT INTO public.match_lineups (match_id, team_entry_id, formation, status, submitted_at)
      VALUES (p_match, p_entry, p_formation, CASE WHEN v_submit THEN 'submitted' ELSE 'draft' END, CASE WHEN v_submit THEN now() END)
      RETURNING * INTO v_lineup;
  ELSE
    UPDATE public.match_lineups SET formation = p_formation, updated_by = auth.uid(),
      status = CASE WHEN v_submit THEN 'submitted' ELSE 'draft' END,
      submitted_at = CASE WHEN v_submit THEN coalesce(submitted_at, now()) END
      WHERE id = v_lineup.id RETURNING * INTO v_lineup;
  END IF;

  DELETE FROM public.match_lineup_slots WHERE lineup_id = v_lineup.id;
  INSERT INTO public.match_lineup_slots (lineup_id, slot, player_id)
    SELECT v_lineup.id, t.ord::integer, t.player FROM unnest(v_players) WITH ORDINALITY AS t(player, ord) WHERE t.player IS NOT NULL;

  -- Both teams in: publish together. Once the match has kicked off a submitted lineup is public anyway.
  IF v_submit THEN
    SELECT EXISTS (SELECT 1 FROM public.match_lineups WHERE match_id = p_match AND team_entry_id <> p_entry AND status = 'submitted')
      INTO v_other;
    IF v_other OR (v_match.date IS NOT NULL AND v_match.date <= now()) THEN
      UPDATE public.match_lineups SET published_at = coalesce(published_at, now())
        WHERE match_id = p_match AND status = 'submitted';
    END IF;
  END IF;
  RETURN v_lineup.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.match_lineups_view(p_match uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_match public.matches;
  v_dictator boolean := public.is_dictator();
  v_started boolean;
  v_teams jsonb := '[]';
  v_side record;
  v_entry uuid;
  v_edit boolean;
  v_lineup public.match_lineups;
  v_public boolean;
  v_show boolean;
  v_slots jsonb;
  v_roster jsonb;
  v_visible boolean;
BEGIN
  SELECT * INTO v_match FROM public.matches WHERE id = p_match;
  IF NOT FOUND OR NOT public.season_section_readable(v_match.season_id, 'fixtures')
    OR NOT public.season_section_readable(v_match.season_id, 'teams') THEN RETURN NULL; END IF;
  SELECT EXISTS (SELECT 1 FROM public.seasons s JOIN public.divisions d ON d.id = s.division_id
    WHERE s.id = v_match.season_id AND s.visibility = 'public' AND s.archived_at IS NULL
      AND d.visibility = 'public' AND d.archived_at IS NULL) INTO v_visible;
  v_started := v_match.kickoff_undone_at IS NOT NULL OR v_match.status <> 'scheduled' OR (v_match.date IS NOT NULL AND v_match.date <= now());

  FOR v_side IN SELECT * FROM (VALUES ('home', v_match.home_team_id), ('away', v_match.away_team_id)) AS s(side, team_id) LOOP
    SELECT e.id INTO v_entry FROM public.team_entries e WHERE e.team_id = v_side.team_id AND e.season_id = v_match.season_id;
    v_edit := v_entry IS NOT NULL AND (v_dictator OR public.is_captain_of(v_entry));
    IF NOT v_visible AND NOT v_edit THEN CONTINUE; END IF;
    SELECT * INTO v_lineup FROM public.match_lineups WHERE match_id = p_match AND team_entry_id = v_entry;
    v_public := FOUND AND v_lineup.status = 'submitted' AND (v_lineup.published_at IS NOT NULL OR v_started);
    v_show := FOUND AND (v_public OR v_edit);
    v_slots := '[]';
    IF v_show THEN
      SELECT coalesce(jsonb_agg(jsonb_build_object(
          'slot', s.slot, 'player_id', p.id,
          'name', coalesce(nullif(btrim(p.display_name), ''), btrim(p.first_name || ' ' || p.last_name)),
          'jersey_number', r.jersey_number, 'position', r.position, 'overall_rating', p.overall_rating,
          'image_url', p.image_url, 'attributes', p.attributes) ORDER BY s.slot), '[]')
        INTO v_slots
        FROM public.match_lineup_slots s JOIN public.players p ON p.id = s.player_id
        LEFT JOIN public.roster_memberships r ON r.player_id = p.id AND r.team_entry_id = v_entry
        WHERE s.lineup_id = v_lineup.id;
    END IF;
    v_roster := NULL;
    IF v_edit THEN
      SELECT coalesce(jsonb_agg(jsonb_build_object(
          'player_id', p.id, 'name', coalesce(nullif(btrim(p.display_name), ''), btrim(p.first_name || ' ' || p.last_name)),
          'jersey_number', r.jersey_number, 'position', r.position, 'overall_rating', p.overall_rating)
          ORDER BY r.jersey_number NULLS LAST, p.first_name), '[]')
        INTO v_roster FROM public.roster_memberships r JOIN public.players p ON p.id = r.player_id
        WHERE r.team_entry_id = v_entry;
    END IF;
    v_teams := v_teams || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'side', v_side.side, 'team_id', v_side.team_id, 'team_entry_id', v_entry,
      'state', CASE WHEN v_public THEN 'published' WHEN v_started THEN 'missing' ELSE 'waiting' END,
      'can_edit', v_edit,
      'mine_status', CASE WHEN v_edit AND v_lineup.id IS NOT NULL THEN v_lineup.status END,
      'formation', CASE WHEN v_show THEN v_lineup.formation END,
      'slots', v_slots,
      'roster', v_roster)));
  END LOOP;

  RETURN jsonb_build_object(
    'match_id', p_match, 'status', v_match.status, 'server_now', now(), 'can_override', v_dictator,
    'kickoff', v_match.date, 'kickoff_undone_at', v_match.kickoff_undone_at, 'opens_at', v_match.date - interval '30 minutes',
    'teams', v_teams,
    'formations', (SELECT coalesce(jsonb_agg(jsonb_build_object('key', f.key, 'label', f.label, 'size', f.size, 'lines', f.lines) ORDER BY f.sort_order), '[]')
      FROM public.lineup_formations f));
END;
$$;

-- Serialize action admission with kickoff undo. A successful receipt replay remains idempotent.
CREATE FUNCTION public.claim_current_match_action(p_action_id uuid, p_match uuid, p_action text,
  p_hash text, p_kickoff_undone_at timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE
  v_undone_at timestamptz;
  v_claim jsonb;
BEGIN
  IF NOT (public.can_score(p_match) OR public.can_referee(p_match)) THEN
    RAISE EXCEPTION 'You are not assigned to this match' USING ERRCODE = '42501';
  END IF;
  SELECT kickoff_undone_at INTO v_undone_at FROM public.matches WHERE id = p_match FOR UPDATE;
  v_claim := public.claim_match_action(p_action_id, p_match, p_action, p_hash);
  IF v_claim->>'state' = 'new' AND v_undone_at IS DISTINCT FROM p_kickoff_undone_at THEN
    PERFORM public.release_match_action(p_action_id);
    RETURN jsonb_build_object('state', 'kickoff_changed');
  END IF;
  RETURN v_claim;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_current_match_action(uuid, uuid, text, text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_current_match_action(uuid, uuid, text, text, timestamptz) TO authenticated;
