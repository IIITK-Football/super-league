-- Season registration, part 2 (D-12): the verified identity an account reuses, one application per account and season,
-- and the functions that submit, edit and withdraw it. Nothing needs a dictator except an identity exception.
--
--   * An eligible verified applicant with a resolved identity is confirmed at submission. There is no capacity and no waitlist.
--   * The server clock decides the close inside every write: after it, new submissions, drafts and edits are refused. An
--     application already in review stays registered on time and a dictator resolves it afterwards.
--   * `submitted_at` is set once and never changes. A form is judged against the version the application keeps.
--   * Answers are private to the applicant and dictators (row-level security); a field that is hidden, or whose condition is
--     not met, is always stored null.
--   * A first-time applicant gets one linked player and no roster place, in the same transaction as the application.
--   * Every change is audited through audit_row_change.

-- Tables ----------------------------------------------------------------------------------------------------------

-- The identity an account reuses in every division and season. Changed only by an approved correction.
CREATE TABLE public.account_private_profiles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  legal_name text NOT NULL CONSTRAINT profiles_legal_name_length CHECK (char_length(btrim(legal_name)) BETWEEN 2 AND 120),
  roll_number text NOT NULL CONSTRAINT profiles_roll_number_format CHECK (roll_number ~ '^[a-z0-9]{3,30}$'),
  phone text CONSTRAINT profiles_phone_format CHECK (phone IS NULL OR phone ~ '^\+[0-9]{8,15}$'),
  residence text CONSTRAINT profiles_residence CHECK (residence IS NULL OR residence IN ('hostel', 'day_scholar')),
  hostel_id uuid REFERENCES public.hostels(id),
  room text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX account_private_profiles_roll_idx ON public.account_private_profiles (roll_number);
COMMENT ON TABLE public.account_private_profiles IS 'Private identity of an account (legal name, roll number, contact). Readable by its owner and dictators; written only by the registration functions.';

CREATE TABLE public.player_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  season_id uuid NOT NULL REFERENCES public.seasons(id),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  player_id uuid REFERENCES public.players(id),
  status text NOT NULL DEFAULT 'draft' CONSTRAINT applications_status CHECK (status IN ('draft', 'review', 'confirmed', 'refused', 'withdrawn')),
  draft jsonb CONSTRAINT applications_draft_size CHECK (draft IS NULL OR pg_column_size(draft) < 20000),
  -- Set once, at the first submission, and never changed.
  submitted_at timestamptz,
  form_version_id uuid REFERENCES public.registration_form_versions(id),
  rules_version_id uuid REFERENCES public.season_rules_versions(id),
  legal_name text,
  roll_number text,
  phone text,
  residence text,
  hostel_id uuid REFERENCES public.hostels(id),
  room text,
  positions text[],
  foot text,
  jersey integer,
  custom jsonb,
  played_before jsonb,
  refusal_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT applications_one_per_account UNIQUE (season_id, user_id),
  CONSTRAINT applications_submitted CHECK (status = 'draft' OR submitted_at IS NOT NULL),
  CONSTRAINT applications_confirmed_has_player CHECK (status <> 'confirmed' OR player_id IS NOT NULL)
);
CREATE INDEX player_applications_season_status_idx ON public.player_applications (season_id, status);
CREATE INDEX player_applications_player_idx ON public.player_applications (player_id) WHERE player_id IS NOT NULL;

CREATE FUNCTION public.application_submitted_at_is_fixed()
RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN
  IF OLD.submitted_at IS NOT NULL AND NEW.submitted_at IS DISTINCT FROM OLD.submitted_at THEN
    RAISE EXCEPTION 'The submission time of an application never changes' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER player_applications_submitted_at_fixed BEFORE UPDATE ON public.player_applications
  FOR EACH ROW EXECUTE FUNCTION public.application_submitted_at_is_fixed();

-- Identity exceptions: the only thing a dictator resolves by hand.
CREATE TABLE public.application_identity_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid REFERENCES public.player_applications(id),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL CONSTRAINT identity_requests_kind CHECK (kind IN ('legacy_match', 'played_before', 'roll_conflict', 'correction')),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'open' CONSTRAINT identity_requests_status CHECK (status IN ('open', 'resolved')),
  decision text,
  decided_by uuid,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX identity_requests_one_open ON public.application_identity_requests (user_id, kind) WHERE status = 'open';

CREATE TRIGGER audit_account_private_profiles AFTER INSERT OR UPDATE OR DELETE ON public.account_private_profiles
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('user_id');
CREATE TRIGGER audit_player_applications AFTER INSERT OR UPDATE OR DELETE ON public.player_applications
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('id');
CREATE TRIGGER audit_application_identity_requests AFTER INSERT OR UPDATE OR DELETE ON public.application_identity_requests
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('id');

ALTER TABLE public.account_private_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.player_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.application_identity_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner and dictators read profiles" ON public.account_private_profiles FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR public.is_dictator());
CREATE POLICY "Owner and dictators read applications" ON public.player_applications FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR public.is_dictator());
CREATE POLICY "Owner and dictators read identity requests" ON public.application_identity_requests FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR public.is_dictator());
REVOKE ALL ON public.account_private_profiles, public.player_applications, public.application_identity_requests FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.account_private_profiles, public.player_applications, public.application_identity_requests
  FROM authenticated, service_role;
GRANT SELECT ON public.account_private_profiles, public.player_applications, public.application_identity_requests TO authenticated, service_role;

-- Answer checking -------------------------------------------------------------------------------------------------

CREATE FUNCTION public.registration_condition_holds(c jsonb, p_answers jsonb, p_roll text, p_vis jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path TO '' AS $$
DECLARE
  v_field text := c ->> 'field';
  v_want text := c ->> 'value';
  v_have text;
BEGIN
  IF v_field = 'roll_number' THEN
    RETURN lower(left(COALESCE(p_roll, ''), char_length(v_want))) = lower(v_want);
  END IF;
  IF NOT COALESCE((p_vis ->> v_field)::boolean, false) THEN RETURN false; END IF;
  v_have := CASE WHEN v_field = ANY (public.registration_field_keys()) THEN p_answers ->> v_field ELSE p_answers #>> ARRAY['custom', v_field] END;
  IF v_have IS NULL THEN RETURN false; END IF;
  RETURN CASE c ->> 'op' WHEN 'prefix' THEN lower(left(v_have, char_length(v_want))) = lower(v_want) ELSE v_have = v_want END;
END;
$$;

-- Checks a submission against a form version and returns the values to store: built-in answers typed, custom answers by id,
-- everything hidden or unanswered null (absent from custom). Raises 22023 with a message the applicant can act on.
CREATE FUNCTION public.registration_check_answers(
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
    ELSIF v_key = 'room' THEN
      IF char_length(v_raw) > 20 THEN RAISE EXCEPTION 'Room number is too long' USING ERRCODE = '22023'; END IF;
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

-- Helpers (never callable by a client) --------------------------------------------------------------------------------

-- Raises unless the season's registration is open on the server clock, and returns its settings.
CREATE FUNCTION public.registration_require_open(p_season uuid)
RETURNS public.season_registration_settings LANGUAGE plpgsql STABLE SET search_path TO '' AS $$
DECLARE
  v_settings public.season_registration_settings;
  v_season public.seasons;
  v_now timestamptz := clock_timestamp();
BEGIN
  SELECT * INTO v_season FROM public.seasons s WHERE s.id = p_season AND s.archived_at IS NULL AND s.visibility = 'public'
    AND EXISTS (SELECT 1 FROM public.divisions d WHERE d.id = s.division_id AND d.visibility = 'public' AND d.archived_at IS NULL);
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
$$;

-- Creates the one player for a verified account, with no roster place and no role. Retry-safe: an existing player is returned.
-- It runs without the request's claims, the way the automatic email link does, because the link guard otherwise allows
-- only a dictator to set a player's account.
CREATE FUNCTION public.create_registration_player(p_user uuid, p_legal_name text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_claims text := current_setting('request.jwt.claims', true);
  v_role text := current_setting('app.audit_actor_role', true);
  v_player uuid;
  v_name text := regexp_replace(btrim(p_legal_name), '\s+', ' ', 'g');
  v_first text;
  v_last text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = p_user AND email_confirmed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Only a verified account can have a player' USING ERRCODE = '23514';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('player-for-account:' || p_user, 0));
  SELECT id INTO v_player FROM public.players WHERE user_id = p_user;
  IF FOUND THEN RETURN v_player; END IF;
  IF position(' ' IN v_name) > 0 THEN
    v_first := left(substring(v_name FROM '^(.*) [^ ]+$'), 100);
    v_last := left(substring(v_name FROM '([^ ]+)$'), 100);
  ELSE
    v_first := left(v_name, 100);
    v_last := '';
  END IF;
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM set_config('app.audit_actor_role', 'registration', true);
  INSERT INTO public.players (first_name, last_name, user_id) VALUES (v_first, v_last, p_user) RETURNING id INTO v_player;
  PERFORM set_config('request.jwt.claims', COALESCE(v_claims, ''), true);
  PERFORM set_config('app.audit_actor_role', COALESCE(v_role, ''), true);
  RETURN v_player;
END;
$$;

-- Links the account to the one legacy player waiting for its verified email. Returns the player, or null.
CREATE FUNCTION public.registration_auto_link(p_user uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_claims text := current_setting('request.jwt.claims', true);
  v_player uuid;
BEGIN
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM public.auto_link_verified_account(p_user);
  PERFORM set_config('request.jwt.claims', COALESCE(v_claims, ''), true);
  SELECT id INTO v_player FROM public.players WHERE user_id = p_user;
  RETURN v_player;
END;
$$;

-- Applicant functions ---------------------------------------------------------------------------------------------

CREATE FUNCTION public.save_application_draft(p_season uuid, p_identity jsonb, p_answers jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_user uuid := auth.uid();
  v_status text;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in to register' USING ERRCODE = '42501'; END IF;
  PERFORM public.registration_require_open(p_season);
  PERFORM pg_advisory_xact_lock(hashtextextended('registration:' || p_season || v_user, 0));
  SELECT status INTO v_status FROM public.player_applications WHERE season_id = p_season AND user_id = v_user;
  IF v_status IS NOT NULL AND v_status <> 'draft' AND v_status <> 'withdrawn' AND v_status <> 'refused' THEN
    RAISE EXCEPTION 'You are already registered; edit your registration instead' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.player_applications (season_id, user_id, status, draft)
  VALUES (p_season, v_user, 'draft', jsonb_build_object('identity', COALESCE(p_identity, '{}'::jsonb), 'answers', COALESCE(p_answers, '{}'::jsonb)))
  ON CONFLICT (season_id, user_id) DO UPDATE SET draft = EXCLUDED.draft, updated_at = now();
END;
$$;

-- Submits (or resubmits after a refusal or withdrawal) the caller's application. Returns {status, reason}.
CREATE FUNCTION public.submit_registration(p_season uuid, p_identity jsonb, p_answers jsonb, p_rules_version uuid DEFAULT NULL)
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

-- Edits the caller's answers while registration is open. Judged against the form version the application kept; the
-- submission time, the rules acknowledgment and the status are unchanged.
CREATE FUNCTION public.update_my_registration(p_season uuid, p_answers jsonb)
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
    hostel_id = (v_values ->> 'hostel')::uuid, room = v_values ->> 'room',
    positions = CASE WHEN jsonb_typeof(v_values -> 'positions') = 'array' THEN ARRAY(SELECT jsonb_array_elements_text(v_values -> 'positions')) END,
    foot = v_values ->> 'foot', jersey = (v_values ->> 'jersey')::integer, custom = v_values -> 'custom', updated_at = now()
  WHERE id = v_app.id;
  UPDATE public.account_private_profiles SET phone = v_values ->> 'phone', residence = v_values ->> 'residence',
    hostel_id = (v_values ->> 'hostel')::uuid, room = v_values ->> 'room', updated_at = now() WHERE user_id = v_user;
END;
$$;

-- Withdraws the caller's application. Allowed after the close too (it frees nothing but the applicant's own place), but not
-- while the player still holds a roster place in the season.
CREATE FUNCTION public.withdraw_registration(p_season uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_user uuid := auth.uid();
  v_app public.player_applications;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('registration:' || p_season || v_user, 0));
  SELECT * INTO v_app FROM public.player_applications WHERE season_id = p_season AND user_id = v_user FOR UPDATE;
  IF NOT FOUND OR v_app.status NOT IN ('draft', 'review', 'confirmed') THEN
    RAISE EXCEPTION 'You have no registration to withdraw' USING ERRCODE = 'P0002';
  END IF;
  IF v_app.player_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.roster_memberships WHERE player_id = v_app.player_id AND season_id = p_season) THEN
    RAISE EXCEPTION 'Leave your team before withdrawing your registration' USING ERRCODE = '22023';
  END IF;
  IF v_app.status = 'draft' THEN
    DELETE FROM public.player_applications WHERE id = v_app.id;
  ELSE
    UPDATE public.player_applications SET status = 'withdrawn', updated_at = now() WHERE id = v_app.id;
  END IF;
END;
$$;

-- A request to correct the verified legal name or roll number. Eligibility keeps using the stored values until a dictator approves.
CREATE FUNCTION public.request_identity_change(p_legal_name text, p_roll_number text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_user uuid := auth.uid();
  v_legal text := regexp_replace(btrim(COALESCE(p_legal_name, '')), '\s+', ' ', 'g');
  v_roll text := lower(btrim(COALESCE(p_roll_number, '')));
  v_id uuid;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.account_private_profiles WHERE user_id = v_user) THEN
    RAISE EXCEPTION 'You have no saved identity to correct' USING ERRCODE = 'P0002';
  END IF;
  IF char_length(v_legal) NOT BETWEEN 2 AND 120 OR v_roll !~ '^[a-z0-9]{3,30}$' THEN
    RAISE EXCEPTION 'Enter your full legal name and a roll number of letters and digits' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.application_identity_requests (user_id, kind, details)
  VALUES (v_user, 'correction', jsonb_build_object('legal_name', v_legal, 'roll_number', v_roll))
  ON CONFLICT (user_id, kind) WHERE status = 'open' DO UPDATE SET details = EXCLUDED.details
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

-- Dictator: resolve an identity exception. Allowed at any time, including after the close.
--   correction:                 'approve' updates the stored identity, 'refuse' leaves it
--   legacy_match, played_before, roll_conflict:
--                               'link' (with p_player) links an existing player, 'new' creates one, 'refuse' refuses the application
CREATE FUNCTION public.resolve_identity_request(p_request uuid, p_decision text, p_player uuid DEFAULT NULL)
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

REVOKE ALL ON FUNCTION public.registration_condition_holds(jsonb, jsonb, text, jsonb), public.registration_check_answers(jsonb, jsonb, jsonb, text, uuid, uuid),
  public.registration_require_open(uuid), public.create_registration_player(uuid, text), public.registration_auto_link(uuid),
  public.application_submitted_at_is_fixed(),
  public.save_application_draft(uuid, jsonb, jsonb), public.submit_registration(uuid, jsonb, jsonb, uuid), public.update_my_registration(uuid, jsonb),
  public.withdraw_registration(uuid), public.request_identity_change(text, text), public.resolve_identity_request(uuid, text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_application_draft(uuid, jsonb, jsonb), public.submit_registration(uuid, jsonb, jsonb, uuid),
  public.update_my_registration(uuid, jsonb), public.withdraw_registration(uuid), public.request_identity_change(text, text),
  public.resolve_identity_request(uuid, text, uuid) TO authenticated;
