-- Season exports and their integrity report, for dictators.
--   * season_integrity_findings(season): what looks wrong in a season's registrations, rosters, matches and events, one
--     row per kind of problem with the affected records (at most 50 shown, the true count kept). Problems break a figure
--     or a link; notes are worth a look but can be right (a team not placed yet, a goal nobody is credited with).
--   * record_season_export(season, kind, format, rows, filters): writes an export into the append-only audit history.
-- Dictators only. Additive.

CREATE FUNCTION public.season_integrity_findings(p_season uuid)
RETURNS TABLE (code text, severity text, total integer, records jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can read the integrity report' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  WITH raw (code, severity, id, label) AS (
    -- Sent in (or confirmed) without something every applicant must give.
    SELECT 'incomplete_registration', 'problem', a.id::text,
           COALESCE(a.name, 'No name') || ' (' || concat_ws(', ',
             CASE WHEN a.legal_name IS NULL OR btrim(a.legal_name) = '' THEN 'legal name' END,
             CASE WHEN a.roll_number IS NULL OR btrim(a.roll_number) = '' THEN 'roll number' END,
             CASE WHEN a.phone IS NULL OR btrim(a.phone) = '' THEN 'mobile' END) || ' missing)'
    FROM public.registration_applicants a
    WHERE a.season_id = p_season AND a.status IN ('review', 'confirmed')
      AND (COALESCE(btrim(a.legal_name), '') = '' OR COALESCE(btrim(a.roll_number), '') = '' OR COALESCE(btrim(a.phone), '') = '')
    UNION ALL
    -- Two live registrations for one player.
    SELECT 'duplicate_player', 'problem', a.id::text, COALESCE(a.name, 'No name') || ' (player on ' || n.c || ' registrations)'
    FROM public.registration_applicants a
    JOIN (SELECT player_id, count(*) AS c FROM public.player_applications
          WHERE season_id = p_season AND player_id IS NOT NULL AND status IN ('review', 'confirmed') GROUP BY player_id HAVING count(*) > 1) n
      ON n.player_id = a.player_id
    WHERE a.season_id = p_season AND a.status IN ('review', 'confirmed')
    UNION ALL
    -- Two live registrations with one roll number.
    SELECT 'duplicate_roll_number', 'problem', a.id::text, COALESCE(a.name, 'No name') || ' (' || a.roll_number || ' on ' || n.c || ' registrations)'
    FROM public.registration_applicants a
    JOIN (SELECT upper(btrim(roll_number)) AS roll, count(*) AS c FROM public.registration_applicants
          WHERE season_id = p_season AND status IN ('review', 'confirmed') AND COALESCE(btrim(roll_number), '') <> '' GROUP BY 1 HAVING count(*) > 1) n
      ON n.roll = upper(btrim(a.roll_number))
    WHERE a.season_id = p_season AND a.status IN ('review', 'confirmed')
    UNION ALL
    -- A registration linked to a player that belongs to a different account.
    SELECT 'link_conflict', 'problem', a.id::text, COALESCE(a.name, 'No name') || ' (player is linked to another account)'
    FROM public.registration_applicants a JOIN public.players p ON p.id = a.player_id
    WHERE a.season_id = p_season AND a.status IN ('review', 'confirmed') AND p.user_id IS NOT NULL AND p.user_id <> a.user_id
    UNION ALL
    SELECT 'confirmed_not_placed', 'note', a.id::text, COALESCE(a.name, 'No name')
    FROM public.registration_applicants a
    WHERE a.season_id = p_season AND a.status = 'confirmed'
      AND NOT EXISTS (SELECT 1 FROM public.roster_memberships m WHERE m.player_id = a.player_id AND m.season_id = p_season)
    UNION ALL
    SELECT 'roster_not_registered', 'note', m.id::text, btrim(p.first_name || ' ' || p.last_name) || ' (' || t.name || ')'
    FROM public.roster_memberships m
    JOIN public.players p ON p.id = m.player_id
    JOIN public.team_entries te ON te.id = m.team_entry_id JOIN public.teams t ON t.id = te.team_id
    WHERE m.season_id = p_season
      AND NOT EXISTS (SELECT 1 FROM public.player_applications a WHERE a.season_id = p_season AND a.player_id = m.player_id AND a.status = 'confirmed')
    UNION ALL
    -- Matches that are under way or played need both teams, and both must be in the season.
    SELECT 'match_team_missing', 'problem', m.id::text, 'Match on ' || COALESCE(to_char(m.date AT TIME ZONE 'UTC', 'YYYY-MM-DD'), 'no date') || ' has no ' ||
           CASE WHEN m.home_team_id IS NULL AND m.away_team_id IS NULL THEN 'teams' WHEN m.home_team_id IS NULL THEN 'home team' ELSE 'away team' END
    FROM public.matches m
    WHERE m.season_id = p_season AND m.status IN ('live', 'completed') AND (m.home_team_id IS NULL OR m.away_team_id IS NULL)
    UNION ALL
    SELECT 'match_team_not_entered', 'problem', m.id::text, 'Match on ' || COALESCE(to_char(m.date AT TIME ZONE 'UTC', 'YYYY-MM-DD'), 'no date') || ': ' || t.name || ' is not entered in this season'
    FROM public.matches m
    CROSS JOIN LATERAL (VALUES (m.home_team_id), (m.away_team_id)) AS side(team_id)
    JOIN public.teams t ON t.id = side.team_id
    WHERE m.season_id = p_season
      AND NOT EXISTS (SELECT 1 FROM public.team_entries te WHERE te.team_id = side.team_id AND te.season_id = p_season)
    UNION ALL
    -- An event for a team that is not in its match.
    SELECT 'event_wrong_team', 'problem', e.id::text, e.kind || ' for ' || t.name || ', who did not play in that match'
    FROM public.match_events e JOIN public.matches m ON m.id = e.match_id JOIN public.teams t ON t.id = e.team_id
    WHERE m.season_id = p_season AND e.voided_at IS NULL AND e.team_id IS DISTINCT FROM m.home_team_id AND e.team_id IS DISTINCT FROM m.away_team_id
    UNION ALL
    -- An event for a player with no roster place in the season.
    SELECT 'event_player_not_rostered', 'note', e.id::text, e.kind || ' by ' || btrim(p.first_name || ' ' || p.last_name) || ' (no team this season)'
    FROM public.match_events e JOIN public.matches m ON m.id = e.match_id JOIN public.players p ON p.id = e.player_id
    WHERE m.season_id = p_season AND e.voided_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM public.roster_memberships r WHERE r.player_id = e.player_id AND r.season_id = p_season)
    UNION ALL
    -- A played match whose events add up to more goals than its score, or fewer (goals nobody is credited with).
    SELECT CASE WHEN d.eh > m.home_score OR d.ea > m.away_score THEN 'score_below_events' ELSE 'score_above_events' END,
           CASE WHEN d.eh > m.home_score OR d.ea > m.away_score THEN 'problem' ELSE 'note' END,
           m.id::text,
           COALESCE(h.name, '?') || ' ' || m.home_score || ' - ' || m.away_score || ' ' || COALESCE(a.name, '?') ||
             ' (events say ' || d.eh || ' - ' || d.ea || ')'
    FROM public.matches m
    LEFT JOIN public.teams h ON h.id = m.home_team_id LEFT JOIN public.teams a ON a.id = m.away_team_id
    CROSS JOIN LATERAL (
      SELECT count(*) FILTER (WHERE (e.kind = 'goal' AND e.team_id = m.home_team_id) OR (e.kind = 'own_goal' AND e.team_id = m.away_team_id))::integer AS eh,
             count(*) FILTER (WHERE (e.kind = 'goal' AND e.team_id = m.away_team_id) OR (e.kind = 'own_goal' AND e.team_id = m.home_team_id))::integer AS ea
      FROM public.match_events e WHERE e.match_id = m.id AND e.voided_at IS NULL) d
    WHERE m.season_id = p_season AND m.status = 'completed' AND m.result_kind = 'played'
      AND (d.eh <> COALESCE(m.home_score, 0) OR d.ea <> COALESCE(m.away_score, 0))
  ), grouped AS (
    SELECT r.code, min(r.severity) AS severity, count(*)::integer AS total,
           jsonb_agg(jsonb_build_object('id', r.id, 'label', r.label) ORDER BY r.label) AS recs
    FROM raw r GROUP BY r.code
  )
  SELECT g.code, g.severity, g.total, (SELECT COALESCE(jsonb_agg(x), '[]'::jsonb) FROM (SELECT x FROM jsonb_array_elements(g.recs) x LIMIT 50) s)
  FROM grouped g ORDER BY (g.severity = 'problem') DESC, g.code;
END;
$$;
COMMENT ON FUNCTION public.season_integrity_findings(uuid) IS 'Dictators only: the integrity report of one season, one row per kind of finding with its affected records.';
REVOKE ALL ON FUNCTION public.season_integrity_findings(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.season_integrity_findings(uuid) TO authenticated, service_role;

-- A season export, written to the history. The history's trigger refuses edits and deletes; this is the one insert.
CREATE FUNCTION public.record_season_export(p_season uuid, p_kind text, p_format text, p_rows integer, p_filters jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can export season data' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.seasons WHERE id = p_season) THEN
    RAISE EXCEPTION 'Unknown season' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.audit_log (actor_id, actor_role, action, table_name, record_id, changes)
  VALUES (auth.uid(), 'authenticated', 'insert', 'season_exports', p_season::text,
    jsonb_build_object('kind', p_kind, 'format', p_format, 'rows', p_rows, 'filters', COALESCE(p_filters, '{}'::jsonb)));
END;
$$;
COMMENT ON FUNCTION public.record_season_export(uuid, text, text, integer, jsonb) IS 'Dictators only: records a season export (kind, format, row count, filters) in the audit history.';
REVOKE ALL ON FUNCTION public.record_season_export(uuid, text, text, integer, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_season_export(uuid, text, text, integer, jsonb) TO authenticated, service_role;
