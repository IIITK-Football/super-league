-- Fixture posters, part 2 (SL-128): the result poster, stale posters never shown, one short link per poster version,
-- and the season's choice of background plate. Forward-only.

-- A match that reaches full time (or leaves it), or whose finished score is corrected, no longer matches its poster.
-- The flag is set even without a poster, so the result poster is due; earlier finished matches are untouched.
CREATE FUNCTION public.matches_poster_result()
RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN
  IF (NEW.status IS DISTINCT FROM OLD.status AND (NEW.status = 'completed' OR OLD.status = 'completed'))
     OR (NEW.status = 'completed' AND (NEW.home_score IS DISTINCT FROM OLD.home_score OR NEW.away_score IS DISTINCT FROM OLD.away_score
         OR NEW.home_penalties IS DISTINCT FROM OLD.home_penalties OR NEW.away_penalties IS DISTINCT FROM OLD.away_penalties)) THEN
    NEW.poster_stale := true;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.matches_poster_result() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER matches_poster_result BEFORE UPDATE OF status, home_score, away_score, home_penalties, away_penalties ON public.matches
  FOR EACH ROW EXECUTE FUNCTION public.matches_poster_result();

ALTER TABLE public.matches DROP COLUMN poster_needed;
ALTER TABLE public.matches
  ADD COLUMN poster_needed boolean GENERATED ALWAYS AS (
    home_team_id IS NOT NULL AND away_team_id IS NOT NULL
    AND ((status = 'scheduled' AND (share_image_url IS NULL OR poster_stale)) OR (status = 'completed' AND poster_stale))) STORED;
COMMENT ON COLUMN public.matches.poster_needed IS 'A fixture without a current poster, or a result whose poster is not drawn yet.';

-- The season's background plate, chosen by a dictator in Share settings.
ALTER TABLE public.seasons
  ADD COLUMN poster_plate text NOT NULL DEFAULT 'fog' CONSTRAINT seasons_poster_plate CHECK (poster_plate IN ('fog', 'stadium'));

CREATE FUNCTION public.set_season_poster_plate(p_season uuid, p_plate text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can change share settings.' USING ERRCODE = '42501';
  END IF;
  IF p_plate IS NULL OR p_plate NOT IN ('fog', 'stadium') THEN
    RAISE EXCEPTION 'Choose a poster background.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.seasons SET poster_plate = p_plate WHERE id = p_season;
  IF NOT FOUND THEN RAISE EXCEPTION 'Season not found.' USING ERRCODE = 'P0002'; END IF;
  -- Upcoming posters drawn on the old background are due again.
  UPDATE public.matches SET poster_stale = true
  WHERE season_id = p_season AND status = 'scheduled' AND share_image_url IS NOT NULL AND NOT poster_stale;
END;
$$;
REVOKE ALL ON FUNCTION public.set_season_poster_plate(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_season_poster_plate(uuid, text) TO authenticated;

-- A stale poster shows the wrong time or score: the next cover is used until it is redrawn.
CREATE OR REPLACE FUNCTION public.share_meta(p_scope text, p_params jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_site public.share_site;
  v_home public.share_content;
  v_division public.divisions;
  v_season public.seasons;
  v_div_page public.share_content;
  v_season_page public.share_content;
  v_page public.share_content;
  v_fixture public.share_content;
  v_own public.share_content;
  v_stage public.share_content;
  v_match public.matches;
  v_short public.short_links;
  v_result jsonb;
  v_found jsonb;
  v_window jsonb;
  v_title text;
  v_description text;
  v_image text;
  v_known boolean := false;
  v_alt text;
  v_url text;
  v_path text;
  v_where text;
  v_label text;
  v_section text := p_params ->> 'section';
  v_home_name text;
  v_away_name text;
  v_when text;
  v_article record;
  v_invite record;
  v_token text := p_params ->> 'token';
  v_known_cover constant text := '-1200x630\.(jpe?g|png|webp)$';
BEGIN
  IF jsonb_typeof(p_params) IS DISTINCT FROM 'object' THEN RETURN NULL; END IF;
  SELECT * INTO v_site FROM public.share_site;
  SELECT * INTO v_home FROM public.share_content WHERE kind = 'page' AND scope = 'home';

  IF p_scope = 'short' THEN
    SELECT * INTO v_short FROM public.short_links WHERE code = p_params ->> 'code';
    IF NOT FOUND THEN RETURN NULL; END IF;
    v_result := public.share_meta(v_short.scope, v_short.params);
    IF v_result IS NULL THEN RETURN NULL; END IF;
    RETURN v_result || jsonb_build_object('url', '/s/' || v_short.code, 'path', v_short.target);
  END IF;

  IF p_scope IN ('site', 'home', 'wc') THEN
    v_path := CASE p_scope WHEN 'home' THEN '/' WHEN 'wc' THEN '/wc' END;
    IF p_scope = 'wc' THEN
      v_title := 'World Cup 2026 fantasy';
      v_description := 'The World Cup 2026 fantasy archive: group predictions and the knockout bracket.';
    ELSIF v_home.custom THEN
      v_title := v_home.title;
      v_description := v_home.description;
    END IF;

  ELSIF p_scope = 'join' THEN
    v_path := CASE WHEN v_token ~ '^[0-9a-f]{64}$' THEN '/join/' ELSE '/j/' END || COALESCE(v_token, '');
    SELECT t.name AS team, t.logo_url, d.name AS division, s.name AS season INTO v_invite
    FROM public.team_join_links l
    JOIN public.team_entries e ON e.id = l.team_entry_id
    JOIN public.teams t ON t.id = e.team_id
    JOIN public.seasons s ON s.id = e.season_id AND s.visibility IN ('public', 'registration') AND s.archived_at IS NULL
    JOIN public.divisions d ON d.id = s.division_id AND d.visibility IN ('public', 'registration') AND d.archived_at IS NULL
    WHERE v_token ~ '^([0-9a-f]{64}|[0-9A-Za-z]{16})$' AND l.token_hash = public.join_token_hash(v_token)
      AND l.revoked_at IS NULL AND l.expires_at > now();
    IF v_invite.team IS NOT NULL THEN
      v_title := 'Join ' || v_invite.team || ' · ' || v_invite.division || ' ' || v_invite.season;
      v_description := 'Open the team invite in ' || v_site.site_name || '.';
      IF v_invite.logo_url IS NOT NULL THEN v_image := v_invite.logo_url; v_alt := v_invite.team || ' crest'; END IF;
    ELSE
      v_title := 'Team invite';
      v_description := 'Open ' || v_site.site_name || ' to check this team invite.';
    END IF;

  ELSIF p_scope = 'article' THEN
    IF COALESCE(p_params ->> 'id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RETURN NULL; END IF;
    SELECT n.id, n.title, n.summary, n.image_url INTO v_article FROM public.newsletter n WHERE n.id = (p_params ->> 'id')::uuid;
    IF v_article.id IS NULL THEN RETURN NULL; END IF;
    SELECT * INTO v_page FROM public.share_content WHERE kind = 'page' AND scope = 'article';
    v_path := '/article/' || v_article.id;
    v_title := v_article.title;
    IF v_page.custom THEN
      v_description := v_page.description;
      IF v_page.image_url IS NOT NULL THEN v_image := v_page.image_url; v_known := true; v_alt := v_article.title; END IF;
    ELSE
      v_description := regexp_replace(btrim(v_article.summary), '[\r\n]+', ' ', 'g');
      IF v_article.image_url IS NOT NULL THEN v_image := v_article.image_url; v_alt := v_article.title; END IF;
    END IF;

  ELSIF p_scope = 'match' THEN
    IF COALESCE(p_params ->> 'id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RETURN NULL; END IF;
    SELECT m.* INTO v_match FROM public.matches m WHERE m.id = (p_params ->> 'id')::uuid;
    IF v_match.id IS NULL THEN RETURN NULL; END IF;
    SELECT s.* INTO v_season FROM public.seasons s WHERE s.id = v_match.season_id AND s.visibility = 'public' AND s.archived_at IS NULL;
    IF v_season.id IS NULL THEN RETURN NULL; END IF;
    v_path := '/matches/' || v_match.id;

  ELSIF p_scope = 'go' THEN
    v_found := public.share_target(p_params ->> 'division', p_params ->> 'season');
    IF v_found IS NULL THEN RETURN NULL; END IF;
    SELECT s.* INTO v_season FROM public.seasons s JOIN public.divisions d ON d.id = s.division_id
    WHERE d.slug = v_found ->> 'division' AND s.slug = v_found ->> 'season';
    v_path := '/go/' || (v_found ->> 'division') || '/' || (v_found ->> 'season');
    IF v_found -> 'match' IS NOT NULL AND jsonb_typeof(v_found -> 'match') = 'object' THEN
      SELECT m.* INTO v_match FROM public.matches m WHERE m.id = (v_found -> 'match' ->> 'id')::uuid;
    END IF;

  ELSIF p_scope IN ('division', 'season', 'section', 'registration') THEN
    SELECT d.* INTO v_division FROM public.divisions d
    WHERE d.slug = p_params ->> 'division' AND d.archived_at IS NULL
      AND (d.visibility = 'public' OR (p_scope = 'registration' AND d.visibility = 'registration'));
    IF v_division.id IS NULL THEN RETURN NULL; END IF;
    SELECT s.* INTO v_season FROM public.seasons s
    WHERE s.division_id = v_division.id AND s.archived_at IS NULL
      AND (s.visibility = 'public' OR (p_scope = 'registration' AND s.visibility = 'registration'))
      AND ((p_scope = 'division' AND s.is_current) OR (p_scope <> 'division' AND s.slug = p_params ->> 'season'));
    IF v_season.id IS NULL THEN RETURN NULL; END IF;
    IF p_scope = 'section' THEN
      IF v_section IS NULL OR v_section NOT IN ('fixtures', 'standings', 'teams', 'stats', 'news', 'rules', 'fantasy')
         OR NOT COALESCE((public.section_flags(v_season) ->> v_section)::boolean, false) THEN
        RETURN NULL;
      END IF;
    END IF;
    v_path := '/' || v_division.slug || CASE WHEN p_scope = 'division' THEN '' ELSE '/' || v_season.slug END
      || CASE p_scope WHEN 'section' THEN '/' || v_section WHEN 'registration' THEN '/registration' ELSE '' END;
  ELSE
    RETURN NULL;
  END IF;

  -- Season and division context: the rows that supply the season's and the division's covers and text.
  IF v_season.id IS NOT NULL THEN
    IF v_division.id IS NULL THEN SELECT d.* INTO v_division FROM public.divisions d WHERE d.id = v_season.division_id; END IF;
    IF v_division.visibility <> 'public' AND p_scope <> 'registration' OR v_division.archived_at IS NOT NULL THEN RETURN NULL; END IF;
    SELECT * INTO v_div_page FROM public.share_content WHERE kind = 'page' AND scope = 'division' AND division_id = v_division.id;
    SELECT * INTO v_season_page FROM public.share_content WHERE kind = 'page' AND scope = 'season' AND season_id = v_season.id;
    SELECT * INTO v_fixture FROM public.share_content WHERE kind = 'division' AND season_id = v_season.id;
    v_where := v_division.name || ' ' || v_season.name;
  END IF;

  IF p_scope IN ('division', 'season') THEN
    IF v_season_page.custom THEN
      v_title := v_season_page.title; v_description := v_season_page.description;
      IF v_season_page.image_url IS NOT NULL THEN v_image := v_season_page.image_url; v_known := true; END IF;
    ELSIF v_div_page.custom THEN
      v_title := v_div_page.title; v_description := v_div_page.description;
    ELSE
      v_title := v_where;
      v_description := COALESCE(NULLIF(btrim(v_division.description), ''), 'Fixtures, live scores, standings and squads') || ' · ' || v_where;
    END IF;

  ELSIF p_scope IN ('section', 'registration') THEN
    SELECT * INTO v_page FROM public.share_content WHERE kind = 'page' AND season_id = v_season.id
      AND scope = CASE WHEN p_scope = 'registration' THEN 'registration' ELSE v_section END;
    IF v_page.custom THEN
      v_title := v_page.title; v_description := v_page.description;
      IF v_page.image_url IS NOT NULL THEN v_image := v_page.image_url; v_known := true; END IF;
    ELSIF p_scope = 'registration' THEN
      v_window := public.season_registration_window(v_season.id);
      IF v_window ->> 'phase' = 'open' AND v_window ->> 'closes_at' IS NOT NULL THEN
        v_title := 'Registration open · closes ' || to_char((v_window ->> 'closes_at')::timestamptz AT TIME ZONE 'Asia/Kolkata', 'FMDD Mon YYYY');
        v_description := 'Register for ' || v_where || '.';
      ELSE
        v_title := 'Registration · ' || v_where;
        v_description := 'Registration for ' || v_where || '.';
      END IF;
    ELSE
      SELECT COALESCE(ss.label, st.label) INTO v_label FROM public.section_types st
      LEFT JOIN public.season_sections ss ON ss.section_key = st.key AND ss.season_id = v_season.id WHERE st.key = v_section;
      v_title := COALESCE(v_label, initcap(v_section)) || ' · ' || v_where;
      v_description := CASE v_section
        WHEN 'fixtures' THEN 'Fixtures, live scores and results'
        WHEN 'standings' THEN 'The table: points, goal difference and form'
        WHEN 'teams' THEN 'Every squad and its player cards'
        WHEN 'stats' THEN 'Top scorers, assists and cards'
        WHEN 'news' THEN 'News and match reports'
        WHEN 'rules' THEN 'The rules and the format'
        WHEN 'fantasy' THEN 'Predict the scores and the scorers' END || ' · ' || v_where || '.';
    END IF;

  ELSIF v_match.id IS NOT NULL THEN
    SELECT t.name INTO v_home_name FROM public.teams t WHERE t.id = v_match.home_team_id;
    SELECT t.name INTO v_away_name FROM public.teams t WHERE t.id = v_match.away_team_id;
    SELECT * INTO v_own FROM public.share_content WHERE kind = 'match' AND match_id = v_match.id;
    IF v_match.stage_id IS NOT NULL THEN
      SELECT * INTO v_stage FROM public.share_content WHERE kind = 'stage' AND season_id = v_season.id AND stage_id = v_match.stage_id;
    END IF;
    v_when := CASE WHEN v_match.status = 'live' THEN 'Live now'
                   WHEN v_match.status IN ('finished', 'completed') AND v_match.home_score IS NOT NULL
                     THEN 'Full time ' || v_match.home_score || '–' || v_match.away_score
                   WHEN v_match.date IS NOT NULL THEN to_char(v_match.date AT TIME ZONE 'Asia/Kolkata', 'FMDD Mon YYYY, FMHH12:MI AM') END;
    IF p_scope = 'go' AND v_found ->> 'title' IS NOT NULL THEN v_title := v_found ->> 'title'; END IF;
    v_title := COALESCE(v_title, CASE WHEN v_own.custom THEN v_own.title END, CASE WHEN v_stage.custom THEN v_stage.title END,
      CASE WHEN v_fixture.custom THEN v_fixture.title END, COALESCE(v_home_name, 'TBD') || ' vs ' || COALESCE(v_away_name, 'TBD'));
    v_description := COALESCE(CASE WHEN p_scope = 'go' THEN v_found ->> 'description' END,
      CASE WHEN v_own.custom THEN v_own.description END, CASE WHEN v_stage.custom THEN v_stage.description END,
      CASE WHEN v_fixture.custom THEN v_fixture.description END, v_where || COALESCE(' · ' || v_when, ''));
    -- The fixture's custom cover, then its poster.
    IF v_own.custom AND v_own.image_url IS NOT NULL THEN v_image := v_own.image_url; v_known := v_image ~ v_known_cover;
    ELSIF v_match.share_image_url IS NOT NULL AND NOT v_match.poster_stale THEN v_image := v_match.share_image_url; v_known := true;
    ELSIF v_stage.custom AND v_stage.image_url IS NOT NULL THEN v_image := v_stage.image_url; v_known := v_image ~ v_known_cover;
    END IF;
    IF v_image IS NOT NULL THEN v_alt := COALESCE(v_home_name, 'TBD') || ' vs ' || COALESCE(v_away_name, 'TBD'); END IF;

  ELSIF p_scope = 'go' THEN
    v_title := COALESCE(v_found ->> 'title', v_where);
    v_description := COALESCE(v_found ->> 'description', 'Fixtures, live scores and results · ' || v_where || '.');
  END IF;

  -- Crawlers fetch only web addresses of raster images: an inline or SVG picture gives way to the next cover.
  IF v_image IS NOT NULL AND (v_image !~ '^(https?://|/[^/])' OR v_image ~* '\.svg(\?|$)') THEN
    v_image := NULL; v_known := false; v_alt := NULL;
  END IF;

  -- The season's cover, the division's, then the site's.
  IF v_image IS NULL AND v_season.id IS NOT NULL THEN
    IF v_fixture.custom AND v_fixture.image_url IS NOT NULL THEN v_image := v_fixture.image_url; v_known := v_image ~ v_known_cover;
    ELSIF v_season_page.custom AND v_season_page.image_url IS NOT NULL THEN v_image := v_season_page.image_url; v_known := true;
    ELSIF v_div_page.custom AND v_div_page.image_url IS NOT NULL THEN v_image := v_div_page.image_url; v_known := true;
    END IF;
  END IF;
  IF v_image IS NULL THEN
    IF v_home.custom AND v_home.image_url IS NOT NULL THEN v_image := v_home.image_url; v_alt := v_home.title;
    ELSE v_image := v_site.cover_url; v_alt := v_site.cover_alt;
    END IF;
    v_known := true;
  END IF;

  v_title := COALESCE(NULLIF(btrim(v_title), ''), v_site.site_name);
  v_description := COALESCE(NULLIF(btrim(v_description), ''), v_site.description);
  RETURN jsonb_build_object(
    'title', v_title, 'description', v_description, 'site_name', v_site.site_name,
    'image', jsonb_build_object('url', v_image, 'width', CASE WHEN v_known THEN 1200 END, 'height', CASE WHEN v_known THEN 630 END,
      'type', public.share_image_type(v_image), 'alt', COALESCE(v_alt, v_title)),
    'url', v_path, 'path', v_path);
END;
$$;

CREATE OR REPLACE FUNCTION public.create_short_link(p_scope text, p_params jsonb, p_version text DEFAULT '')
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_meta jsonb;
  v_target text;
  v_version text := COALESCE(p_version, '');
  v_code text;
BEGIN
  IF p_scope IS NULL OR p_scope NOT IN ('home', 'division', 'season', 'section', 'registration', 'match', 'article', 'go', 'wc')
     OR jsonb_typeof(p_params) IS DISTINCT FROM 'object' OR v_version !~ '^[0-9A-Za-z._-]{0,40}$' THEN
    RAISE EXCEPTION 'That page cannot have a short link.' USING ERRCODE = '22023';
  END IF;
  v_meta := public.share_meta(p_scope, p_params);
  IF v_meta IS NULL THEN
    RAISE EXCEPTION 'Only a public page can have a short link.' USING ERRCODE = 'P0002';
  END IF;
  v_target := v_meta ->> 'path';
  -- A redrawn poster is a new address: chat apps keep a preview per address.
  IF p_scope = 'match' AND v_version = '' THEN
    SELECT 'p' || poster_version INTO v_version FROM public.matches
    WHERE id = (p_params ->> 'id')::uuid AND poster_version > 0 AND NOT poster_stale;
    v_version := COALESCE(v_version, '');
  END IF;
  SELECT code INTO v_code FROM public.short_links WHERE target = v_target AND version = v_version;
  FOR attempt IN 1..5 LOOP
    EXIT WHEN v_code IS NOT NULL;
    INSERT INTO public.short_links (code, scope, params, target, version, created_by)
    VALUES (public.random_base62(7), p_scope, p_params, v_target, v_version, auth.uid())
    ON CONFLICT DO NOTHING RETURNING code INTO v_code;
    IF v_code IS NULL THEN
      SELECT code INTO v_code FROM public.short_links WHERE target = v_target AND version = v_version;
    END IF;
  END LOOP;
  IF v_code IS NULL THEN RAISE EXCEPTION 'No short link could be made; try again.'; END IF;
  RETURN jsonb_build_object('code', v_code, 'path', v_target);
END;
$$;
