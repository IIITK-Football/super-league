CREATE OR REPLACE FUNCTION public.canonical_player_attributes(a jsonb)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO ''
AS $$
DECLARE
  stat text;
  flat text;
  v jsonb;
  result jsonb;
  stats jsonb;
  bio jsonb;
  legacy jsonb := '{}'::jsonb;
  foot text;
  k text;
BEGIN
  IF a IS NULL THEN RETURN NULL; END IF;
  IF jsonb_typeof(a) <> 'object' THEN RETURN jsonb_build_object('legacy', jsonb_build_object('attributes', a)); END IF;
  result := a;
  IF result ? 'legacy' AND jsonb_typeof(result -> 'legacy') = 'object' THEN legacy := result -> 'legacy'; END IF;

  stats := CASE WHEN jsonb_typeof(result -> 'stats') = 'object' THEN result -> 'stats' ELSE '{}'::jsonb END;
  IF result ? 'stats' AND jsonb_typeof(result -> 'stats') <> 'object' THEN legacy := legacy || jsonb_build_object('stats', result -> 'stats'); END IF;
  -- Unknown stat names and malformed stat entries are kept aside.
  FOR k IN SELECT jsonb_object_keys(stats) LOOP
    IF k NOT IN ('Pace', 'Shooting', 'Passing', 'Dribbling', 'Defending', 'Physicality', 'Diving', 'Handling', 'Kicking', 'Reflexes', 'Speed', 'Positioning')
       OR jsonb_typeof(stats -> k) <> 'object'
       OR (stats -> k ? 'total' AND NOT (jsonb_typeof(stats -> k -> 'total') = 'number'
                                         AND (stats -> k ->> 'total')::numeric = trunc((stats -> k ->> 'total')::numeric)
                                         AND (stats -> k ->> 'total')::numeric BETWEEN 1 AND 99)) THEN
      legacy := legacy || jsonb_build_object('stats_' || k, stats -> k);
      stats := stats - k;
    END IF;
  END LOOP;
  -- Flat numbers move into stats.<Stat>.total when that place is free and the value fits.
  FOREACH stat IN ARRAY ARRAY['Pace', 'Shooting', 'Passing', 'Dribbling', 'Defending', 'Physicality'] LOOP
    flat := lower(stat);
    IF result ? flat THEN
      v := result -> flat;
      IF jsonb_typeof(v) = 'number' AND (v #>> '{}')::numeric = trunc((v #>> '{}')::numeric) AND (v #>> '{}')::numeric BETWEEN 1 AND 99
         AND NOT coalesce(stats -> stat ? 'total', false) THEN
        stats := stats || jsonb_build_object(stat, coalesce(stats -> stat, '{}'::jsonb) || jsonb_build_object('total', v));
      ELSE
        legacy := legacy || jsonb_build_object(flat, v);
      END IF;
      result := result - flat;
    END IF;
  END LOOP;
  result := CASE WHEN stats = '{}'::jsonb THEN result - 'stats' ELSE jsonb_set(result, '{stats}', stats) END;

  IF result ? 'bio' THEN
    IF jsonb_typeof(result -> 'bio') <> 'object' THEN
      legacy := legacy || jsonb_build_object('bio', result -> 'bio');
      result := result - 'bio';
    ELSIF result -> 'bio' ? 'preferredFoot' THEN
      bio := result -> 'bio';
      foot := initcap(btrim(bio ->> 'preferredFoot'));
      IF jsonb_typeof(bio -> 'preferredFoot') = 'string' AND foot IN ('Right', 'Left', 'Both') THEN
        result := jsonb_set(result, '{bio,preferredFoot}', to_jsonb(foot));
      ELSE
        legacy := legacy || jsonb_build_object('preferredFoot', bio -> 'preferredFoot');
        result := jsonb_set(result, '{bio}', bio - 'preferredFoot');
      END IF;
    END IF;
  END IF;


  RETURN CASE WHEN legacy = '{}'::jsonb THEN result - 'legacy' ELSE jsonb_set(result, '{legacy}', legacy) END;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_my_player(
  p_image_url text, p_display_name text, p_overall_rating integer, p_stats jsonb, p_preferred_foot text, p_play_style text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  me public.players%ROWTYPE;
  v_name text := NULLIF(regexp_replace(btrim(COALESCE(p_display_name, '')), '\s+', ' ', 'g'), '');
  v_foot text := NULLIF(btrim(COALESCE(p_preferred_foot, '')), '');
  v_style text := NULLIF(btrim(COALESCE(p_play_style, '')), '');
  v_stats jsonb;
  v_bio jsonb;
  v_attributes jsonb;
  v_key text;
  v_value jsonb;
  v_entry jsonb;
BEGIN
  SELECT * INTO me FROM public.players WHERE user_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'No player is linked to your account' USING ERRCODE = '42501'; END IF;
  IF p_image_url = '' THEN p_image_url := me.image_url; END IF;
  IF p_image_url IS NOT NULL AND p_image_url IS DISTINCT FROM me.image_url
     AND p_image_url !~ ('^https?://[^[:space:]]+/players/' || me.id::text || '(\.png|/[0-9a-f-]{36}(-cutout)?\.png)$') THEN
    RAISE EXCEPTION 'Use a portrait uploaded for your own player' USING ERRCODE = '22023';
  END IF;
  IF v_name IS NOT NULL AND char_length(v_name) NOT BETWEEN 2 AND 40 THEN RAISE EXCEPTION 'Display name is 2 to 40 characters' USING ERRCODE = '22023'; END IF;
  IF p_overall_rating IS NOT NULL AND p_overall_rating NOT BETWEEN 1 AND 99 THEN RAISE EXCEPTION 'Overall rating is 1 to 99' USING ERRCODE = '22023'; END IF;
  IF v_foot IS NOT NULL AND v_foot NOT IN ('Right', 'Left', 'Both') THEN RAISE EXCEPTION 'Preferred foot must be Right, Left or Both' USING ERRCODE = '22023'; END IF;
  IF p_stats IS NOT NULL AND jsonb_typeof(p_stats) <> 'object' THEN RAISE EXCEPTION 'Stats must be an object' USING ERRCODE = '22023'; END IF;

  v_stats := COALESCE(me.attributes -> 'stats', '{}'::jsonb);
  FOR v_key, v_value IN SELECT * FROM jsonb_each(COALESCE(p_stats, '{}'::jsonb)) LOOP
    IF v_key NOT IN ('Pace', 'Shooting', 'Passing', 'Dribbling', 'Defending', 'Physicality', 'Diving', 'Handling', 'Kicking', 'Reflexes', 'Speed', 'Positioning') THEN
      RAISE EXCEPTION '% is not a card stat', v_key USING ERRCODE = '22023';
    END IF;
    IF jsonb_typeof(v_value) = 'null' THEN
      IF NULLIF(v_stats #>> ARRAY[v_key, 'total'], '') IS NOT NULL THEN
        RAISE EXCEPTION 'Every part of your card is required; change % instead of clearing it', v_key USING ERRCODE = '22023';
      END IF;
    ELSE
      IF jsonb_typeof(v_value) <> 'number' OR (v_value #>> '{}') !~ '^[0-9]{1,2}$' OR (v_value #>> '{}')::integer NOT BETWEEN 1 AND 99 THEN
        RAISE EXCEPTION '% must be a whole number from 1 to 99', v_key USING ERRCODE = '22023';
      END IF;
      v_stats := v_stats || jsonb_build_object(v_key, COALESCE(v_stats -> v_key, '{}'::jsonb) || jsonb_build_object('total', v_value));
    END IF;
  END LOOP;

  IF (NULLIF(btrim(me.image_url), '') IS NOT NULL AND NULLIF(btrim(COALESCE(p_image_url, '')), '') IS NULL)
    OR (me.overall_rating IS NOT NULL AND p_overall_rating IS NULL)
    OR (NULLIF(me.attributes #>> '{bio,preferredFoot}', '') IS NOT NULL AND v_foot IS NULL)
    OR (NULLIF(me.attributes ->> 'playStyle', '') IS NOT NULL AND v_style IS NULL) THEN
    RAISE EXCEPTION 'Every part of your card is required; change it instead of clearing it' USING ERRCODE = '22023';
  END IF;

  v_bio := COALESCE(me.attributes -> 'bio', '{}'::jsonb) - 'preferredFoot';
  IF v_foot IS NOT NULL THEN v_bio := v_bio || jsonb_build_object('preferredFoot', v_foot); END IF;
  v_attributes := COALESCE(me.attributes, '{}'::jsonb) - 'stats' - 'bio' - 'playStyle';
  IF v_stats <> '{}'::jsonb THEN v_attributes := v_attributes || jsonb_build_object('stats', v_stats); END IF;
  IF v_bio <> '{}'::jsonb THEN v_attributes := v_attributes || jsonb_build_object('bio', v_bio); END IF;
  IF v_style IS NOT NULL THEN v_attributes := v_attributes || jsonb_build_object('playStyle', v_style); END IF;

  UPDATE public.players SET image_url = p_image_url, display_name = v_name, overall_rating = p_overall_rating, attributes = v_attributes
  WHERE id = me.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.registration_card_values(p_card jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path TO '' AS $$
DECLARE
  v_card jsonb := COALESCE(p_card, '{}'::jsonb);
  v_out jsonb := '{}'::jsonb;
  v_stats jsonb := '{}'::jsonb;
  v_key text;
  v_value jsonb;
  v_text text;
BEGIN
  IF jsonb_typeof(v_card) <> 'object' THEN RAISE EXCEPTION 'The card is not in the expected shape' USING ERRCODE = '22023'; END IF;
  FOR v_key IN SELECT jsonb_object_keys(v_card) LOOP
    IF v_key NOT IN ('rating', 'style', 'stats', 'foot', 'portrait') THEN
      RAISE EXCEPTION '% is not part of the card', v_key USING ERRCODE = '22023';
    END IF;
  END LOOP;
  IF v_card ? 'rating' AND jsonb_typeof(v_card -> 'rating') <> 'null' THEN
    IF jsonb_typeof(v_card -> 'rating') <> 'number' OR (v_card ->> 'rating') !~ '^[0-9]{1,2}$' OR (v_card ->> 'rating')::integer NOT BETWEEN 1 AND 99 THEN
      RAISE EXCEPTION 'Overall rating is 1 to 99' USING ERRCODE = '22023';
    END IF;
    v_out := v_out || jsonb_build_object('rating', (v_card ->> 'rating')::integer);
  END IF;
  v_text := NULLIF(btrim(COALESCE(v_card ->> 'style', '')), '');
  IF v_text IS NOT NULL THEN
    IF NOT v_text = ANY (public.play_style_names()) THEN RAISE EXCEPTION 'Choose a play style from the list' USING ERRCODE = '22023'; END IF;
    v_out := v_out || jsonb_build_object('style', v_text);
  END IF;
  v_text := NULLIF(btrim(COALESCE(v_card ->> 'foot', '')), '');
  IF v_text IS NOT NULL THEN
    v_text := initcap(v_text);
    IF v_text NOT IN ('Right', 'Left', 'Both') THEN RAISE EXCEPTION 'Preferred foot must be Right, Left or Both' USING ERRCODE = '22023'; END IF;
    v_out := v_out || jsonb_build_object('foot', v_text);
  END IF;
  IF v_card ? 'stats' AND jsonb_typeof(v_card -> 'stats') <> 'null' THEN
    IF jsonb_typeof(v_card -> 'stats') <> 'object' THEN RAISE EXCEPTION 'Stats must be an object' USING ERRCODE = '22023'; END IF;
    FOR v_key, v_value IN SELECT * FROM jsonb_each(v_card -> 'stats') LOOP
      IF v_key NOT IN ('Pace', 'Shooting', 'Passing', 'Dribbling', 'Defending', 'Physicality', 'Diving', 'Handling', 'Kicking', 'Reflexes', 'Speed', 'Positioning') THEN
        RAISE EXCEPTION '% is not a card stat', v_key USING ERRCODE = '22023';
      END IF;
      CONTINUE WHEN jsonb_typeof(v_value) = 'null';
      IF jsonb_typeof(v_value) <> 'number' OR (v_value #>> '{}') !~ '^[0-9]{1,2}$' OR (v_value #>> '{}')::integer NOT BETWEEN 1 AND 99 THEN
        RAISE EXCEPTION '% must be a whole number from 1 to 99', v_key USING ERRCODE = '22023';
      END IF;
      v_stats := v_stats || jsonb_build_object(v_key, (v_value #>> '{}')::integer);
    END LOOP;
    IF v_stats <> '{}'::jsonb THEN v_out := v_out || jsonb_build_object('stats', v_stats); END IF;
  END IF;
  v_text := NULLIF(btrim(COALESCE(v_card ->> 'portrait', '')), '');
  IF v_text IS NOT NULL THEN v_out := v_out || jsonb_build_object('portrait', v_text); END IF;
  RETURN v_out;
END;
$$;

CREATE OR REPLACE FUNCTION public.registration_card_gaps(p_player uuid, p_card jsonb, p_position text)
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  WITH p AS (
    SELECT (SELECT overall_rating FROM public.players WHERE id = p_player) AS rating,
           (SELECT attributes FROM public.players WHERE id = p_player) AS attributes,
           (SELECT NULLIF(btrim(image_url), '') FROM public.players WHERE id = p_player) AS image
  )
  SELECT COALESCE(array_agg(part ORDER BY ord), '{}') FROM (
    SELECT 1 AS ord, 'portrait' AS part FROM p WHERE p_card ->> 'portrait' IS NULL AND p.image IS NULL
    UNION ALL SELECT 2, 'preferred foot' FROM p WHERE p_card ->> 'foot' IS NULL AND NULLIF(p.attributes #>> '{bio,preferredFoot}', '') IS NULL
    UNION ALL SELECT 3, 'play style' FROM p WHERE p_card ->> 'style' IS NULL AND NULLIF(p.attributes ->> 'playStyle', '') IS NULL
    UNION ALL SELECT 4, 'overall rating' FROM p WHERE p_card ->> 'rating' IS NULL AND p.rating IS NULL
    UNION ALL SELECT 4 + o, s FROM p, unnest(CASE WHEN p_position = 'GK' THEN ARRAY['Diving', 'Handling', 'Kicking', 'Reflexes', 'Speed', 'Positioning'] ELSE ARRAY['Pace', 'Shooting', 'Passing', 'Dribbling', 'Defending', 'Physicality'] END) WITH ORDINALITY AS x(s, o)
      WHERE p_card #>> ARRAY['stats', s] IS NULL AND NULLIF(p.attributes #>> ARRAY['stats', s, 'total'], '') IS NULL
  ) gaps;
$$;

REVOKE ALL ON FUNCTION public.registration_card_gaps(uuid, jsonb, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.submit_registration(p_season uuid, p_identity jsonb, p_answers jsonb, p_rules_version uuid DEFAULT NULL, p_card jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_user uuid := auth.uid();
  v_settings public.season_registration_settings;
  v_form public.registration_form_versions;
  v_rules uuid;
  v_app public.player_applications;
  v_profile public.account_private_profiles;
  v_division uuid;
  v_legal text;
  v_roll text;
  v_values jsonb;
  v_email text;
  v_player uuid;
  v_keys integer;
  v_status text;
  v_reason text;
  v_kind text;
  v_played jsonb := p_identity -> 'played_before';
  v_hostel uuid;
  v_card jsonb;
  v_gaps text[];
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in to register' USING ERRCODE = '42501'; END IF;
  SELECT lower(btrim(email::text)) INTO v_email FROM auth.users WHERE id = v_user AND email_confirmed_at IS NOT NULL;
  IF v_email IS NULL THEN RAISE EXCEPTION 'Verify your email address before registering' USING ERRCODE = '22023'; END IF;
  v_settings := public.registration_require_open(p_season);
  PERFORM pg_advisory_xact_lock(hashtextextended('registration:' || p_season || v_user, 0));

  SELECT * INTO v_form FROM public.registration_form_versions WHERE season_id = p_season ORDER BY version DESC LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'The registration form has not been published yet' USING ERRCODE = '22023'; END IF;
  SELECT id INTO v_rules FROM public.season_rules_versions WHERE season_id = p_season ORDER BY version DESC LIMIT 1;
  IF v_rules IS NOT NULL AND p_rules_version IS DISTINCT FROM v_rules THEN
    RAISE EXCEPTION 'The rules were updated. Read and accept the latest version to continue' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_app FROM public.player_applications WHERE season_id = p_season AND user_id = v_user FOR UPDATE;
  IF FOUND AND v_app.status IN ('review', 'confirmed') THEN
    RAISE EXCEPTION 'You are already registered; edit your registration instead' USING ERRCODE = '22023';
  END IF;
  SELECT division_id INTO v_division FROM public.seasons WHERE id = p_season;

  -- The verified identity is used as stored; only a first submission supplies it.
  SELECT * INTO v_profile FROM public.account_private_profiles WHERE user_id = v_user;
  IF FOUND THEN
    v_legal := v_profile.legal_name;
    v_roll := v_profile.roll_number;
  ELSE
    v_legal := regexp_replace(btrim(COALESCE(p_identity ->> 'legal_name', '')), '\s+', ' ', 'g');
    v_roll := lower(btrim(COALESCE(p_identity ->> 'roll_number', '')));
    IF char_length(v_legal) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'Enter your full legal name' USING ERRCODE = '22023'; END IF;
    IF v_roll !~ '^[a-z0-9]{3,30}$' THEN RAISE EXCEPTION 'Enter your roll number, letters and digits only' USING ERRCODE = '22023'; END IF;
  END IF;

  v_hostel := v_app.hostel_id;
  v_values := public.registration_check_answers(public.registration_fut_fields(v_form.fields), v_form.questions, p_answers, v_roll, v_division, v_hostel);

  -- The card: complete once laid over the player this account already has (none for a first-time applicant). The
  -- preferred foot answered on the form fills the card's when the card does not name one.
  SELECT id INTO v_player FROM public.players WHERE user_id = v_user;
  v_card := public.registration_card_values(p_card);
  IF NOT v_card ? 'foot' AND v_values ->> 'foot' IS NOT NULL
     AND (v_player IS NULL OR (SELECT NULLIF(attributes #>> '{bio,preferredFoot}', '') FROM public.players WHERE id = v_player) IS NULL) THEN
    v_card := v_card || jsonb_build_object('foot', initcap(v_values ->> 'foot'));
  END IF;
  IF v_card ? 'portrait' AND NOT public.registration_portrait_allowed(v_card ->> 'portrait', v_user, v_player) THEN
    RAISE EXCEPTION 'Use a portrait uploaded for your own card' USING ERRCODE = '22023';
  END IF;
  v_gaps := public.registration_card_gaps(v_player, v_card, v_values #>> '{positions,0}');
  IF cardinality(v_gaps) > 0 THEN
    RAISE EXCEPTION 'Your card is missing: %', array_to_string(v_gaps, ', ') USING ERRCODE = '22023';
  END IF;

  -- Eligibility, from the verified details.
  IF cardinality(v_settings.roll_patterns) > 0 AND NOT EXISTS (
    SELECT 1 FROM unnest(v_settings.roll_patterns) AS pat WHERE public.registration_pattern_matches(pat, v_roll)) THEN
    v_status := 'refused';
    v_reason := 'This season is open only to roll numbers the organisers have allowed. Check the roll number you entered.';
    v_player := NULL;
  ELSE
    -- Identity: an existing player, the one legacy player waiting for this email, or a new one.
    IF v_player IS NULL THEN
      SELECT count(DISTINCT k.player_id) INTO v_keys FROM public.player_link_keys k JOIN public.players p ON p.id = k.player_id
        WHERE k.email = v_email AND p.user_id IS NULL;
      IF v_keys = 1 THEN
        v_player := public.registration_auto_link(v_user);
      ELSIF v_keys > 1 THEN
        v_kind := 'legacy_match';
      ELSIF jsonb_typeof(v_played) = 'object' THEN
        v_kind := 'played_before';
        IF COALESCE(v_played ->> 'player_id', '') <> '' AND (v_played ->> 'player_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          OR NOT EXISTS (SELECT 1 FROM public.players WHERE id = (v_played ->> 'player_id')::uuid AND user_id IS NULL)) THEN
          RAISE EXCEPTION 'That player is not available to claim' USING ERRCODE = '22023';
        END IF;
        v_played := jsonb_strip_nulls(jsonb_build_object('player_id', NULLIF(v_played ->> 'player_id', ''),
          'season', left(v_played ->> 'season', 40), 'team', left(v_played ->> 'team', 80)));
      ELSIF EXISTS (
        SELECT 1 FROM public.account_private_profiles o WHERE o.roll_number = v_roll AND o.user_id <> v_user) THEN
        v_kind := 'roll_conflict';
      ELSE
        v_player := public.create_registration_player(v_user, v_legal);
      END IF;
    END IF;
    IF v_player IS NOT NULL THEN
      v_status := 'confirmed';
      PERFORM public.registration_apply_card(v_player, v_card);
    ELSE
      v_status := 'review';
    END IF;
  END IF;

  INSERT INTO public.player_applications AS a (season_id, user_id, player_id, status, submitted_at, form_version_id, rules_version_id, legal_name, roll_number,
    phone, residence, hostel_id, positions, foot, jersey, custom, played_before, refusal_reason, draft, card)
  VALUES (p_season, v_user, v_player, v_status, now(), v_form.id, v_rules, v_legal, v_roll,
    v_values ->> 'phone', v_values ->> 'residence', (v_values ->> 'hostel')::uuid,
    CASE WHEN jsonb_typeof(v_values -> 'positions') = 'array' THEN ARRAY(SELECT jsonb_array_elements_text(v_values -> 'positions')) END,
    v_values ->> 'foot', (v_values ->> 'jersey')::integer, v_values -> 'custom',
    CASE WHEN v_kind = 'played_before' THEN v_played END, v_reason, NULL, NULLIF(v_card, '{}'::jsonb))
  ON CONFLICT (season_id, user_id) DO UPDATE SET player_id = EXCLUDED.player_id, status = EXCLUDED.status,
    submitted_at = COALESCE(a.submitted_at, EXCLUDED.submitted_at), form_version_id = EXCLUDED.form_version_id,
    rules_version_id = EXCLUDED.rules_version_id, legal_name = EXCLUDED.legal_name, roll_number = EXCLUDED.roll_number,
    phone = EXCLUDED.phone, residence = EXCLUDED.residence, hostel_id = EXCLUDED.hostel_id,
    positions = EXCLUDED.positions, foot = EXCLUDED.foot, jersey = EXCLUDED.jersey, custom = EXCLUDED.custom,
    played_before = EXCLUDED.played_before, refusal_reason = EXCLUDED.refusal_reason, draft = NULL, card = EXCLUDED.card, updated_at = now()
  RETURNING * INTO v_app;

  IF v_status <> 'refused' THEN
    INSERT INTO public.account_private_profiles (user_id, legal_name, roll_number, phone, residence, hostel_id, locked_at)
    VALUES (v_user, v_legal, v_roll, v_app.phone, v_app.residence, v_app.hostel_id, now())
    ON CONFLICT (user_id) DO UPDATE SET phone = EXCLUDED.phone, residence = EXCLUDED.residence, hostel_id = EXCLUDED.hostel_id,
      locked_at = COALESCE(public.account_private_profiles.locked_at, now()), updated_at = now();
  END IF;
  IF v_kind IS NOT NULL THEN
    INSERT INTO public.application_identity_requests (application_id, user_id, kind, details)
    VALUES (v_app.id, v_user, v_kind, COALESCE(CASE WHEN v_kind = 'played_before' THEN v_played END, '{}'::jsonb))
    ON CONFLICT (user_id, kind) WHERE status = 'open' DO UPDATE SET application_id = EXCLUDED.application_id, details = EXCLUDED.details;
  END IF;
  RETURN jsonb_build_object('status', v_status, 'reason', v_reason, 'review_kind', v_kind, 'submitted_at', v_app.submitted_at);
END;
$$;

-- Extend the deployed resolver so existing preview defaults and access metadata are preserved.
DO $migration$
DECLARE
  resolver text := pg_get_functiondef('public.share_meta_unchecked(text,jsonb)'::regprocedure);
  updated text;
BEGIN
  updated := replace(resolver, '''fixtures'', ''standings'', ''teams''', '''fixtures'', ''standings'', ''bracket'', ''teams''');
  IF updated = resolver THEN
    RAISE EXCEPTION 'Could not extend the share section list';
  END IF;
  EXECUTE replace(updated, 'WHEN ''standings'' THEN ''The table:', 'WHEN ''bracket'' THEN ''Knockout rounds and results'' WHEN ''standings'' THEN ''The table:');
END
$migration$;

CREATE POLICY season_bracket_section_access ON public.bracket_slots AS RESTRICTIVE FOR SELECT TO anon, authenticated
  USING (EXISTS (SELECT 1 FROM public.competition_stages s WHERE s.id = bracket_slots.stage_id
    AND public.season_section_readable(s.season_id, 'bracket')));
