-- Every FUT detail is mandatory at registration, no matter what (owner, 2026-12-13).
--   Position, preferred foot and jersey number are always asked and always required, whatever a form version says
--   (published versions saved before 2026-12-03 may still have them optional, hidden or conditional).
--   The card itself must be complete before a registration is accepted: overall rating, the six card stats, a play
--   style from the catalog, the preferred foot and a portrait. A first-time applicant sends the card with the
--   submission (p_card); a returning player only what their card lacks. The server refuses anything less, and an
--   applicant who waits for an organiser (a claim or an ambiguous legacy match) has the card kept on the application
--   and applied when the organiser links or creates the player.
--   A player can no longer clear a card part that is set through update_my_player.
-- Nothing stored is changed: incomplete cards are completed the next time their player registers.

-- The three FUT fields of a form, forced on: required, and shown without a condition.
CREATE FUNCTION public.registration_fut_fields(p_fields jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT COALESCE(p_fields, '{}'::jsonb) || jsonb_build_object(
    'positions', (COALESCE(p_fields -> 'positions', '{}'::jsonb) - 'condition') || '{"mode": "required"}'::jsonb,
    'foot', (COALESCE(p_fields -> 'foot', '{}'::jsonb) - 'condition') || '{"mode": "required"}'::jsonb,
    'jersey', (COALESCE(p_fields -> 'jersey', '{}'::jsonb) - 'condition') || '{"mode": "required"}'::jsonb);
$$;

-- The card an applicant sends, checked and normalised: {rating, style, stats: {Pace: 70, ...}, foot, portrait}. Every
-- part is optional here; registration_card_gaps decides what is still missing.
CREATE FUNCTION public.registration_card_values(p_card jsonb)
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
      IF v_key NOT IN ('Pace', 'Shooting', 'Passing', 'Dribbling', 'Defending', 'Physicality') THEN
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
REVOKE ALL ON FUNCTION public.registration_fut_fields(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.registration_card_values(jsonb) FROM PUBLIC, anon, authenticated;

-- A portrait the applicant may put on their card: the one they uploaded for registration (players/pending/<account>.png),
-- their own player's portrait, or the picture the player already has.
CREATE FUNCTION public.registration_portrait_allowed(p_url text, p_user uuid, p_player uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT p_url ~ ('^https?://[^[:space:]]+/players/pending/' || p_user::text || '\.png$')
    OR (p_player IS NOT NULL AND (p_url ~ ('^https?://[^[:space:]]+/players/' || p_player::text || '\.png$')
      OR p_url IS NOT DISTINCT FROM (SELECT image_url FROM public.players WHERE id = p_player)));
$$;
REVOKE ALL ON FUNCTION public.registration_portrait_allowed(text, uuid, uuid) FROM PUBLIC, anon, authenticated;

-- What the card would still lack once the applicant's card (normalised) is laid over the player's (none when p_player is
-- NULL), in the order the page asks.
CREATE FUNCTION public.registration_card_gaps(p_player uuid, p_card jsonb)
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
    UNION ALL SELECT 4 + o, s FROM p, unnest(ARRAY['Pace', 'Shooting', 'Passing', 'Dribbling', 'Defending', 'Physicality']) WITH ORDINALITY AS x(s, o)
      WHERE p_card #>> ARRAY['stats', s] IS NULL AND NULLIF(p.attributes #>> ARRAY['stats', s, 'total'], '') IS NULL
  ) gaps;
$$;
REVOKE ALL ON FUNCTION public.registration_card_gaps(uuid, jsonb) FROM PUBLIC, anon, authenticated;

-- Lays the applicant's card over the player's: every part sent replaces the stored one (the card is the player's own,
-- as in update_my_player). Written as the registration, like create_registration_player.
CREATE FUNCTION public.registration_apply_card(p_player uuid, p_card jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_claims text := current_setting('request.jwt.claims', true);
  v_role text := current_setting('app.audit_actor_role', true);
  v_attributes jsonb;
  v_key text;
  v_value jsonb;
BEGIN
  IF p_player IS NULL OR COALESCE(p_card, '{}'::jsonb) = '{}'::jsonb THEN RETURN; END IF;
  SELECT COALESCE(attributes, '{}'::jsonb) INTO v_attributes FROM public.players WHERE id = p_player FOR UPDATE;
  IF p_card ? 'style' THEN v_attributes := v_attributes || jsonb_build_object('playStyle', p_card ->> 'style'); END IF;
  IF p_card ? 'foot' THEN
    v_attributes := v_attributes || jsonb_build_object('bio', COALESCE(v_attributes -> 'bio', '{}'::jsonb) || jsonb_build_object('preferredFoot', p_card ->> 'foot'));
  END IF;
  FOR v_key, v_value IN SELECT * FROM jsonb_each(COALESCE(p_card -> 'stats', '{}'::jsonb)) LOOP
    v_attributes := v_attributes || jsonb_build_object('stats', COALESCE(v_attributes -> 'stats', '{}'::jsonb)
      || jsonb_build_object(v_key, COALESCE(v_attributes #> ARRAY['stats', v_key], '{}'::jsonb) || jsonb_build_object('total', v_value)));
  END LOOP;
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM set_config('app.audit_actor_role', 'registration', true);
  UPDATE public.players SET attributes = v_attributes,
    overall_rating = COALESCE((p_card ->> 'rating')::integer, overall_rating),
    image_url = COALESCE(p_card ->> 'portrait', image_url)
  WHERE id = p_player;
  PERFORM set_config('request.jwt.claims', COALESCE(v_claims, ''), true);
  PERFORM set_config('app.audit_actor_role', COALESCE(v_role, ''), true);
END;
$$;
REVOKE ALL ON FUNCTION public.registration_apply_card(uuid, jsonb) FROM PUBLIC, anon, authenticated;

-- The card waits on the application while an organiser decides who the applicant is.
ALTER TABLE public.player_applications ADD COLUMN card jsonb;

-- The public form always shows the three FUT fields as required.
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
  WHERE v.season_id = p_season AND (public.section_flags(s) ->> 'registration')::boolean
  ORDER BY v.version DESC
  LIMIT 1;
$function$;

-- A dictator can neither make the FUT fields optional nor show them only under a condition.
CREATE OR REPLACE FUNCTION public.save_registration_form_draft(p_season uuid, p_fields jsonb, p_questions jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can edit the registration form' USING ERRCODE = '42501';
  END IF;
  IF NOT public.registration_form_valid(p_fields, COALESCE(p_questions, '[]'::jsonb)) THEN
    RAISE EXCEPTION 'The registration form is not valid' USING ERRCODE = '22023';
  END IF;
  -- The FUT details are never optional (owner, 2026-12-03 and 2026-12-13).
  IF COALESCE(p_fields #>> '{positions,mode}', '') <> 'required' OR COALESCE(p_fields #>> '{foot,mode}', '') <> 'required'
    OR COALESCE(p_fields #>> '{jersey,mode}', '') <> 'required' THEN
    RAISE EXCEPTION 'Positions, preferred foot and jersey number are always required' USING ERRCODE = '22023';
  END IF;
  IF p_fields -> 'positions' ? 'condition' OR p_fields -> 'foot' ? 'condition' OR p_fields -> 'jersey' ? 'condition' THEN
    RAISE EXCEPTION 'Positions, preferred foot and jersey number are always asked' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM public.seasons WHERE id = p_season AND archived_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Season not found' USING ERRCODE = 'P0002';
  END IF;
  INSERT INTO public.registration_form_drafts (season_id, fields, questions, updated_at, updated_by)
  VALUES (p_season, p_fields, COALESCE(p_questions, '[]'::jsonb), now(), auth.uid())
  ON CONFLICT (season_id) DO UPDATE SET fields = EXCLUDED.fields, questions = EXCLUDED.questions, updated_at = now(), updated_by = auth.uid();
END;
$$;

DROP FUNCTION public.submit_registration(uuid, jsonb, jsonb, uuid);
CREATE FUNCTION public.submit_registration(p_season uuid, p_identity jsonb, p_answers jsonb, p_rules_version uuid DEFAULT NULL, p_card jsonb DEFAULT NULL)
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
  v_gaps := public.registration_card_gaps(v_player, v_card);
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
REVOKE ALL ON FUNCTION public.submit_registration(uuid, jsonb, jsonb, uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_registration(uuid, jsonb, jsonb, uuid, jsonb) TO authenticated;

-- An edit keeps the FUT fields required, whatever the form version says.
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
  v_values := public.registration_check_answers(public.registration_fut_fields(v_form.fields), v_form.questions, p_answers, v_app.roll_number,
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

-- An organiser's decision puts the card the applicant sent on the player they are linked to or given.
CREATE OR REPLACE FUNCTION public.resolve_identity_request(p_request uuid, p_decision text, p_player uuid DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_req public.application_identity_requests;
  v_app public.player_applications;
  v_player uuid;
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can resolve identity requests' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_req FROM public.application_identity_requests WHERE id = p_request FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Request not found' USING ERRCODE = 'P0002'; END IF;
  IF v_req.status <> 'open' THEN RAISE EXCEPTION 'This request has already been resolved' USING ERRCODE = '22023'; END IF;

  IF v_req.kind = 'correction' THEN
    IF p_decision NOT IN ('approve', 'refuse') THEN RAISE EXCEPTION 'Choose approve or refuse' USING ERRCODE = '22023'; END IF;
    IF p_decision = 'approve' THEN
      UPDATE public.account_private_profiles SET legal_name = v_req.details ->> 'legal_name', roll_number = v_req.details ->> 'roll_number', updated_at = now()
      WHERE user_id = v_req.user_id;
    END IF;
  ELSE
    IF p_decision NOT IN ('link', 'new', 'refuse') THEN RAISE EXCEPTION 'Choose link, new or refuse' USING ERRCODE = '22023'; END IF;
    SELECT * INTO v_app FROM public.player_applications WHERE id = v_req.application_id FOR UPDATE;
    IF p_decision = 'refuse' THEN
      UPDATE public.player_applications SET status = 'refused', refusal_reason = 'Your identity could not be confirmed. Contact the organisers.', updated_at = now()
      WHERE id = v_app.id;
    ELSE
      SELECT id INTO v_player FROM public.players WHERE user_id = v_req.user_id;
      IF p_decision = 'link' THEN
        IF v_player IS NOT NULL THEN RAISE EXCEPTION 'That account already has a player' USING ERRCODE = '23505'; END IF;
        IF p_player IS NULL AND (v_req.details ->> 'player_id') IS NOT NULL THEN p_player := (v_req.details ->> 'player_id')::uuid; END IF;
        IF p_player IS NULL OR NOT EXISTS (SELECT 1 FROM public.players WHERE id = p_player AND user_id IS NULL) THEN
          RAISE EXCEPTION 'Choose an existing player that is not linked to an account' USING ERRCODE = '22023';
        END IF;
        UPDATE public.players SET user_id = v_req.user_id WHERE id = p_player;
        v_player := p_player;
      ELSIF v_player IS NULL THEN
        v_player := public.create_registration_player(v_req.user_id, v_app.legal_name);
      END IF;
      PERFORM public.registration_apply_card(v_player, v_app.card);
      UPDATE public.player_applications SET player_id = v_player, status = 'confirmed', refusal_reason = NULL, updated_at = now() WHERE id = v_app.id;
    END IF;
  END IF;
  UPDATE public.application_identity_requests SET status = 'resolved', decision = p_decision, decided_by = auth.uid(), decided_at = now() WHERE id = p_request;
END;
$$;

-- A player keeps a complete card: a part that is set can be changed but not cleared.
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
  SELECT * INTO me FROM public.players WHERE user_id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'No player is linked to your account' USING ERRCODE = '42501'; END IF;
  IF p_image_url IS NOT NULL AND p_image_url IS DISTINCT FROM me.image_url
     AND p_image_url !~ ('^https?://[^[:space:]]+/players/' || me.id::text || '\.png$') THEN
    RAISE EXCEPTION 'Use a portrait uploaded for your own player' USING ERRCODE = '22023';
  END IF;
  IF v_name IS NOT NULL AND char_length(v_name) NOT BETWEEN 2 AND 40 THEN RAISE EXCEPTION 'Display name is 2 to 40 characters' USING ERRCODE = '22023'; END IF;
  IF p_overall_rating IS NOT NULL AND p_overall_rating NOT BETWEEN 1 AND 99 THEN RAISE EXCEPTION 'Overall rating is 1 to 99' USING ERRCODE = '22023'; END IF;
  IF v_foot IS NOT NULL AND v_foot NOT IN ('Right', 'Left', 'Both') THEN RAISE EXCEPTION 'Preferred foot must be Right, Left or Both' USING ERRCODE = '22023'; END IF;
  IF p_stats IS NOT NULL AND jsonb_typeof(p_stats) <> 'object' THEN RAISE EXCEPTION 'Stats must be an object' USING ERRCODE = '22023'; END IF;

  v_stats := COALESCE(me.attributes -> 'stats', '{}'::jsonb);
  FOR v_key, v_value IN SELECT * FROM jsonb_each(COALESCE(p_stats, '{}'::jsonb)) LOOP
    IF v_key NOT IN ('Pace', 'Shooting', 'Passing', 'Dribbling', 'Defending', 'Physicality') THEN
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
