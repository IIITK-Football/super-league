-- A dictator deletes a registered team that has no fixtures. `team_entry_delete_check` says what blocks the delete and
-- what it would remove; `delete_team_entry` does it in one transaction. Dictator only. Forward only; nothing existing changes.

CREATE FUNCTION public.team_entry_delete_check(p_entry uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_entry public.team_entries%ROWTYPE;
  v_fixtures jsonb;
  v_events integer;
  v_lineups integer;
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can delete a team' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_entry FROM public.team_entries WHERE id = p_entry;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Team not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', m.id, 'date', m.date, 'status', m.status,
      'home', th.name, 'away', ta.name) ORDER BY m.date NULLS LAST, m.id), '[]'::jsonb)
    INTO v_fixtures
    FROM public.matches m
    JOIN public.teams th ON th.id = m.home_team_id
    JOIN public.teams ta ON ta.id = m.away_team_id
   WHERE m.season_id = v_entry.season_id AND v_entry.team_id IN (m.home_team_id, m.away_team_id);

  SELECT count(*) INTO v_events FROM public.match_events e JOIN public.matches m ON m.id = e.match_id
   WHERE m.season_id = v_entry.season_id AND e.team_id = v_entry.team_id;
  SELECT count(*) INTO v_lineups FROM public.match_lineups WHERE team_entry_id = p_entry;

  RETURN jsonb_build_object(
    'entry_id', p_entry,
    'fixtures', v_fixtures,
    'events', v_events,
    'lineups', v_lineups,
    'blocked', jsonb_array_length(v_fixtures) > 0 OR v_events > 0 OR v_lineups > 0,
    'removes', jsonb_build_object(
      'roster_places', (SELECT count(*) FROM public.roster_memberships WHERE team_entry_id = p_entry),
      'captain_assignments', (SELECT count(*) FROM public.captain_assignments WHERE team_entry_id = p_entry),
      'captain_requests', (SELECT count(*) FROM public.captain_requests WHERE team_entry_id = p_entry),
      'offers', (SELECT count(*) FROM public.team_offers WHERE team_entry_id = p_entry),
      'join_links', (SELECT count(*) FROM public.team_join_links WHERE team_entry_id = p_entry),
      'group_places', (SELECT count(*) FROM public.group_entries g JOIN public.competition_stages s ON s.id = g.stage_id
                        WHERE s.season_id = v_entry.season_id AND g.team_id = v_entry.team_id)));
END;
$$;

CREATE FUNCTION public.delete_team_entry(p_entry uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_check jsonb := public.team_entry_delete_check(p_entry);
  v_entry public.team_entries%ROWTYPE;
  v_club_deleted boolean := false;
BEGIN
  IF (v_check ->> 'blocked')::boolean THEN
    RAISE EXCEPTION 'This team has fixtures. Remove or reassign them first.' USING ERRCODE = '23503', DETAIL = (v_check -> 'fixtures')::text;
  END IF;
  SELECT * INTO v_entry FROM public.team_entries WHERE id = p_entry;

  DELETE FROM public.roster_memberships WHERE team_entry_id = p_entry;
  DELETE FROM public.captain_assignments WHERE team_entry_id = p_entry;
  DELETE FROM public.captain_requests WHERE team_entry_id = p_entry;
  DELETE FROM public.team_offers WHERE team_entry_id = p_entry;
  DELETE FROM public.team_join_links WHERE team_entry_id = p_entry;
  DELETE FROM public.group_entries g USING public.competition_stages s
   WHERE s.id = g.stage_id AND s.season_id = v_entry.season_id AND g.team_id = v_entry.team_id;
  UPDATE public.stage_rank_overrides o SET team_ids = array_remove(o.team_ids, v_entry.team_id)
   FROM public.competition_stages s WHERE s.id = o.stage_id AND s.season_id = v_entry.season_id AND v_entry.team_id = ANY (o.team_ids);
  DELETE FROM public.team_entries WHERE id = p_entry;

  -- The club goes only when no other season, fixture, event, group place or request still points at it.
  IF NOT EXISTS (SELECT 1 FROM public.team_entries WHERE team_id = v_entry.team_id)
     AND NOT EXISTS (SELECT 1 FROM public.matches WHERE v_entry.team_id IN (home_team_id, away_team_id))
     AND NOT EXISTS (SELECT 1 FROM public.match_events WHERE team_id = v_entry.team_id)
     AND NOT EXISTS (SELECT 1 FROM public.group_entries WHERE team_id = v_entry.team_id)
     AND NOT EXISTS (SELECT 1 FROM public.captain_requests WHERE team_id = v_entry.team_id) THEN
    DELETE FROM public.teams WHERE id = v_entry.team_id;
    v_club_deleted := true;
  END IF;

  INSERT INTO public.audit_log (actor_id, actor_role, action, table_name, record_id, changes)
  VALUES (auth.uid(), 'dictator', 'delete', 'team_entries', p_entry::text,
    jsonb_build_object('operation', 'delete_team_entry', 'team_id', v_entry.team_id, 'season_id', v_entry.season_id,
      'removed', v_check -> 'removes', 'club_deleted', v_club_deleted));
  RETURN jsonb_build_object('club_deleted', v_club_deleted, 'removed', v_check -> 'removes');
END;
$$;

REVOKE ALL ON FUNCTION public.team_entry_delete_check(uuid), public.delete_team_entry(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.team_entry_delete_check(uuid), public.delete_team_entry(uuid) TO authenticated, service_role;
