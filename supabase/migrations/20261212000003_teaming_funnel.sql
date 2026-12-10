-- The dictator's teaming figures and lists, from the same views (D-12 point 5, SL-045's funnel):
--   * registration_applicants gains a trailing team_entry_id (the applicant's place this season, or null), so placed and
--     unplaced applicants are counted from the rows the lists show.
--   * season_team_squads: each team entry of a season with its squad count, read by the funnel (teams under the squad
--     minimum) and by the unplaced list (the teams a player can be placed on).
--   * registration_funnel gains `teaming`: placed, unplaced, teams and teams under the squad minimum.
--   * unplaced_players(season): every confirmed registrant without a place, with the card a dictator edits first and a
--     suggested team (a hint only: a former team of the player with room, else the emptiest team with room).
--   * registration_share(division, season): what the registration address's share preview needs, for anyone.
-- The view keeps its columns and their order; one is added at the end. Nothing else changes.

CREATE OR REPLACE VIEW public.registration_applicants WITH (security_invoker = true) AS
SELECT
  a.id,
  a.season_id,
  a.user_id,
  a.player_id,
  a.status,
  a.submitted_at,
  a.created_at,
  a.updated_at,
  COALESCE(NULLIF(btrim(pl.display_name), ''), NULLIF(btrim(concat_ws(' ', pl.first_name, pl.last_name)), ''), a.legal_name, p.legal_name) AS name,
  COALESCE(a.legal_name, p.legal_name) AS legal_name,
  COALESCE(a.roll_number, p.roll_number) AS roll_number,
  public.registration_roll_year(COALESCE(a.roll_number, p.roll_number)) AS roll_year,
  h.id AS hostel_id,
  h.name AS hostel_name,
  COALESCE(a.phone, p.phone) AS phone,
  a.positions,
  a.foot,
  a.jersey,
  a.custom,
  a.played_before,
  a.refusal_reason,
  a.form_version_id,
  a.rules_version_id,
  (SELECT m.team_entry_id FROM public.roster_memberships m WHERE m.player_id = a.player_id AND m.season_id = a.season_id) AS team_entry_id
FROM public.player_applications a
LEFT JOIN public.account_private_profiles p ON p.user_id = a.user_id
LEFT JOIN public.players pl ON pl.id = a.player_id
JOIN public.seasons s ON s.id = a.season_id
LEFT JOIN public.hostels h ON h.id = COALESCE(a.hostel_id, p.hostel_id) AND h.division_id = s.division_id;

CREATE VIEW public.season_team_squads WITH (security_invoker = true) AS
SELECT e.id AS team_entry_id, e.season_id, t.id AS team_id, t.name, t.short_name, t.logo_url, t.team_color,
  (SELECT count(*) FROM public.roster_memberships m WHERE m.team_entry_id = e.id)::integer AS squad_count
FROM public.team_entries e
JOIN public.teams t ON t.id = e.team_id;
COMMENT ON VIEW public.season_team_squads IS 'Each team entry with its squad count. The funnel''s teams under the squad minimum and the placement lists read it.';
REVOKE ALL ON public.season_team_squads FROM anon, public;
GRANT SELECT ON public.season_team_squads TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.registration_funnel(p_season uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path TO '' AS $$
DECLARE
  v_result jsonb;
  v_min integer := COALESCE((SELECT r.squad_min FROM public.season_registration_settings r WHERE r.season_id = p_season), 7);
  v_max integer := COALESCE((SELECT r.squad_max FROM public.season_registration_settings r WHERE r.season_id = p_season), 12);
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can see the registration funnel' USING ERRCODE = '42501';
  END IF;
  WITH rows AS (
    SELECT status, hostel_id, hostel_name, roll_year, team_entry_id FROM public.registration_applicants WHERE season_id = p_season
  ),
  counts AS (
    SELECT jsonb_build_object(
      'started', count(*),
      'draft', count(*) FILTER (WHERE status = 'draft'),
      'confirmed', count(*) FILTER (WHERE status = 'confirmed'),
      'review', count(*) FILTER (WHERE status = 'review'),
      'refused', count(*) FILTER (WHERE status = 'refused'),
      'withdrawn', count(*) FILTER (WHERE status = 'withdrawn')) AS c,
      count(*) FILTER (WHERE status = 'confirmed' AND team_entry_id IS NOT NULL) AS placed,
      count(*) FILTER (WHERE status = 'confirmed' AND team_entry_id IS NULL) AS unplaced
    FROM rows
  )
  SELECT jsonb_build_object(
    'statuses', (SELECT c FROM counts),
    'hostels', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', hostel_id, 'name', hostel_name, 'started', n, 'confirmed', confirmed)
        ORDER BY hostel_name NULLS LAST)
      FROM (SELECT hostel_id, hostel_name, count(*) AS n, count(*) FILTER (WHERE status = 'confirmed') AS confirmed
            FROM rows GROUP BY hostel_id, hostel_name) g), '[]'::jsonb),
    'years', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('year', roll_year, 'started', n, 'confirmed', confirmed) ORDER BY roll_year DESC NULLS LAST)
      FROM (SELECT roll_year, count(*) AS n, count(*) FILTER (WHERE status = 'confirmed') AS confirmed
            FROM rows GROUP BY roll_year) g), '[]'::jsonb),
    'teaming', jsonb_build_object(
      'placed', (SELECT placed FROM counts),
      'unplaced', (SELECT unplaced FROM counts),
      'teams', (SELECT count(*) FROM public.season_team_squads q WHERE q.season_id = p_season),
      'under_min', (SELECT count(*) FROM public.season_team_squads q WHERE q.season_id = p_season AND q.squad_count < v_min),
      'squad_min', v_min, 'squad_max', v_max)
  ) INTO v_result;
  RETURN v_result;
END;
$$;
COMMENT ON FUNCTION public.registration_funnel(uuid) IS 'Dictators only: a season''s applications counted by status, hostel and roll year, and placed, unplaced and teams under the squad minimum, from registration_applicants and season_team_squads.';

-- The players left over after teaming, for the dictator to edit and place by hand.
CREATE FUNCTION public.unplaced_players(p_season uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_min integer := COALESCE((SELECT r.squad_min FROM public.season_registration_settings r WHERE r.season_id = p_season), 7);
  v_max integer := COALESCE((SELECT r.squad_max FROM public.season_registration_settings r WHERE r.season_id = p_season), 12);
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can see unplaced players' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'squad_min', v_min, 'squad_max', v_max,
    'teaming_open', public.teaming_is_open(p_season),
    'teams', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('team_entry_id', q.team_entry_id, 'team_id', q.team_id, 'name', q.name, 'short_name', q.short_name,
          'logo_url', q.logo_url, 'squad_count', q.squad_count) ORDER BY q.name)
      FROM public.season_team_squads q WHERE q.season_id = p_season), '[]'::jsonb),
    'players', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
          'application_id', a.id, 'user_id', a.user_id, 'player_id', a.player_id, 'name', a.name, 'legal_name', a.legal_name,
          'roll_number', a.roll_number, 'roll_year', a.roll_year, 'hostel_name', a.hostel_name, 'positions', a.positions,
          'foot', a.foot, 'jersey', a.jersey, 'submitted_at', a.submitted_at,
          'card', jsonb_build_object('first_name', p.first_name, 'last_name', p.last_name, 'display_name', p.display_name,
            'image_url', p.image_url, 'overall_rating', p.overall_rating, 'attributes', p.attributes),
          'history', public.public_career(a.player_id, NULL, p_season),
          'suggested', CASE WHEN sug.team_entry_id IS NULL THEN NULL ELSE jsonb_build_object('team_entry_id', sug.team_entry_id, 'name', sug.name) END)
        ORDER BY a.name)
      FROM public.registration_applicants a
      JOIN public.players p ON p.id = a.player_id
      LEFT JOIN LATERAL (
        SELECT q.team_entry_id, q.name FROM public.season_team_squads q
        WHERE q.season_id = p_season AND q.squad_count < v_max
        ORDER BY (q.team_id IN (SELECT e2.team_id FROM public.roster_memberships m2 JOIN public.team_entries e2 ON e2.id = m2.team_entry_id
                                WHERE m2.player_id = a.player_id)) DESC, q.squad_count, q.name
        LIMIT 1) sug ON true
      WHERE a.season_id = p_season AND a.status = 'confirmed' AND a.team_entry_id IS NULL), '[]'::jsonb));
END;
$$;

-- The registration address's share preview: the division, the season and whether registration is open, with its close.
-- Only for a public season that has the registration section on; otherwise null.
CREATE FUNCTION public.registration_share(p_division text, p_season text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT jsonb_build_object('division', d.name, 'season', s.name, 'phase', w ->> 'phase', 'closes_at', w -> 'closes_at')
  FROM public.divisions d
  JOIN public.seasons s ON s.division_id = d.id AND s.slug = p_season
  CROSS JOIN LATERAL public.season_registration_window(s.id) AS w
  WHERE d.slug = p_division AND w IS NOT NULL;
$$;

REVOKE ALL ON FUNCTION public.unplaced_players(uuid), public.registration_share(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.unplaced_players(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.registration_share(text, text) TO anon, authenticated;
