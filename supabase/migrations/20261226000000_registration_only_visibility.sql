-- Registration-only visibility: a division or season can be reachable only through its registration page (and the rules
-- that page links to). Nothing else treats it as public: every other reader keeps testing for 'public', so a
-- registration-only item is absent from lists, menus, standings, fixtures, teams, sharing and the partner feed.

ALTER TABLE public.divisions DROP CONSTRAINT divisions_visibility_check;
ALTER TABLE public.divisions ADD CONSTRAINT divisions_visibility_check CHECK (visibility IN ('public', 'registration', 'hidden'));
ALTER TABLE public.seasons DROP CONSTRAINT seasons_visibility_check;
ALTER TABLE public.seasons ADD CONSTRAINT seasons_visibility_check CHECK (visibility IN ('public', 'registration', 'hidden'));

-- A season that stops being public can no longer be the current one.
CREATE OR REPLACE FUNCTION public.clear_unavailable_current_season()
RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN
  IF NEW.visibility <> 'public' OR NEW.archived_at IS NOT NULL THEN
    NEW.is_current := false;
  END IF;
  RETURN NEW;
END;
$$;

-- The one place that names a registration-reachable season, so the Worker and the page need no wider read on the tables.
-- Only the registration and rules sections are switched on in what it returns, whatever the season has enabled.
CREATE FUNCTION public.registration_scope(p_division text, p_season text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT jsonb_build_object(
    'division', jsonb_build_object('id', d.id, 'slug', d.slug, 'name', d.name, 'short_name', d.short_name,
      'logo_url', d.logo_url, 'primary_color', d.primary_color),
    'season', jsonb_build_object('id', s.id, 'slug', s.slug, 'name', s.name, 'is_current', s.is_current, 'status', s.status,
      'starts_on', s.starts_on, 'ends_on', s.ends_on, 'format', s.format, 'sort_order', s.sort_order,
      'season_sections', (SELECT COALESCE(jsonb_agg(jsonb_build_object('section_key', t.key, 'label', NULL, 'nav_visible', false,
          'sort_order', t.default_sort_order,
          'enabled', t.key IN ('registration', 'rules') AND COALESCE(ss.enabled, t.default_enabled))), '[]'::jsonb)
        FROM public.section_types t
        LEFT JOIN public.season_sections ss ON ss.season_id = s.id AND ss.section_key = t.key)),
    'section_flags', public.section_flags(s))
  FROM public.divisions d
  JOIN public.seasons s ON s.division_id = d.id AND s.archived_at IS NULL AND s.visibility IN ('public', 'registration')
  WHERE d.slug = p_division AND d.archived_at IS NULL AND d.visibility IN ('public', 'registration')
    AND CASE WHEN p_season IS NULL THEN s.is_current ELSE s.slug = p_season END
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.registration_scope(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.registration_scope(text, text) TO anon, authenticated;

-- An applicant picks a hostel by name, so the hostels of a registration-reachable division are readable too.
DROP POLICY "Hostels of public divisions" ON public.hostels;
CREATE POLICY "Hostels of public divisions" ON public.hostels FOR SELECT TO anon USING (
  EXISTS (SELECT 1 FROM public.divisions d WHERE d.id = division_id AND d.visibility IN ('public', 'registration') AND d.archived_at IS NULL));
DROP POLICY "Hostels of visible divisions" ON public.hostels;
CREATE POLICY "Hostels of visible divisions" ON public.hostels FOR SELECT TO authenticated USING (
  public.is_dictator() OR EXISTS (SELECT 1 FROM public.divisions d WHERE d.id = division_id AND d.visibility IN ('public', 'registration') AND d.archived_at IS NULL));

-- The registration readers and the open check accept it as well (bodies unchanged apart from the visibility test).
CREATE OR REPLACE FUNCTION public.registration_form(p_season uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT jsonb_build_object('id', v.id, 'version', v.version, 'published_at', v.published_at, 'fields', v.fields, 'questions', v.questions)
  FROM public.registration_form_versions v
  JOIN public.seasons s ON s.id = v.season_id AND s.visibility IN ('public', 'registration') AND s.archived_at IS NULL
  JOIN public.divisions d ON d.id = s.division_id AND d.visibility IN ('public', 'registration') AND d.archived_at IS NULL
  WHERE v.season_id = p_season AND (public.section_flags(s) ->> 'registration')::boolean
  ORDER BY v.version DESC
  LIMIT 1;
$function$
;
CREATE OR REPLACE FUNCTION public.registration_headcount(p_season uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT count(*)::integer FROM public.player_applications a
  JOIN public.seasons s ON s.id = a.season_id AND s.visibility IN ('public', 'registration') AND s.archived_at IS NULL
  JOIN public.divisions d ON d.id = s.division_id AND d.visibility IN ('public', 'registration') AND d.archived_at IS NULL
  WHERE a.season_id = p_season AND a.status IN ('review', 'confirmed') AND (public.section_flags(s) ->> 'registration')::boolean;
$function$
;
CREATE OR REPLACE FUNCTION public.registration_require_open(p_season uuid)
 RETURNS season_registration_settings
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
  v_settings public.season_registration_settings;
  v_season public.seasons;
  v_now timestamptz := clock_timestamp();
BEGIN
  SELECT * INTO v_season FROM public.seasons s WHERE s.id = p_season AND s.archived_at IS NULL AND s.visibility IN ('public', 'registration')
    AND EXISTS (SELECT 1 FROM public.divisions d WHERE d.id = s.division_id AND d.visibility IN ('public', 'registration') AND d.archived_at IS NULL);
  IF NOT FOUND OR NOT (public.section_flags(v_season) ->> 'registration')::boolean THEN
    RAISE EXCEPTION 'Registration is not available for this season' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_settings FROM public.season_registration_settings WHERE season_id = p_season;
  IF NOT FOUND OR v_settings.opens_at IS NULL OR v_settings.closes_at IS NULL THEN
    RAISE EXCEPTION 'Registration has not been scheduled for this season' USING ERRCODE = '22023';
  END IF;
  IF v_now < v_settings.opens_at THEN
    RAISE EXCEPTION 'Registration has not opened yet' USING ERRCODE = '22023';
  END IF;
  IF v_now >= v_settings.closes_at THEN
    RAISE EXCEPTION 'Registration has closed' USING ERRCODE = '22023';
  END IF;
  RETURN v_settings;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.season_registration_window(p_season uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT jsonb_build_object(
    'phase', CASE WHEN r.opens_at IS NULL OR r.closes_at IS NULL THEN 'unset'
                  WHEN now() < r.opens_at THEN 'upcoming'
                  WHEN now() < r.closes_at THEN 'open'
                  ELSE 'closed' END,
    'opens_at', r.opens_at, 'closes_at', r.closes_at, 'teaming_closes_at', r.teaming_closes_at,
    'teaming_open', r.closes_at IS NOT NULL AND now() >= r.closes_at AND (r.teaming_closes_at IS NULL OR now() < r.teaming_closes_at),
    'captain_applications', r.captain_applications, 'squad_min', r.squad_min, 'squad_max', r.squad_max)
  FROM public.seasons s
  JOIN public.divisions d ON d.id = s.division_id AND d.visibility IN ('public', 'registration') AND d.archived_at IS NULL
  LEFT JOIN public.season_registration_settings r ON r.season_id = s.id
  WHERE s.id = p_season AND s.visibility IN ('public', 'registration') AND s.archived_at IS NULL AND (public.section_flags(s) ->> 'registration')::boolean;
$function$
;
CREATE OR REPLACE FUNCTION public.season_rules(p_season uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT jsonb_build_object('id', v.id, 'version', v.version, 'published_at', v.published_at, 'blocks', v.blocks)
  FROM public.season_rules_versions v
  JOIN public.seasons s ON s.id = v.season_id AND s.visibility IN ('public', 'registration') AND s.archived_at IS NULL
  JOIN public.divisions d ON d.id = s.division_id AND d.visibility IN ('public', 'registration') AND d.archived_at IS NULL
  WHERE v.season_id = p_season AND (public.section_flags(s) ->> 'rules')::boolean
  ORDER BY v.version DESC
  LIMIT 1;
$function$
;
