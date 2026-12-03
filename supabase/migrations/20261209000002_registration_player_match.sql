-- Registration, part 3: an applicant who has played before picks their own player record instead of describing it.
--   * search_unlinked_players: a signed-in account without a player searches the players no account is linked to
--     (name and latest team only, at most 8, from 3 characters). The names are already public on club pages.
--   * submit_registration: a claimed player must exist and be unlinked; the claim is recorded on the identity request, and
--     the application still waits for a dictator to confirm the link.
--   * resolve_identity_request: 'link' without a player uses the claimed one.

CREATE FUNCTION public.search_unlinked_players(p_query text)
RETURNS TABLE (id uuid, name text, place text) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_q text := btrim(COALESCE(p_query, ''));
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  IF char_length(v_q) < 3 OR EXISTS (SELECT 1 FROM public.players WHERE user_id = auth.uid()) THEN RETURN; END IF;
  RETURN QUERY
  SELECT p.id, btrim(p.first_name || ' ' || p.last_name), public.player_latest_place(p.id)
  FROM public.players p
  WHERE p.user_id IS NULL AND btrim(p.first_name || ' ' || p.last_name) ILIKE '%' || replace(replace(v_q, '%', ''), '_', '') || '%'
  ORDER BY 2 LIMIT 8;
END;
$$;
REVOKE ALL ON FUNCTION public.search_unlinked_players(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_unlinked_players(text) TO authenticated;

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
      ELSIF v_profile.user_id IS NULL AND EXISTS (
        SELECT 1 FROM public.account_private_profiles o WHERE o.roll_number = v_roll AND o.user_id <> v_user) THEN
        v_kind := 'roll_conflict';
      ELSE
        v_player := public.create_registration_player(v_user, v_legal);
      END IF;
    END IF;
    IF v_player IS NOT NULL THEN v_status := 'confirmed'; ELSE v_status := 'review'; END IF;
  END IF;

  INSERT INTO public.player_applications AS a (season_id, user_id, player_id, status, submitted_at, form_version_id, rules_version_id, legal_name, roll_number,
    phone, residence, hostel_id, room, positions, foot, jersey, custom, played_before, refusal_reason, draft)
  VALUES (p_season, v_user, v_player, v_status, now(), v_form.id, v_rules, v_legal, v_roll,
    v_values ->> 'phone', v_values ->> 'residence', (v_values ->> 'hostel')::uuid, v_values ->> 'room',
    CASE WHEN jsonb_typeof(v_values -> 'positions') = 'array' THEN ARRAY(SELECT jsonb_array_elements_text(v_values -> 'positions')) END,
    v_values ->> 'foot', (v_values ->> 'jersey')::integer, v_values -> 'custom',
    CASE WHEN v_kind = 'played_before' THEN v_played END, v_reason, NULL)
  ON CONFLICT (season_id, user_id) DO UPDATE SET player_id = EXCLUDED.player_id, status = EXCLUDED.status,
    submitted_at = COALESCE(a.submitted_at, EXCLUDED.submitted_at), form_version_id = EXCLUDED.form_version_id,
    rules_version_id = EXCLUDED.rules_version_id, legal_name = EXCLUDED.legal_name, roll_number = EXCLUDED.roll_number,
    phone = EXCLUDED.phone, residence = EXCLUDED.residence, hostel_id = EXCLUDED.hostel_id, room = EXCLUDED.room,
    positions = EXCLUDED.positions, foot = EXCLUDED.foot, jersey = EXCLUDED.jersey, custom = EXCLUDED.custom,
    played_before = EXCLUDED.played_before, refusal_reason = EXCLUDED.refusal_reason, draft = NULL, updated_at = now()
  RETURNING * INTO v_app;

  IF v_status <> 'refused' THEN
    INSERT INTO public.account_private_profiles (user_id, legal_name, roll_number, phone, residence, hostel_id, room)
    VALUES (v_user, v_legal, v_roll, v_app.phone, v_app.residence, v_app.hostel_id, v_app.room)
    ON CONFLICT (user_id) DO UPDATE SET phone = EXCLUDED.phone, residence = EXCLUDED.residence, hostel_id = EXCLUDED.hostel_id,
      room = EXCLUDED.room, updated_at = now();
  END IF;
  IF v_kind IS NOT NULL THEN
    INSERT INTO public.application_identity_requests (application_id, user_id, kind, details)
    VALUES (v_app.id, v_user, v_kind, COALESCE(CASE WHEN v_kind = 'played_before' THEN v_played END, '{}'::jsonb))
    ON CONFLICT (user_id, kind) WHERE status = 'open' DO UPDATE SET application_id = EXCLUDED.application_id, details = EXCLUDED.details;
  END IF;
  RETURN jsonb_build_object('status', v_status, 'reason', v_reason, 'review_kind', v_kind, 'submitted_at', v_app.submitted_at);
END;
$$;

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
      UPDATE public.player_applications SET player_id = v_player, status = 'confirmed', refusal_reason = NULL, updated_at = now() WHERE id = v_app.id;
    END IF;
  END IF;
  UPDATE public.application_identity_requests SET status = 'resolved', decision = p_decision, decided_by = auth.uid(), decided_at = now() WHERE id = p_request;
END;
$$;

-- True when exactly one unlinked legacy player waits for the caller's verified email: registration links it on its own, so the
-- applicant is never asked whether they played before. Exposes no name.
CREATE FUNCTION public.registration_legacy_hint()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT (SELECT count(DISTINCT k.player_id) FROM public.player_link_keys k
          JOIN public.players p ON p.id = k.player_id AND p.user_id IS NULL
          JOIN auth.users u ON lower(btrim(u.email::text)) = k.email AND u.email_confirmed_at IS NOT NULL
          WHERE u.id = auth.uid()) = 1
    AND NOT EXISTS (SELECT 1 FROM public.players WHERE user_id = auth.uid());
$$;
REVOKE ALL ON FUNCTION public.registration_legacy_hint() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.registration_legacy_hint() TO authenticated;
