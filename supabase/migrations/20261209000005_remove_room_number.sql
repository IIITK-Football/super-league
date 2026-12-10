-- The room number is gone (owner, 2026-12-03): the form, the account and every application keep only the hostel.

CREATE OR REPLACE FUNCTION public.registration_field_keys()
RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT ARRAY['phone', 'residence', 'hostel', 'positions', 'foot', 'jersey'];
$$;

CREATE OR REPLACE FUNCTION public.registration_form_valid(p_fields jsonb, p_questions jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path TO '' AS $$
DECLARE
  v_keys text[] := public.registration_field_keys();
  v_key text;
  v_field jsonb;
  v_question jsonb;
  v_refs text[] := v_keys;
  v_type text;
BEGIN
  IF jsonb_typeof(p_fields) IS DISTINCT FROM 'object' OR jsonb_typeof(p_questions) IS DISTINCT FROM 'array' THEN RETURN false; END IF;
  -- Every built-in field is present, and nothing else.
  IF (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(p_fields) AS k) IS DISTINCT FROM (SELECT array_agg(k ORDER BY k) FROM unnest(v_keys) AS k) THEN
    RETURN false;
  END IF;
  FOREACH v_key IN ARRAY v_keys LOOP
    v_field := p_fields -> v_key;
    IF jsonb_typeof(v_field) <> 'object' OR v_field - ARRAY['mode', 'label', 'help', 'pattern', 'patternMessage', 'condition'] <> '{}'::jsonb THEN RETURN false; END IF;
    IF COALESCE(v_field ->> 'mode', '') NOT IN ('hidden', 'optional', 'required') THEN RETURN false; END IF;
    IF (v_field ? 'label' AND NOT public.registration_text_ok(v_field -> 'label', 80))
      OR (v_field ? 'help' AND NOT public.registration_text_ok(v_field -> 'help', 300))
      OR (v_field ? 'patternMessage' AND NOT public.registration_text_ok(v_field -> 'patternMessage', 120)) THEN RETURN false; END IF;
    IF v_field ? 'pattern' THEN
      IF jsonb_typeof(v_field -> 'pattern') <> 'string' OR NOT public.registration_pattern_valid(v_field ->> 'pattern') THEN RETURN false; END IF;
      -- Only a typed answer has a pattern.
      IF v_key <> 'phone' THEN RETURN false; END IF;
    END IF;
    -- A condition names a built-in field that is not itself; a hidden field is never shown, so it has none to check.
    IF v_field ? 'condition' AND NOT public.registration_condition_valid(v_field -> 'condition', array_remove(v_keys, v_key)) THEN RETURN false; END IF;
  END LOOP;

  IF jsonb_array_length(p_questions) > 30 THEN RETURN false; END IF;
  FOR v_question IN SELECT value FROM jsonb_array_elements(p_questions) LOOP
    IF jsonb_typeof(v_question) <> 'object'
      OR v_question - ARRAY['id', 'type', 'label', 'help', 'placeholder', 'required', 'pattern', 'patternMessage', 'min', 'max', 'options', 'condition'] <> '{}'::jsonb THEN RETURN false; END IF;
    IF jsonb_typeof(v_question -> 'id') <> 'string' OR (v_question ->> 'id') !~ '^[a-z][a-z0-9_]{0,39}$'
      OR (v_question ->> 'id') = ANY (v_refs) OR (v_question ->> 'id') = 'roll_number' THEN RETURN false; END IF;
    v_type := v_question ->> 'type';
    IF COALESCE(v_type, '') NOT IN ('text', 'longtext', 'choice', 'multichoice', 'yesno', 'number', 'date') THEN RETURN false; END IF;
    IF NOT public.registration_text_ok(v_question -> 'label', 120) OR jsonb_typeof(v_question -> 'required') IS DISTINCT FROM 'boolean' THEN RETURN false; END IF;
    IF (v_question ? 'help' AND NOT public.registration_text_ok(v_question -> 'help', 300))
      OR (v_question ? 'placeholder' AND NOT public.registration_text_ok(v_question -> 'placeholder', 120))
      OR (v_question ? 'patternMessage' AND NOT public.registration_text_ok(v_question -> 'patternMessage', 120)) THEN RETURN false; END IF;
    IF v_question ? 'pattern' AND (v_type NOT IN ('text', 'longtext') OR jsonb_typeof(v_question -> 'pattern') <> 'string'
      OR NOT public.registration_pattern_valid(v_question ->> 'pattern')) THEN RETURN false; END IF;
    IF v_question ? 'min' OR v_question ? 'max' THEN
      IF v_type NOT IN ('text', 'longtext', 'number') THEN RETURN false; END IF;
      IF v_question ? 'min' AND jsonb_typeof(v_question -> 'min') <> 'number' THEN RETURN false; END IF;
      IF v_question ? 'max' AND jsonb_typeof(v_question -> 'max') <> 'number' THEN RETURN false; END IF;
      IF v_question ? 'min' AND v_question ? 'max' AND (v_question ->> 'min')::numeric > (v_question ->> 'max')::numeric THEN RETURN false; END IF;
    END IF;
    IF v_type IN ('choice', 'multichoice') THEN
      IF jsonb_typeof(v_question -> 'options') IS DISTINCT FROM 'array' OR jsonb_array_length(v_question -> 'options') NOT BETWEEN 2 AND 20
        OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_question -> 'options') o WHERE NOT public.registration_text_ok(o.value, 80)) THEN RETURN false; END IF;
    ELSIF v_question ? 'options' THEN
      RETURN false;
    END IF;
    -- A condition may name a built-in field or an earlier question, never a later one.
    IF v_question ? 'condition' AND NOT public.registration_condition_valid(v_question -> 'condition', v_refs) THEN RETURN false; END IF;
    v_refs := v_refs || (v_question ->> 'id');
  END LOOP;
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.registration_check_answers(
  p_fields jsonb, p_questions jsonb, p_answers jsonb, p_roll text, p_division uuid, p_keep_hostel uuid DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path TO '' AS $$
DECLARE
  v_keys text[] := public.registration_field_keys();
  v_answers jsonb := CASE WHEN jsonb_typeof(p_answers) = 'object' THEN p_answers ELSE '{}'::jsonb END;
  v_vis jsonb := '{}'::jsonb;
  v_key text;
  v_field jsonb;
  v_q jsonb;
  v_label text;
  v_raw text;
  v_out jsonb := '{}'::jsonb;
  v_custom jsonb := '{}'::jsonb;
  v_required boolean;
  v_pattern text;
  v_msg text;
  v_item jsonb;
  v_num numeric;
  v_opts jsonb;
  v_n integer;
BEGIN
  IF jsonb_typeof(v_answers -> 'custom') IS NOT NULL AND jsonb_typeof(v_answers -> 'custom') <> 'object' THEN
    RAISE EXCEPTION 'The answers are not in the expected shape' USING ERRCODE = '22023';
  END IF;
  -- Visibility: a field is shown unless it is hidden or its condition is not met. Conditions may depend on each other.
  FOREACH v_key IN ARRAY v_keys LOOP v_vis := v_vis || jsonb_build_object(v_key, (p_fields -> v_key ->> 'mode') <> 'hidden'); END LOOP;
  FOR v_q IN SELECT value FROM jsonb_array_elements(p_questions) LOOP v_vis := v_vis || jsonb_build_object(v_q ->> 'id', true); END LOOP;
  FOR v_n IN 1..3 LOOP
    FOREACH v_key IN ARRAY v_keys LOOP
      IF p_fields -> v_key ? 'condition' THEN
        v_vis := v_vis || jsonb_build_object(v_key, (p_fields -> v_key ->> 'mode') <> 'hidden'
          AND public.registration_condition_holds(p_fields -> v_key -> 'condition', v_answers, p_roll, v_vis));
      END IF;
    END LOOP;
    FOR v_q IN SELECT value FROM jsonb_array_elements(p_questions) LOOP
      IF v_q ? 'condition' THEN
        v_vis := v_vis || jsonb_build_object(v_q ->> 'id', public.registration_condition_holds(v_q -> 'condition', v_answers, p_roll, v_vis));
      END IF;
    END LOOP;
  END LOOP;

  FOREACH v_key IN ARRAY v_keys LOOP
    v_field := p_fields -> v_key;
    v_label := COALESCE(v_field ->> 'label', initcap(v_key));
    v_required := (v_field ->> 'mode') = 'required';
    v_raw := NULLIF(btrim(COALESCE(v_answers ->> v_key, '')), '');
    IF v_key = 'positions' AND jsonb_typeof(v_answers -> 'positions') = 'array' AND jsonb_array_length(v_answers -> 'positions') = 0 THEN v_raw := NULL; END IF;
    IF NOT (v_vis ->> v_key)::boolean OR v_raw IS NULL THEN
      IF (v_vis ->> v_key)::boolean AND v_required THEN
        RAISE EXCEPTION '% is required', v_label USING ERRCODE = '22023';
      END IF;
      v_out := v_out || jsonb_build_object(v_key, NULL);
      CONTINUE;
    END IF;
    v_pattern := v_field ->> 'pattern';
    v_msg := COALESCE(v_field ->> 'patternMessage', 'Check ' || lower(v_label));
    IF v_pattern IS NOT NULL AND NOT public.registration_pattern_matches(v_pattern, v_raw) THEN
      RAISE EXCEPTION '%', v_msg USING ERRCODE = '22023';
    END IF;
    IF v_key = 'phone' THEN
      v_raw := regexp_replace(v_raw, '[ -]', '', 'g');
      IF v_raw ~ '^[0-9]{10}$' THEN v_raw := '+91' || v_raw; END IF;
      IF v_raw !~ '^\+[0-9]{8,15}$' THEN RAISE EXCEPTION '% is not a valid number', v_label USING ERRCODE = '22023'; END IF;
      v_out := v_out || jsonb_build_object(v_key, v_raw);
    ELSIF v_key = 'residence' THEN
      IF v_raw NOT IN ('hostel', 'day_scholar') THEN RAISE EXCEPTION 'Choose hostel or day scholar' USING ERRCODE = '22023'; END IF;
      v_out := v_out || jsonb_build_object(v_key, v_raw);
    ELSIF v_key = 'hostel' THEN
      IF v_raw !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        OR NOT EXISTS (SELECT 1 FROM public.hostels h WHERE h.id = v_raw::uuid AND h.division_id = p_division
          AND (h.retired_at IS NULL OR h.id = p_keep_hostel)) THEN
        RAISE EXCEPTION 'Choose a hostel from the list' USING ERRCODE = '22023';
      END IF;
      v_out := v_out || jsonb_build_object(v_key, v_raw);
    ELSIF v_key = 'positions' THEN
      IF jsonb_typeof(v_answers -> 'positions') <> 'array' OR jsonb_array_length(v_answers -> 'positions') > 2
        OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_answers -> 'positions') e
          WHERE jsonb_typeof(e.value) <> 'string' OR char_length(btrim(e.value #>> '{}')) NOT BETWEEN 1 AND 10) THEN
        RAISE EXCEPTION 'Choose up to two preferred positions' USING ERRCODE = '22023';
      END IF;
      v_out := v_out || jsonb_build_object(v_key, v_answers -> 'positions');
    ELSIF v_key = 'foot' THEN
      IF v_raw NOT IN ('left', 'right', 'both') THEN RAISE EXCEPTION 'Choose left, right or both' USING ERRCODE = '22023'; END IF;
      v_out := v_out || jsonb_build_object(v_key, v_raw);
    ELSE
      IF v_raw !~ '^[0-9]{1,2}$' THEN RAISE EXCEPTION 'Jersey number is 0 to 99' USING ERRCODE = '22023'; END IF;
      v_out := v_out || jsonb_build_object(v_key, v_raw::integer);
    END IF;
  END LOOP;

  FOR v_q IN SELECT value FROM jsonb_array_elements(p_questions) LOOP
    v_label := v_q ->> 'label';
    v_required := (v_q ->> 'required')::boolean;
    v_item := v_answers -> 'custom' -> (v_q ->> 'id');
    IF v_item IS NOT NULL AND jsonb_typeof(v_item) = 'string' AND btrim(v_item #>> '{}') = '' THEN v_item := NULL; END IF;
    IF jsonb_typeof(v_item) = 'null' THEN v_item := NULL; END IF;
    IF NOT (v_vis ->> (v_q ->> 'id'))::boolean OR v_item IS NULL THEN
      IF (v_vis ->> (v_q ->> 'id'))::boolean AND v_required THEN
        RAISE EXCEPTION '% is required', v_label USING ERRCODE = '22023';
      END IF;
      CONTINUE;
    END IF;
    v_msg := COALESCE(v_q ->> 'patternMessage', 'Check ' || lower(v_label));
    CASE v_q ->> 'type'
      WHEN 'text', 'longtext' THEN
        IF jsonb_typeof(v_item) <> 'string' THEN RAISE EXCEPTION '% needs text', v_label USING ERRCODE = '22023'; END IF;
        v_raw := btrim(v_item #>> '{}');
        v_n := 500;
        IF v_q ->> 'type' = 'longtext' THEN v_n := 4000; END IF;
        IF char_length(v_raw) > v_n THEN RAISE EXCEPTION '% is too long', v_label USING ERRCODE = '22023'; END IF;
        IF v_q ? 'min' AND char_length(v_raw) < (v_q ->> 'min')::numeric THEN RAISE EXCEPTION '% is too short', v_label USING ERRCODE = '22023'; END IF;
        IF v_q ? 'max' AND char_length(v_raw) > (v_q ->> 'max')::numeric THEN RAISE EXCEPTION '% is too long', v_label USING ERRCODE = '22023'; END IF;
        IF v_q ? 'pattern' AND NOT public.registration_pattern_matches(v_q ->> 'pattern', v_raw) THEN RAISE EXCEPTION '%', v_msg USING ERRCODE = '22023'; END IF;
        v_custom := v_custom || jsonb_build_object(v_q ->> 'id', v_raw);
      WHEN 'choice' THEN
        IF jsonb_typeof(v_item) <> 'string' OR NOT (v_q -> 'options') ? (v_item #>> '{}') THEN RAISE EXCEPTION 'Choose one of the options for %', v_label USING ERRCODE = '22023'; END IF;
        v_custom := v_custom || jsonb_build_object(v_q ->> 'id', v_item);
      WHEN 'multichoice' THEN
        v_opts := v_q -> 'options';
        IF jsonb_typeof(v_item) <> 'array' OR jsonb_array_length(v_item) = 0 OR EXISTS (
          SELECT 1 FROM jsonb_array_elements(v_item) e WHERE jsonb_typeof(e.value) <> 'string' OR NOT v_opts ? (e.value #>> '{}')) THEN
          RAISE EXCEPTION 'Choose from the options for %', v_label USING ERRCODE = '22023';
        END IF;
        v_custom := v_custom || jsonb_build_object(v_q ->> 'id', v_item);
      WHEN 'yesno' THEN
        IF v_item NOT IN ('"yes"'::jsonb, '"no"'::jsonb) THEN RAISE EXCEPTION 'Answer yes or no for %', v_label USING ERRCODE = '22023'; END IF;
        v_custom := v_custom || jsonb_build_object(v_q ->> 'id', v_item);
      WHEN 'number' THEN
        IF jsonb_typeof(v_item) <> 'number' THEN RAISE EXCEPTION '% needs a number', v_label USING ERRCODE = '22023'; END IF;
        v_num := (v_item #>> '{}')::numeric;
        IF v_q ? 'min' AND v_num < (v_q ->> 'min')::numeric THEN RAISE EXCEPTION '% is below the minimum of %', v_label, v_q ->> 'min' USING ERRCODE = '22023'; END IF;
        IF v_q ? 'max' AND v_num > (v_q ->> 'max')::numeric THEN RAISE EXCEPTION '% is above the maximum of %', v_label, v_q ->> 'max' USING ERRCODE = '22023'; END IF;
        v_custom := v_custom || jsonb_build_object(v_q ->> 'id', v_item);
      ELSE
        IF jsonb_typeof(v_item) <> 'string' OR (v_item #>> '{}') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RAISE EXCEPTION '% needs a date', v_label USING ERRCODE = '22023'; END IF;
        BEGIN PERFORM (v_item #>> '{}')::date; EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION '% needs a real date', v_label USING ERRCODE = '22023'; END;
        v_custom := v_custom || jsonb_build_object(v_q ->> 'id', v_item);
    END CASE;
  END LOOP;
  RETURN v_out || jsonb_build_object('custom', v_custom);
END;
$$;

CREATE OR REPLACE FUNCTION public.update_my_registration(p_season uuid, p_answers jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_user uuid := auth.uid();
  v_app public.player_applications;
  v_form public.registration_form_versions;
  v_values jsonb;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in to edit your registration' USING ERRCODE = '42501'; END IF;
  PERFORM public.registration_require_open(p_season);
  PERFORM pg_advisory_xact_lock(hashtextextended('registration:' || p_season || v_user, 0));
  SELECT * INTO v_app FROM public.player_applications WHERE season_id = p_season AND user_id = v_user FOR UPDATE;
  IF NOT FOUND OR v_app.status NOT IN ('review', 'confirmed') THEN
    RAISE EXCEPTION 'You have no registration to edit' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_form FROM public.registration_form_versions WHERE id = v_app.form_version_id;
  v_values := public.registration_check_answers(v_form.fields, v_form.questions, p_answers, v_app.roll_number,
    (SELECT division_id FROM public.seasons WHERE id = p_season), v_app.hostel_id);
  UPDATE public.player_applications SET phone = v_values ->> 'phone', residence = v_values ->> 'residence',
    hostel_id = (v_values ->> 'hostel')::uuid,
    positions = CASE WHEN jsonb_typeof(v_values -> 'positions') = 'array' THEN ARRAY(SELECT jsonb_array_elements_text(v_values -> 'positions')) END,
    foot = v_values ->> 'foot', jersey = (v_values ->> 'jersey')::integer, custom = v_values -> 'custom', updated_at = now()
  WHERE id = v_app.id;
  UPDATE public.account_private_profiles SET phone = v_values ->> 'phone', residence = v_values ->> 'residence',
    hostel_id = (v_values ->> 'hostel')::uuid, updated_at = now() WHERE user_id = v_user;
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_registration(p_season uuid, p_identity jsonb, p_answers jsonb, p_rules_version uuid DEFAULT NULL)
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
  v_values := public.registration_check_answers(v_form.fields, v_form.questions, p_answers, v_roll, v_division, v_hostel);

  -- Eligibility, from the verified details.
  IF cardinality(v_settings.roll_patterns) > 0 AND NOT EXISTS (
    SELECT 1 FROM unnest(v_settings.roll_patterns) AS pat WHERE public.registration_pattern_matches(pat, v_roll)) THEN
    v_status := 'refused';
    v_reason := 'This season is open only to roll numbers the organisers have allowed. Check the roll number you entered.';
  ELSE
    -- Identity: an existing player, the one legacy player waiting for this email, or a new one.
    SELECT id INTO v_player FROM public.players WHERE user_id = v_user;
    IF NOT FOUND THEN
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
    IF v_player IS NOT NULL THEN v_status := 'confirmed'; ELSE v_status := 'review'; END IF;
  END IF;

  INSERT INTO public.player_applications AS a (season_id, user_id, player_id, status, submitted_at, form_version_id, rules_version_id, legal_name, roll_number,
    phone, residence, hostel_id, positions, foot, jersey, custom, played_before, refusal_reason, draft)
  VALUES (p_season, v_user, v_player, v_status, now(), v_form.id, v_rules, v_legal, v_roll,
    v_values ->> 'phone', v_values ->> 'residence', (v_values ->> 'hostel')::uuid,
    CASE WHEN jsonb_typeof(v_values -> 'positions') = 'array' THEN ARRAY(SELECT jsonb_array_elements_text(v_values -> 'positions')) END,
    v_values ->> 'foot', (v_values ->> 'jersey')::integer, v_values -> 'custom',
    CASE WHEN v_kind = 'played_before' THEN v_played END, v_reason, NULL)
  ON CONFLICT (season_id, user_id) DO UPDATE SET player_id = EXCLUDED.player_id, status = EXCLUDED.status,
    submitted_at = COALESCE(a.submitted_at, EXCLUDED.submitted_at), form_version_id = EXCLUDED.form_version_id,
    rules_version_id = EXCLUDED.rules_version_id, legal_name = EXCLUDED.legal_name, roll_number = EXCLUDED.roll_number,
    phone = EXCLUDED.phone, residence = EXCLUDED.residence, hostel_id = EXCLUDED.hostel_id,
    positions = EXCLUDED.positions, foot = EXCLUDED.foot, jersey = EXCLUDED.jersey, custom = EXCLUDED.custom,
    played_before = EXCLUDED.played_before, refusal_reason = EXCLUDED.refusal_reason, draft = NULL, updated_at = now()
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

CREATE OR REPLACE FUNCTION public.registration_form_defaults()
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT $json${
    "fields": {
      "phone": {"mode": "required", "label": "Mobile number", "help": "Used only for registration.",
        "pattern": "(\\+91[ -]?)?[6-9][0-9]{9}", "patternMessage": "Enter a 10-digit Indian mobile number"},
      "residence": {"mode": "hidden", "label": "Residence"},
      "hostel": {"mode": "required", "label": "Hostel"},
      "positions": {"mode": "optional", "label": "Preferred positions"},
      "foot": {"mode": "optional", "label": "Preferred foot"},
      "jersey": {"mode": "optional", "label": "Preferred jersey number"}
    },
    "questions": []
  }$json$::jsonb;
$$;



DROP FUNCTION public.save_my_contact(text, uuid, text);
CREATE FUNCTION public.save_my_contact(p_phone text, p_hostel uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_user uuid := auth.uid();
  v_phone text := NULLIF(regexp_replace(btrim(COALESCE(p_phone, '')), '[ -]', '', 'g'), '');
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.account_private_profiles WHERE user_id = v_user) THEN
    RAISE EXCEPTION 'Save your name and roll number first' USING ERRCODE = 'P0002';
  END IF;
  IF v_phone IS NOT NULL AND v_phone ~ '^[0-9]{10}$' THEN v_phone := '+91' || v_phone; END IF;
  IF v_phone IS NOT NULL AND v_phone !~ '^\+[0-9]{8,15}$' THEN RAISE EXCEPTION 'Enter a valid mobile number' USING ERRCODE = '22023'; END IF;
  IF p_hostel IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.hostels h WHERE h.id = p_hostel
    AND (h.retired_at IS NULL OR h.id = (SELECT hostel_id FROM public.account_private_profiles WHERE user_id = v_user))) THEN
    RAISE EXCEPTION 'Choose a hostel from the list' USING ERRCODE = '22023';
  END IF;
  UPDATE public.account_private_profiles SET phone = v_phone, hostel_id = p_hostel, updated_at = now() WHERE user_id = v_user;
END;
$$;
REVOKE ALL ON FUNCTION public.save_my_contact(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_my_contact(text, uuid) TO authenticated;

ALTER TABLE public.account_private_profiles DROP COLUMN room;
ALTER TABLE public.player_applications DROP COLUMN room;
