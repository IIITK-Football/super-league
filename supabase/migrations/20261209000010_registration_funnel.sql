-- The dictator's live registration funnel and the lists it opens, from one view.
--   * registration_applicants: one row per application with the applicant's name, roll number, roll year and hostel
--     resolved from the application, falling back to the account's saved identity and contact (a saved hostel counts
--     only when it belongs to the season's division). It runs with the
--     caller's rights, so the base tables' row-level security applies: dictators see every row, an applicant only
--     their own, everyone else nothing.
--   * registration_roll_year: the entry year a roll number starts with (2023bcs0001 -> 2023), or null.
--   * registration_funnel(season): counts by status, by hostel and by roll year, grouped from that same view, so a
--     figure always equals the filtered list it opens. Dictators only.
-- Additive: a function, a view and a function; nothing existing changes.

CREATE FUNCTION public.registration_roll_year(p_roll text)
RETURNS integer LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path TO '' AS $$
  SELECT (substring(p_roll FROM '^(20[0-9]{2})'))::integer;
$$;
COMMENT ON FUNCTION public.registration_roll_year(text) IS 'The entry year a roll number starts with, or null when it starts with none.';

CREATE VIEW public.registration_applicants WITH (security_invoker = true) AS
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
  a.rules_version_id
FROM public.player_applications a
LEFT JOIN public.account_private_profiles p ON p.user_id = a.user_id
LEFT JOIN public.players pl ON pl.id = a.player_id
JOIN public.seasons s ON s.id = a.season_id
LEFT JOIN public.hostels h ON h.id = COALESCE(a.hostel_id, p.hostel_id) AND h.division_id = s.division_id;
COMMENT ON VIEW public.registration_applicants IS 'One row per application, with name, roll year and hostel resolved. The funnel and the dictator''s lists both read it.';

REVOKE ALL ON public.registration_applicants FROM anon, public;
GRANT SELECT ON public.registration_applicants TO authenticated, service_role;

CREATE FUNCTION public.registration_funnel(p_season uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path TO '' AS $$
DECLARE
  v_result jsonb;
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can see the registration funnel' USING ERRCODE = '42501';
  END IF;
  WITH rows AS (
    SELECT status, hostel_id, hostel_name, roll_year FROM public.registration_applicants WHERE season_id = p_season
  ),
  counts AS (
    SELECT jsonb_build_object(
      'started', count(*),
      'draft', count(*) FILTER (WHERE status = 'draft'),
      'confirmed', count(*) FILTER (WHERE status = 'confirmed'),
      'review', count(*) FILTER (WHERE status = 'review'),
      'refused', count(*) FILTER (WHERE status = 'refused'),
      'withdrawn', count(*) FILTER (WHERE status = 'withdrawn')) AS c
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
            FROM rows GROUP BY roll_year) g), '[]'::jsonb)
  ) INTO v_result;
  RETURN v_result;
END;
$$;
COMMENT ON FUNCTION public.registration_funnel(uuid) IS 'Dictators only: a season''s applications counted by status, hostel and roll year, from registration_applicants.';

REVOKE ALL ON FUNCTION public.registration_funnel(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.registration_funnel(uuid) TO authenticated, service_role;
