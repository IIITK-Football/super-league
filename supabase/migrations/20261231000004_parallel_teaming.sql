-- A season may schedule teaming independently. A blank opening follows the registration close.
ALTER TABLE public.season_registration_settings
  ADD COLUMN teaming_opens_at timestamptz,
  DROP CONSTRAINT registration_teaming_order,
  ADD CONSTRAINT registration_teaming_order CHECK (
    teaming_closes_at >= COALESCE(teaming_opens_at, closes_at)
  );

CREATE OR REPLACE FUNCTION public.save_registration_settings(p_season uuid, p_settings jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_old public.season_registration_settings;
  v_new public.season_registration_settings;
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can change registration settings' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_settings) IS DISTINCT FROM 'object'
    OR p_settings - ARRAY['opens_at', 'closes_at', 'teaming_opens_at', 'teaming_closes_at', 'squad_min', 'squad_max', 'max_teams', 'captain_applications', 'roll_patterns'] <> '{}'::jsonb THEN
    RAISE EXCEPTION 'Unknown registration setting' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM public.seasons WHERE id = p_season AND archived_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Season not found' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_old FROM public.season_registration_settings WHERE season_id = p_season;
  v_new.season_id := p_season;
  v_new.opens_at := CASE WHEN p_settings ? 'opens_at' THEN (p_settings ->> 'opens_at')::timestamptz ELSE v_old.opens_at END;
  v_new.closes_at := CASE WHEN p_settings ? 'closes_at' THEN (p_settings ->> 'closes_at')::timestamptz ELSE v_old.closes_at END;
  v_new.teaming_opens_at := CASE WHEN p_settings ? 'teaming_opens_at' THEN (p_settings ->> 'teaming_opens_at')::timestamptz ELSE v_old.teaming_opens_at END;
  v_new.teaming_closes_at := CASE WHEN p_settings ? 'teaming_closes_at' THEN (p_settings ->> 'teaming_closes_at')::timestamptz ELSE v_old.teaming_closes_at END;
  v_new.squad_min := COALESCE((p_settings ->> 'squad_min')::integer, v_old.squad_min, 7);
  v_new.squad_max := COALESCE((p_settings ->> 'squad_max')::integer, v_old.squad_max, 12);
  v_new.max_teams := CASE WHEN p_settings ? 'max_teams' THEN (p_settings ->> 'max_teams')::integer ELSE v_old.max_teams END;
  v_new.captain_applications := COALESCE((p_settings ->> 'captain_applications')::boolean, v_old.captain_applications, false);
  v_new.roll_patterns := CASE WHEN p_settings ? 'roll_patterns'
    THEN COALESCE(ARRAY(SELECT jsonb_array_elements_text(p_settings -> 'roll_patterns')), '{}') ELSE COALESCE(v_old.roll_patterns, '{}') END;
  INSERT INTO public.season_registration_settings AS s
    (season_id, opens_at, closes_at, teaming_opens_at, teaming_closes_at, squad_min, squad_max, max_teams, captain_applications, roll_patterns, updated_at, updated_by)
  VALUES (p_season, v_new.opens_at, v_new.closes_at, v_new.teaming_opens_at, v_new.teaming_closes_at, v_new.squad_min, v_new.squad_max, v_new.max_teams,
    v_new.captain_applications, v_new.roll_patterns, now(), auth.uid())
  ON CONFLICT (season_id) DO UPDATE SET opens_at = EXCLUDED.opens_at, closes_at = EXCLUDED.closes_at,
    teaming_opens_at = EXCLUDED.teaming_opens_at, teaming_closes_at = EXCLUDED.teaming_closes_at, squad_min = EXCLUDED.squad_min, squad_max = EXCLUDED.squad_max,
    max_teams = EXCLUDED.max_teams, captain_applications = EXCLUDED.captain_applications,
    roll_patterns = EXCLUDED.roll_patterns, updated_at = now(), updated_by = auth.uid();
END;
$$;

CREATE OR REPLACE FUNCTION public.teaming_require_open(p_season uuid)
RETURNS public.season_registration_settings LANGUAGE plpgsql STABLE SET search_path TO '' AS $$
DECLARE
  v_settings public.season_registration_settings;
  v_now timestamptz := clock_timestamp();
BEGIN
  SELECT * INTO v_settings FROM public.season_registration_settings WHERE season_id = p_season;
  IF NOT FOUND OR COALESCE(v_settings.teaming_opens_at, v_settings.closes_at) IS NULL
    OR v_now < COALESCE(v_settings.teaming_opens_at, v_settings.closes_at) THEN
    IF v_settings.teaming_opens_at IS NOT NULL THEN
      RAISE EXCEPTION 'Teaming has not opened yet' USING ERRCODE = '22023';
    END IF;
    RAISE EXCEPTION 'Teaming opens when registration closes' USING ERRCODE = '22023';
  END IF;
  IF v_settings.teaming_closes_at IS NOT NULL AND v_now >= v_settings.teaming_closes_at THEN
    RAISE EXCEPTION 'Teaming has closed; only a dictator can change rosters now' USING ERRCODE = '22023';
  END IF;
  RETURN v_settings;
END;
$$;

CREATE OR REPLACE FUNCTION public.teaming_is_open(p_season uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT COALESCE((SELECT clock_timestamp() >= COALESCE(r.teaming_opens_at, r.closes_at)
                     AND (r.teaming_closes_at IS NULL OR clock_timestamp() < r.teaming_closes_at)
                   FROM public.season_registration_settings r WHERE r.season_id = p_season), false);
$$;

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
    'opens_at', r.opens_at, 'closes_at', r.closes_at, 'teaming_opens_at', r.teaming_opens_at, 'teaming_closes_at', r.teaming_closes_at,
    'teaming_open', public.teaming_is_open(s.id),
    'captain_applications', r.captain_applications, 'squad_min', r.squad_min, 'squad_max', r.squad_max)
  FROM public.seasons s
  JOIN public.divisions d ON d.id = s.division_id AND d.visibility IN ('public', 'registration') AND d.archived_at IS NULL
  LEFT JOIN public.season_registration_settings r ON r.season_id = s.id
  WHERE s.id = p_season AND s.visibility IN ('public', 'registration') AND s.archived_at IS NULL AND (public.section_flags(s) ->> 'registration')::boolean;
$function$;
