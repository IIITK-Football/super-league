-- A null switch inherits the original access of the section.
ALTER TABLE public.season_sections ADD COLUMN requires_login boolean;

CREATE FUNCTION public.season_requires_login(p_season uuid, p_section text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT p_season IS NOT NULL AND coalesce(
    (SELECT requires_login FROM public.season_sections WHERE season_id = p_season AND section_key = p_section),
    p_section IN ('stats', 'fantasy'));
$$;

CREATE FUNCTION public.season_section_readable(p_season uuid, p_section text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT coalesce(auth.role() = 'service_role', false)
    OR (auth.uid() IS NOT NULL AND NOT public.signin_account_restricted(auth.uid()))
    OR (auth.uid() IS NULL AND NOT public.season_requires_login(p_season, p_section));
$$;

CREATE FUNCTION public.section_access(p_season public.seasons)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO '' AS $$
  SELECT jsonb_object_agg(t.key, public.season_section_readable(p_season.id, t.key))
  FROM public.section_types t;
$$;

CREATE OR REPLACE FUNCTION public.save_season_sections(p_season uuid, p_sections jsonb)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path TO '' AS $$
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can update sections' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.seasons WHERE id = p_season FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Season not found' USING ERRCODE = 'P0002';
  END IF;
  IF jsonb_typeof(p_sections) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Provide a section list' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_sections) <> (SELECT count(*) FROM public.section_types)
    OR jsonb_array_length(p_sections) <> (SELECT count(DISTINCT value->>'section_key') FROM jsonb_array_elements(p_sections))
    OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(p_sections) AS element(value)
      WHERE jsonb_typeof(value->'section_key') IS DISTINCT FROM 'string'
        OR jsonb_typeof(value->'enabled') IS DISTINCT FROM 'boolean'
        OR jsonb_typeof(value->'nav_visible') IS DISTINCT FROM 'boolean'
        OR (value ? 'requires_login' AND jsonb_typeof(value->'requires_login') <> 'boolean')
        OR (value ? 'label' AND jsonb_typeof(value->'label') NOT IN ('null', 'string'))
        OR (value ? 'settings' AND jsonb_typeof(value->'settings') <> 'object')
    ) THEN
    RAISE EXCEPTION 'Provide valid settings for every section exactly once' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.season_sections (season_id, section_key, label, enabled, nav_visible, sort_order, settings, requires_login)
  SELECT p_season, value->>'section_key', NULLIF(btrim(value->>'label'), ''),
    (value->>'enabled')::boolean, (value->>'nav_visible')::boolean, position,
    COALESCE(value->'settings', old.settings, '{}'::jsonb),
    COALESCE((value->>'requires_login')::boolean, old.requires_login)
  FROM jsonb_array_elements(p_sections) WITH ORDINALITY AS input(value, position)
  LEFT JOIN public.season_sections old ON old.season_id = p_season AND old.section_key = value->>'section_key'
  ON CONFLICT (season_id, section_key) DO UPDATE SET label = EXCLUDED.label, enabled = EXCLUDED.enabled,
    nav_visible = EXCLUDED.nav_visible, sort_order = EXCLUDED.sort_order, settings = EXCLUDED.settings, requires_login = EXCLUDED.requires_login;
END;
$$;

CREATE POLICY season_fixture_access ON public.matches AS RESTRICTIVE FOR SELECT TO anon, authenticated
  USING (public.season_section_readable(season_id, 'fixtures'));
CREATE POLICY season_roster_access ON public.roster_memberships AS RESTRICTIVE FOR SELECT TO anon, authenticated
  USING (public.season_section_readable(season_id, 'teams'));
CREATE FUNCTION public.player_card_readable(p_player uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM public.roster_memberships WHERE player_id = p_player
  ) OR EXISTS (
    SELECT 1 FROM public.roster_memberships rm
    JOIN public.seasons s ON s.id = rm.season_id
    JOIN public.divisions d ON d.id = s.division_id
    WHERE rm.player_id = p_player AND s.visibility IN ('public', 'registration')
      AND d.visibility IN ('public', 'registration') AND s.archived_at IS NULL AND d.archived_at IS NULL
      AND public.season_section_readable(s.id, 'teams')
  );
$$;
CREATE POLICY season_player_card_access ON public.players AS RESTRICTIVE FOR SELECT TO anon
  USING (public.player_card_readable(id));
CREATE POLICY season_event_access ON public.match_events AS RESTRICTIVE FOR SELECT TO anon, authenticated
  USING (EXISTS (SELECT 1 FROM public.matches m WHERE m.id = match_events.match_id
    AND public.season_section_readable(m.season_id, 'stats')
    AND public.season_section_readable(m.season_id, 'teams')));

-- News published for the whole league remains available independently of a season. A season's own articles follow its News switch.
ALTER TABLE public.newsletter ADD COLUMN season_id uuid REFERENCES public.seasons(id);
CREATE INDEX newsletter_season_id_idx ON public.newsletter (season_id);
CREATE POLICY season_news_access ON public.newsletter AS RESTRICTIVE FOR SELECT TO anon, authenticated
  USING (public.season_section_readable(season_id, 'news'));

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
  WHERE v.season_id = p_season AND public.season_section_readable(p_season, 'rules') AND (public.section_flags(s) ->> 'rules')::boolean
  ORDER BY v.version DESC
  LIMIT 1;
$function$
;

CREATE OR REPLACE FUNCTION public.registration_form(p_season uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT jsonb_build_object('id', v.id, 'version', v.version, 'published_at', v.published_at,
    'fields', public.registration_fut_fields(v.fields), 'questions', v.questions)
  FROM public.registration_form_versions v
  JOIN public.seasons s ON s.id = v.season_id AND s.visibility IN ('public', 'registration') AND s.archived_at IS NULL
  JOIN public.divisions d ON d.id = s.division_id AND d.visibility IN ('public', 'registration') AND d.archived_at IS NULL
  WHERE v.season_id = p_season AND public.season_section_readable(p_season, 'registration') AND (public.section_flags(s) ->> 'registration')::boolean
  ORDER BY v.version DESC
  LIMIT 1;
$function$;

CREATE OR REPLACE FUNCTION public.registration_headcount(p_season uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT count(*)::integer FROM public.player_applications a
  JOIN public.seasons s ON s.id = a.season_id AND s.visibility IN ('public', 'registration') AND s.archived_at IS NULL
  JOIN public.divisions d ON d.id = s.division_id AND d.visibility IN ('public', 'registration') AND d.archived_at IS NULL
  WHERE a.season_id = p_season AND public.season_section_readable(p_season, 'registration') AND a.status IN ('review', 'confirmed') AND (public.section_flags(s) ->> 'registration')::boolean;
$function$
;

CREATE OR REPLACE FUNCTION public.season_fantasy_leaderboard(p_season uuid, p_limit integer DEFAULT 100)
RETURNS TABLE (user_id uuid, points integer, graded_predictions integer)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO ''
SET row_security TO 'off'
AS $$
  SELECT p.user_id, sum(COALESCE(p.points_awarded, 0))::integer, (count(*) FILTER (WHERE p.status = 'graded'))::integer
  FROM public.predictions p
  JOIN public.matches m ON m.id = p.match_id
  JOIN public.seasons s ON s.id = m.season_id
  WHERE m.season_id = p_season AND public.season_section_readable(p_season, 'fantasy')
    AND s.visibility = 'public' AND s.archived_at IS NULL
  GROUP BY p.user_id
  HAVING sum(COALESCE(p.points_awarded, 0)) > 0
  ORDER BY 2 DESC, p.user_id
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500)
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
  WHERE s.id = p_season AND public.season_section_readable(p_season, 'registration') AND s.visibility IN ('public', 'registration') AND s.archived_at IS NULL AND (public.section_flags(s) ->> 'registration')::boolean;
$function$;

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
  v_started := v_match.status <> 'scheduled' OR (v_match.date IS NOT NULL AND v_match.date <= now());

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
    'kickoff', v_match.date, 'opens_at', v_match.date - interval '30 minutes',
    'teams', v_teams,
    'formations', (SELECT coalesce(jsonb_agg(jsonb_build_object('key', f.key, 'label', f.label, 'size', f.size, 'lines', f.lines) ORDER BY f.sort_order), '[]')
      FROM public.lineup_formations f));
END;
$$;

CREATE OR REPLACE FUNCTION public.share_target(p_division text, p_season text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_season public.seasons;
  v_division public.divisions;
  v_base public.share_content;
  v_match public.matches;
  v_content public.share_content;
  v_home text;
  v_away text;
BEGIN
  SELECT d.* INTO v_division FROM public.divisions d WHERE d.slug = p_division AND d.visibility = 'public' AND d.archived_at IS NULL;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT s.* INTO v_season FROM public.seasons s
  WHERE s.division_id = v_division.id AND s.visibility = 'public' AND s.archived_at IS NULL
    AND ((p_season IS NULL AND s.is_current) OR (p_season IS NOT NULL AND (s.slug = p_season)));
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF NOT public.season_section_readable(v_season.id, 'fixtures') THEN
    RETURN jsonb_build_object('division', v_division.slug, 'division_name', v_division.name,
      'season', v_season.slug, 'season_name', v_season.name,
      'destination', '/' || v_division.slug || '/' || v_season.slug || '/fixtures');
  END IF;
  SELECT c.* INTO v_base FROM public.share_content c WHERE c.season_id = v_season.id AND c.kind = 'division';

  IF v_base.pinned_match_id IS NOT NULL THEN
    SELECT m.* INTO v_match FROM public.matches m WHERE m.id = v_base.pinned_match_id AND m.season_id = v_season.id;
  END IF;
  IF v_match.id IS NULL THEN
    SELECT m.* INTO v_match FROM public.matches m WHERE m.season_id = v_season.id AND m.status = 'live'
    ORDER BY COALESCE(m.timer_start_time, m.date), m.id LIMIT 1;
  END IF;
  IF v_match.id IS NULL THEN
    SELECT m.* INTO v_match FROM public.matches m WHERE m.season_id = v_season.id AND m.status = 'scheduled' AND m.date >= now()
    ORDER BY m.date, m.id LIMIT 1;
  END IF;

  IF v_match.id IS NOT NULL THEN
    SELECT t.name INTO v_home FROM public.teams t WHERE t.id = v_match.home_team_id;
    SELECT t.name INTO v_away FROM public.teams t WHERE t.id = v_match.away_team_id;
    SELECT c.* INTO v_content FROM public.share_content c WHERE c.kind = 'match' AND c.match_id = v_match.id AND c.custom;
    IF v_content.id IS NULL AND v_match.stage_id IS NOT NULL THEN
      SELECT c.* INTO v_content FROM public.share_content c WHERE c.kind = 'stage' AND c.season_id = v_season.id AND c.stage_id = v_match.stage_id AND c.custom;
    END IF;
  END IF;
  IF NOT COALESCE(v_base.custom, false) THEN
    v_base.title := NULL;
    v_base.description := NULL;
    v_base.message := NULL;
    v_base.image_url := NULL;
  END IF;

  RETURN jsonb_build_object(
    'division', v_division.slug, 'division_name', v_division.name, 'season', v_season.slug, 'season_name', v_season.name,
    'match', CASE WHEN v_match.id IS NULL THEN NULL ELSE jsonb_build_object(
      'id', v_match.id, 'status', v_match.status, 'date', v_match.date, 'home', v_home, 'away', v_away) END,
    'destination', CASE WHEN v_match.id IS NOT NULL AND COALESCE(v_base.destination, 'match') = 'match' THEN '/matches/' || v_match.id
                        ELSE '/' || v_division.slug || '/' || v_season.slug || '/fixtures' END,
    'title', COALESCE(v_content.title, v_base.title),
    'description', COALESCE(v_content.description, v_base.description),
    'message', COALESCE(v_content.message, v_base.message),
    'image_url', COALESCE(v_content.image_url, v_base.image_url));
END;
$$;

-- Keep the existing share renderer. Only the gate wrapper and its neutral result are public.
ALTER FUNCTION public.share_meta(text, jsonb) RENAME TO share_meta_unchecked;
REVOKE ALL ON FUNCTION public.share_meta_unchecked(text, jsonb) FROM PUBLIC, anon, authenticated, service_role;
CREATE OR REPLACE FUNCTION public.share_meta(p_scope text, p_params jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  target_season uuid;
  target_section text;
  target_path text;
  share jsonb;
  short public.short_links;
BEGIN
  IF p_scope = 'short' THEN
    SELECT * INTO short FROM public.short_links WHERE code = p_params->>'code';
    IF NOT FOUND THEN RETURN NULL; END IF;
    share := public.share_meta(short.scope, short.params);
    IF share IS NULL THEN RETURN NULL; END IF;
    RETURN share || jsonb_build_object('url', '/s/' || short.code, 'path', short.target);
  ELSIF p_scope IN ('section', 'registration') THEN
    SELECT s.id INTO target_season FROM public.seasons s JOIN public.divisions d ON d.id = s.division_id
    WHERE s.slug = p_params->>'season' AND d.slug = p_params->>'division'
      AND s.archived_at IS NULL AND d.archived_at IS NULL
      AND (s.visibility = 'public' OR (p_scope = 'registration' AND s.visibility = 'registration'))
      AND (d.visibility = 'public' OR (p_scope = 'registration' AND d.visibility = 'registration'))
      AND (p_scope = 'registration' OR coalesce((public.section_flags(s) ->> (p_params->>'section'))::boolean, false));
    target_section := CASE WHEN p_scope = 'registration' THEN 'registration' ELSE p_params->>'section' END;
    target_path := '/' || (p_params->>'division') || '/' || (p_params->>'season') || '/' || target_section;
  ELSIF p_scope IN ('match', 'article') AND coalesce(p_params->>'id', '') ~ '^[a-f0-9-]{36}$' THEN
    IF p_scope = 'match' THEN
      SELECT m.season_id INTO target_season FROM public.matches m JOIN public.seasons s ON s.id = m.season_id
      JOIN public.divisions d ON d.id = s.division_id WHERE m.id::text = p_params->>'id'
        AND s.visibility = 'public' AND d.visibility = 'public' AND s.archived_at IS NULL AND d.archived_at IS NULL;
      target_section := 'fixtures';
      target_path := '/matches/' || (p_params->>'id');
    ELSE
      SELECT n.season_id INTO target_season FROM public.newsletter n WHERE n.id::text = p_params->>'id';
      target_section := 'news';
      target_path := '/article/' || (p_params->>'id');
    END IF;
  END IF;
  IF target_season IS NOT NULL AND public.season_requires_login(target_season, target_section) THEN
    RETURN jsonb_build_object('title', 'Sign in · Super League', 'description', 'Sign in to view this page.',
      'path', target_path, 'url', target_path, 'image', NULL, 'fallback_image', NULL);
  END IF;
  RETURN public.share_meta_unchecked(p_scope, p_params);
END;
$$;
REVOKE ALL ON FUNCTION public.share_meta(text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.share_meta(text, jsonb) TO anon, authenticated, service_role;

CREATE FUNCTION public.record_requires_login(p_kind text, p_id text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT CASE p_kind
    WHEN 'match' THEN coalesce((SELECT public.season_requires_login(m.season_id, 'fixtures')
      FROM public.matches m JOIN public.seasons s ON s.id = m.season_id JOIN public.divisions d ON d.id = s.division_id
      WHERE m.id = CASE WHEN p_id ~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' THEN p_id::uuid END
        AND s.visibility = 'public' AND s.archived_at IS NULL AND d.visibility = 'public' AND d.archived_at IS NULL), false)
    WHEN 'article' THEN coalesce((SELECT public.season_requires_login(n.season_id, 'news')
      FROM public.newsletter n
      WHERE n.id = CASE WHEN p_id ~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' THEN p_id::uuid END), false)
    ELSE false END;
$$;

CREATE OR REPLACE FUNCTION public.registration_scope(p_division text, p_season text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT jsonb_build_object(
    'division', jsonb_build_object('id', d.id, 'slug', d.slug, 'name', d.name, 'short_name', d.short_name,
      'logo_url', d.logo_url, 'primary_color', d.primary_color),
    'season', jsonb_build_object('id', s.id, 'slug', s.slug, 'name', s.name, 'is_current', s.is_current, 'status', s.status,
      'starts_on', s.starts_on, 'ends_on', s.ends_on, 'format', s.format, 'sort_order', s.sort_order,
      'season_sections', (SELECT COALESCE(jsonb_agg(jsonb_build_object('section_key', t.key, 'label', NULL, 'nav_visible', false,
          'sort_order', t.default_sort_order, 'requires_login', ss.requires_login,
          'enabled', t.key IN ('registration', 'rules', 'teams') AND COALESCE(ss.enabled, t.default_enabled))), '[]'::jsonb)
        FROM public.section_types t
        LEFT JOIN public.season_sections ss ON ss.season_id = s.id AND ss.section_key = t.key)),
    'section_flags', public.section_flags(s))
  FROM public.divisions d
  JOIN public.seasons s ON s.division_id = d.id AND s.archived_at IS NULL AND s.visibility IN ('public', 'registration')
  WHERE d.slug = p_division AND d.archived_at IS NULL AND d.visibility IN ('public', 'registration')
    AND CASE WHEN p_season IS NULL THEN s.is_current OR s.visibility = 'registration' OR d.visibility = 'registration'
             ELSE s.slug = p_season END
  ORDER BY s.is_current DESC, s.sort_order, s.starts_on DESC NULLS LAST, s.slug DESC
  LIMIT 1;
$$;

CREATE POLICY season_stage_access ON public.competition_stages AS RESTRICTIVE FOR SELECT TO anon, authenticated
  USING (public.season_section_readable(season_id, 'standings'));
CREATE POLICY season_bracket_access ON public.bracket_slots AS RESTRICTIVE FOR SELECT TO anon, authenticated
  USING (EXISTS (SELECT 1 FROM public.competition_stages s WHERE s.id = bracket_slots.stage_id
    AND public.season_section_readable(s.season_id, 'fixtures')));
CREATE POLICY season_rule_version_access ON public.season_rules_versions AS RESTRICTIVE FOR SELECT TO anon, authenticated
  USING (public.season_section_readable(season_id, 'rules'));
CREATE POLICY season_registration_setting_access ON public.season_registration_settings AS RESTRICTIVE FOR SELECT TO anon, authenticated
  USING (public.season_section_readable(season_id, 'registration'));
CREATE POLICY season_registration_form_access ON public.registration_form_versions AS RESTRICTIVE FOR SELECT TO anon, authenticated
  USING (public.season_section_readable(season_id, 'registration'));

-- This raw change feed has no app consumers. Realtime DELETE payloads cannot use row policies.
ALTER PUBLICATION supabase_realtime DROP TABLE public.matches;
