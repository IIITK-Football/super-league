-- The dictator's registration Review queue.
--   * registration_review_queue(season): the open identity requests of a season's applications, and every open
--     correction (a correction belongs to no season), each with the applicant from registration_applicants, the
--     account's current identity, and the players it could be linked to: the unlinked players waiting for the
--     account's email (legacy_match) or the player the applicant claimed (played_before).
--   * registration_link_search(query): unlinked players by name for a dictator linking by hand. Unlike the
--     applicant's search it answers a dictator who has a player of their own.
-- Dictators only. Additive.

CREATE FUNCTION public.registration_review_queue(p_season uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can review registration' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'id', r.id, 'kind', r.kind, 'created_at', r.created_at, 'details', r.details,
      'application_id', r.application_id, 'user_id', r.user_id,
      'applicant', CASE WHEN a.id IS NULL THEN NULL ELSE jsonb_build_object(
        'name', a.name, 'legal_name', a.legal_name, 'roll_number', a.roll_number, 'roll_year', a.roll_year,
        'hostel_name', a.hostel_name, 'status', a.status, 'submitted_at', a.submitted_at) END,
      'current', CASE WHEN pr.user_id IS NULL THEN NULL ELSE jsonb_build_object('legal_name', pr.legal_name, 'roll_number', pr.roll_number) END,
      'email', u.email,
      'candidates', COALESCE((
        SELECT jsonb_agg(jsonb_build_object('id', p.id, 'name', btrim(p.first_name || ' ' || p.last_name),
          'place', public.player_latest_place(p.id)) ORDER BY p.first_name, p.last_name)
        FROM public.players p
        WHERE p.user_id IS NULL AND (
          (r.kind = 'legacy_match' AND p.id IN (SELECT k.player_id FROM public.player_link_keys k WHERE k.email = lower(btrim(u.email::text))))
          OR (r.kind = 'played_before' AND p.id::text = r.details ->> 'player_id'))), '[]'::jsonb)
    ) ORDER BY r.created_at)
    FROM public.application_identity_requests r
    LEFT JOIN public.registration_applicants a ON a.id = r.application_id
    LEFT JOIN public.account_private_profiles pr ON pr.user_id = r.user_id
    LEFT JOIN auth.users u ON u.id = r.user_id
    WHERE r.status = 'open' AND (r.kind = 'correction' OR a.season_id = p_season)), '[]'::jsonb);
END;
$$;
COMMENT ON FUNCTION public.registration_review_queue(uuid) IS 'Dictators only: open identity requests of a season (and every open correction) with the applicant and link candidates.';
REVOKE ALL ON FUNCTION public.registration_review_queue(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.registration_review_queue(uuid) TO authenticated, service_role;

CREATE FUNCTION public.registration_link_search(p_query text)
RETURNS TABLE (id uuid, name text, place text) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_q text := btrim(COALESCE(p_query, ''));
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can search players to link' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_q) < 2 THEN RETURN; END IF;
  RETURN QUERY
  SELECT p.id, btrim(p.first_name || ' ' || p.last_name), public.player_latest_place(p.id)
  FROM public.players p
  WHERE p.user_id IS NULL AND btrim(p.first_name || ' ' || p.last_name) ILIKE '%' || replace(replace(v_q, '%', ''), '_', '') || '%'
  ORDER BY 2 LIMIT 12;
END;
$$;
COMMENT ON FUNCTION public.registration_link_search(text) IS 'Dictators only: unlinked players by name, to link an applicant by hand.';
REVOKE ALL ON FUNCTION public.registration_link_search(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.registration_link_search(text) TO authenticated, service_role;
