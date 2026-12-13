-- One link-preview system. Every public page's preview (title, description, cover) comes from one public resolver,
-- share_meta, that the Pages Function and the app both call; every page scope is Automated or Custom from the dictator's
-- Share settings; shared links are short (/s/<code> for public pages, /j/<token> for team invites).
--
-- Cover precedence, everywhere: the fixture's custom cover, the fixture poster (matches.share_image_url, written by the
-- poster work), the season's cover, the division's cover, the site cover. Text: custom, else automated.

-- The poster seam: the fixture poster's address. Nullable; the poster work writes it and may add its own checks.
ALTER TABLE public.matches ADD COLUMN IF NOT EXISTS share_image_url text;
COMMENT ON COLUMN public.matches.share_image_url IS 'The fixture''s generated share poster (1200x630 JPEG). share_meta uses it after the fixture''s custom cover.';

-- The site's own name, neutral description and cover: the last fallback of every preview.
CREATE TABLE public.share_site (
  id boolean PRIMARY KEY DEFAULT true CONSTRAINT share_site_one CHECK (id),
  site_name text NOT NULL CONSTRAINT share_site_name CHECK (char_length(site_name) BETWEEN 1 AND 40),
  description text NOT NULL CONSTRAINT share_site_description CHECK (char_length(description) BETWEEN 1 AND 300),
  cover_url text NOT NULL CONSTRAINT share_site_cover CHECK (cover_url ~ '^(https?://|/)[^[:space:]]{1,255}$'),
  cover_alt text NOT NULL CONSTRAINT share_site_cover_alt CHECK (char_length(cover_alt) BETWEEN 1 AND 150),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.share_site ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.share_site FROM anon, authenticated;
INSERT INTO public.share_site (site_name, description, cover_url, cover_alt)
VALUES ('Super League', 'Fixtures, live scores, standings and news from the Super League at IIIT Kottayam.',
        '/share/cover.jpg', 'The Super League crest on black');

-- Page scopes. A 'page' row is one scope's preview: home and the news default are site-wide, 'division' is the
-- division-wide row (every season), the rest belong to a season. 'custom' chooses the row's text over the generated one;
-- existing rows (fixture text) keep behaving as before, so they start custom.
ALTER TABLE public.share_content
  ADD COLUMN scope text,
  ADD COLUMN division_id uuid REFERENCES public.divisions(id) ON DELETE CASCADE,
  ADD COLUMN custom boolean NOT NULL DEFAULT true,
  ALTER COLUMN season_id DROP NOT NULL,
  DROP CONSTRAINT share_content_kind,
  DROP CONSTRAINT share_content_shape;
ALTER TABLE public.share_content
  ADD CONSTRAINT share_content_kind CHECK (kind IN ('division', 'stage', 'match', 'page')),
  ADD CONSTRAINT share_content_scope CHECK (scope IS NULL OR scope IN
    ('home', 'article', 'division', 'season', 'fixtures', 'standings', 'teams', 'stats', 'news', 'rules', 'fantasy', 'registration')),
  ADD CONSTRAINT share_content_shape CHECK (
    (kind = 'division' AND season_id IS NOT NULL AND stage_id IS NULL AND match_id IS NULL AND scope IS NULL AND division_id IS NULL)
    OR (kind = 'stage' AND season_id IS NOT NULL AND stage_id IS NOT NULL AND match_id IS NULL AND pinned_match_id IS NULL AND scope IS NULL AND division_id IS NULL)
    OR (kind = 'match' AND season_id IS NOT NULL AND match_id IS NOT NULL AND stage_id IS NULL AND pinned_match_id IS NULL AND scope IS NULL AND division_id IS NULL)
    OR (kind = 'page' AND scope IS NOT NULL AND stage_id IS NULL AND match_id IS NULL AND pinned_match_id IS NULL AND message IS NULL
        AND ((scope IN ('home', 'article') AND season_id IS NULL AND division_id IS NULL)
          OR (scope = 'division' AND division_id IS NOT NULL AND season_id IS NULL)
          OR (scope NOT IN ('home', 'article', 'division') AND season_id IS NOT NULL AND division_id IS NULL))));
CREATE UNIQUE INDEX share_content_page_site ON public.share_content (scope) WHERE kind = 'page' AND season_id IS NULL AND division_id IS NULL;
CREATE UNIQUE INDEX share_content_page_division ON public.share_content (division_id) WHERE kind = 'page' AND division_id IS NOT NULL;
CREATE UNIQUE INDEX share_content_page_season ON public.share_content (season_id, scope) WHERE kind = 'page' AND season_id IS NOT NULL;

-- Short links: one code per public target and version (a redrawn poster is a new version, so a new address).
CREATE TABLE public.short_links (
  code text PRIMARY KEY CONSTRAINT short_links_code CHECK (code ~ '^[0-9A-Za-z]{7}$'),
  scope text NOT NULL CONSTRAINT short_links_scope CHECK (scope IN ('home', 'division', 'season', 'section', 'registration', 'match', 'article', 'go', 'wc')),
  params jsonb NOT NULL CONSTRAINT short_links_params CHECK (jsonb_typeof(params) = 'object'),
  target text NOT NULL CONSTRAINT short_links_target CHECK (target ~ '^/[^[:space:]]{0,255}$'),
  version text NOT NULL DEFAULT '' CONSTRAINT short_links_version CHECK (version ~ '^[0-9A-Za-z._-]{0,40}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  CONSTRAINT short_links_target_version UNIQUE (target, version)
);
ALTER TABLE public.short_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.short_links FROM anon, authenticated;
COMMENT ON TABLE public.short_links IS 'Short /s/<code> addresses for public pages; written and read only through create_short_link and share_meta.';

-- Random base62 text from the CSPRNG (bytes of 248 and above are skipped, so every character is equally likely).
CREATE FUNCTION public.random_base62(p_length integer)
RETURNS text LANGUAGE plpgsql VOLATILE SET search_path TO '' AS $$
DECLARE
  v_alphabet constant text := '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  v_text text := '';
  v_bytes bytea;
  v_byte integer;
BEGIN
  WHILE char_length(v_text) < p_length LOOP
    v_bytes := extensions.gen_random_bytes(32);
    FOR i IN 0..31 LOOP
      v_byte := get_byte(v_bytes, i);
      IF v_byte < 248 AND char_length(v_text) < p_length THEN
        v_text := v_text || substr(v_alphabet, (v_byte % 62) + 1, 1);
      END IF;
    END LOOP;
  END LOOP;
  RETURN v_text;
END;
$$;
REVOKE ALL ON FUNCTION public.random_base62(integer) FROM PUBLIC, anon, authenticated;

-- An image's type from its address, for og:image:type.
CREATE FUNCTION public.share_image_type(p_url text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT CASE WHEN p_url ~* '\.png(\?|$)' THEN 'image/png'
              WHEN p_url ~* '\.webp(\?|$)' THEN 'image/webp'
              WHEN p_url ~* '\.jpe?g(\?|$)' THEN 'image/jpeg' END;
$$;

-- The preview of one public page. p_scope and p_params come from the route table (frontend/functions/share/routes.js):
--   site | home | wc                         {}
--   division                                 {division}            the division's current season
--   season                                   {division, season}
--   section                                  {division, season, section}
--   registration                             {division, season}
--   match | article                          {id}
--   join                                     {token}               a team invite (both token lengths)
--   go                                       {division, season?}   the division's fixture share link
--   short                                    {code}
-- Answers {title, description, image {url, width, height, type, alt}, url, path, site_name}, or null for anything that
-- is not public. url is the address to show (og:url), path the page the app opens.
CREATE FUNCTION public.share_meta(p_scope text, p_params jsonb DEFAULT '{}'::jsonb)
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
    ELSIF v_match.share_image_url IS NOT NULL THEN v_image := v_match.share_image_url; v_known := true;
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
REVOKE ALL ON FUNCTION public.share_meta(text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.share_meta(text, jsonb) TO anon, authenticated;

-- A short link for a public page: the same code for the same target and version. Anyone may ask (the target is public
-- already); the Worker limits how often.
CREATE FUNCTION public.create_short_link(p_scope text, p_params jsonb, p_version text DEFAULT '')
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
REVOKE ALL ON FUNCTION public.create_short_link(text, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_short_link(text, jsonb, text) TO anon, authenticated;

-- A dictator saves one page scope's preview. p_fields: title, description, image_url (an empty string clears) and
-- custom. A custom preview needs a title and a description; the cover is optional (the precedence fills it).
CREATE FUNCTION public.save_share_page(p_scope text, p_season uuid, p_division uuid, p_fields jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_row public.share_content;
  v_id uuid;
  v_key text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can change share settings.' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_fields) IS DISTINCT FROM 'object' OR p_fields - ARRAY['title', 'description', 'image_url', 'custom'] <> '{}'::jsonb
     OR p_scope IS NULL OR p_scope NOT IN ('home', 'article', 'division', 'season', 'fixtures', 'standings', 'teams', 'stats', 'news', 'rules', 'fantasy', 'registration')
     OR (p_fields ? 'custom' AND jsonb_typeof(p_fields -> 'custom') <> 'boolean') THEN
    RAISE EXCEPTION 'Invalid share settings.' USING ERRCODE = '22023';
  END IF;
  IF p_scope = 'division' AND NOT EXISTS (SELECT 1 FROM public.divisions WHERE id = p_division) THEN
    RAISE EXCEPTION 'Division not found.' USING ERRCODE = 'P0002';
  END IF;
  IF p_scope NOT IN ('home', 'article', 'division') AND NOT EXISTS (SELECT 1 FROM public.seasons WHERE id = p_season) THEN
    RAISE EXCEPTION 'Season not found.' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_row FROM public.share_content WHERE kind = 'page' AND scope = p_scope
    AND ((p_scope IN ('home', 'article') AND season_id IS NULL AND division_id IS NULL)
      OR (p_scope = 'division' AND division_id = p_division)
      OR (p_scope NOT IN ('home', 'article', 'division') AND season_id = p_season));
  IF NOT FOUND THEN
    INSERT INTO public.share_content (kind, scope, season_id, division_id, custom, updated_by)
    VALUES ('page', p_scope, CASE WHEN p_scope NOT IN ('home', 'article', 'division') THEN p_season END,
            CASE WHEN p_scope = 'division' THEN p_division END, false, auth.uid())
    RETURNING id INTO v_id;
  ELSE
    v_id := v_row.id;
  END IF;
  FOREACH v_key IN ARRAY ARRAY['title', 'description', 'image_url'] LOOP
    IF p_fields ? v_key THEN
      EXECUTE format('UPDATE public.share_content SET %I = $1, updated_by = $2 WHERE id = $3', v_key)
        USING NULLIF(btrim(p_fields ->> v_key), ''), auth.uid(), v_id;
    END IF;
  END LOOP;
  IF p_fields ? 'custom' THEN
    UPDATE public.share_content SET custom = (p_fields ->> 'custom')::boolean, updated_by = auth.uid() WHERE id = v_id;
  END IF;
  SELECT * INTO v_row FROM public.share_content WHERE id = v_id;
  IF v_row.custom AND (v_row.title IS NULL OR v_row.description IS NULL) THEN
    RAISE EXCEPTION 'A custom preview needs a title and a description.' USING ERRCODE = '22023';
  END IF;
  RETURN v_id;
EXCEPTION WHEN check_violation THEN
  RAISE EXCEPTION 'Check the lengths: title up to 90, description up to 300; the cover is a web address.' USING ERRCODE = '22023';
END;
$$;
REVOKE ALL ON FUNCTION public.save_share_page(text, uuid, uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_share_page(text, uuid, uuid, jsonb) TO authenticated;

-- The fixture text (division, stage and match kinds) gains the same switch: share_target reads a row's text only when
-- it is custom, and save_share_content accepts `custom`.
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

CREATE OR REPLACE FUNCTION public.save_share_content(p_season uuid, p_kind text, p_ref uuid, p_fields jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_id uuid;
  v_row public.share_content;
  v_key text;
  v_value text;
  v_pinned uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can change share settings.' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_fields) IS DISTINCT FROM 'object'
     OR p_fields - ARRAY['title', 'description', 'message', 'image_url', 'destination', 'pinned_match_id', 'custom'] <> '{}'::jsonb
     OR p_kind NOT IN ('division', 'stage', 'match')
     OR (p_fields ? 'custom' AND jsonb_typeof(p_fields -> 'custom') <> 'boolean') THEN
    RAISE EXCEPTION 'Invalid share settings.' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.seasons WHERE id = p_season) THEN
    RAISE EXCEPTION 'Season not found.' USING ERRCODE = 'P0002';
  END IF;
  IF p_kind = 'stage' AND NOT EXISTS (SELECT 1 FROM public.competition_stages WHERE id = p_ref AND season_id = p_season) THEN
    RAISE EXCEPTION 'That stage is not part of this season.' USING ERRCODE = '22023';
  END IF;
  IF p_kind = 'match' AND NOT EXISTS (SELECT 1 FROM public.matches WHERE id = p_ref AND season_id = p_season) THEN
    RAISE EXCEPTION 'That match is not part of this season.' USING ERRCODE = '22023';
  END IF;
  IF p_fields ? 'pinned_match_id' AND p_kind <> 'division' THEN
    RAISE EXCEPTION 'Only the division can pin a match.' USING ERRCODE = '22023';
  END IF;
  IF p_fields ? 'pinned_match_id' AND NULLIF(p_fields->>'pinned_match_id', '') IS NOT NULL THEN
    v_pinned := (p_fields->>'pinned_match_id')::uuid;
    IF NOT EXISTS (SELECT 1 FROM public.matches WHERE id = v_pinned AND season_id = p_season) THEN
      RAISE EXCEPTION 'The pinned match is not part of this season.' USING ERRCODE = '22023';
    END IF;
  END IF;

  SELECT c.* INTO v_row FROM public.share_content c WHERE c.season_id = p_season AND c.kind = p_kind
    AND ((p_kind = 'division') OR (p_kind = 'stage' AND c.stage_id = p_ref) OR (p_kind = 'match' AND c.match_id = p_ref));
  IF NOT FOUND THEN
    INSERT INTO public.share_content (season_id, kind, stage_id, match_id, updated_by)
    VALUES (p_season, p_kind, CASE WHEN p_kind = 'stage' THEN p_ref END, CASE WHEN p_kind = 'match' THEN p_ref END, auth.uid())
    RETURNING id INTO v_id;
  ELSE
    v_id := v_row.id;
  END IF;
  FOREACH v_key IN ARRAY ARRAY['title', 'description', 'message', 'image_url'] LOOP
    IF p_fields ? v_key THEN
      v_value := NULLIF(btrim(p_fields->>v_key), '');
      EXECUTE format('UPDATE public.share_content SET %I = $1, updated_by = $2 WHERE id = $3', v_key) USING v_value, auth.uid(), v_id;
    END IF;
  END LOOP;
  IF p_fields ? 'destination' THEN
    UPDATE public.share_content SET destination = p_fields->>'destination', updated_by = auth.uid() WHERE id = v_id;
  END IF;
  IF p_fields ? 'pinned_match_id' THEN
    UPDATE public.share_content SET pinned_match_id = v_pinned, updated_by = auth.uid() WHERE id = v_id;
  END IF;
  IF p_fields ? 'custom' THEN
    UPDATE public.share_content SET custom = (p_fields->>'custom')::boolean, updated_by = auth.uid() WHERE id = v_id;
  END IF;
  RETURN v_id;
EXCEPTION WHEN check_violation THEN
  RAISE EXCEPTION 'Check the lengths: title up to 90, description up to 300, message up to 500; the picture is a web address.' USING ERRCODE = '22023';
END;
$$;

-- Team invites: new tokens are 16 base62 characters (about 95 bits), still stored only as a SHA-256 hash; the old
-- 64-hex tokens keep working until they expire.
CREATE OR REPLACE FUNCTION public.create_join_link(p_entry uuid, p_expires_at timestamptz DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_season uuid := public.teaming_require_captain(p_entry);
  v_token text := public.random_base62(16);
  v_expires timestamptz;
  v_id uuid;
BEGIN
  v_expires := COALESCE(p_expires_at,
    (SELECT r.teaming_closes_at FROM public.season_registration_settings r WHERE r.season_id = v_season AND r.teaming_closes_at > now()),
    now() + interval '7 days');
  IF v_expires <= now() OR v_expires > now() + interval '90 days' THEN
    RAISE EXCEPTION 'A join link expires within 90 days' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.team_join_links (season_id, team_entry_id, token_hash, expires_at, created_by)
  VALUES (v_season, p_entry, public.join_token_hash(v_token), v_expires, auth.uid()) RETURNING id INTO v_id;
  RETURN jsonb_build_object('id', v_id, 'token', v_token, 'expires_at', v_expires);
END;
$$;

CREATE OR REPLACE FUNCTION public.join_link_preview(p_token text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT COALESCE((
    SELECT jsonb_build_object('state', 'active', 'team', t.name, 'short_name', t.short_name, 'logo_url', t.logo_url, 'team_color', t.team_color,
      'division', d.name, 'division_slug', d.slug, 'season', s.name, 'season_slug', s.slug, 'expires_at', l.expires_at,
      'teaming_open', public.teaming_is_open(s.id),
      'full', (SELECT count(*) FROM public.roster_memberships m WHERE m.team_entry_id = e.id)
              >= COALESCE((SELECT r.squad_max FROM public.season_registration_settings r WHERE r.season_id = s.id), 12))
    FROM public.team_join_links l
    JOIN public.team_entries e ON e.id = l.team_entry_id
    JOIN public.teams t ON t.id = e.team_id
    JOIN public.seasons s ON s.id = e.season_id AND s.visibility IN ('public', 'registration') AND s.archived_at IS NULL
    JOIN public.divisions d ON d.id = s.division_id AND d.visibility IN ('public', 'registration') AND d.archived_at IS NULL
    WHERE p_token ~ '^([0-9a-f]{64}|[0-9A-Za-z]{16})$' AND l.token_hash = public.join_token_hash(p_token)
      AND l.revoked_at IS NULL AND l.expires_at > now()), jsonb_build_object('state', 'unavailable'));
$function$;

CREATE OR REPLACE FUNCTION public.use_join_link(p_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_player uuid := public.teaming_require_player();
  v_link public.team_join_links;
  v_place uuid;
BEGIN
  IF p_token IS NOT NULL AND p_token ~ '^([0-9a-f]{64}|[0-9A-Za-z]{16})$' THEN
    SELECT * INTO v_link FROM public.team_join_links WHERE token_hash = public.join_token_hash(p_token);
  END IF;
  IF v_link.id IS NULL OR v_link.revoked_at IS NOT NULL OR v_link.expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'This join link is no longer valid' USING ERRCODE = '22023';
  END IF;
  v_place := public.teaming_place(v_link.team_entry_id, v_player, 'link');
  RETURN jsonb_build_object('membership_id', v_place, 'team_entry_id', v_link.team_entry_id,
    'team', (SELECT t.name FROM public.team_entries e JOIN public.teams t ON t.id = e.team_id WHERE e.id = v_link.team_entry_id));
END;
$$;
