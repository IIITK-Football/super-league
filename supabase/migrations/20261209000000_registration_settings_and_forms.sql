-- Season registration, part 1 (D-12): when a season's registration and teaming open and close, the squad limits, the
-- hostels, and the form a season asks (built-in fields set Hidden, Optional or Required, custom questions, conditions
-- and validation patterns) as numbered, immutable versions that submitted applications will keep.
--
--   * Only dictators write, through SECURITY DEFINER functions with an explicit role check; tables have no write grants.
--   * A published form is immutable; a later change is a new version.
--   * Patterns are decided here, in Postgres. The browser mirrors the same anchored pattern for instant feedback. A pattern
--     is refused when it is long, does not compile, or uses what the browser reads differently (backreferences, lookbehind,
--     POSIX classes, inline flags, PostgreSQL-only escapes).
--   * Nothing in this migration touches an existing table or function.

-- Patterns --------------------------------------------------------------------------------------------------------

-- A pattern is always matched whole: ^(?:pattern)$.
CREATE FUNCTION public.registration_pattern_valid(p text)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path TO '' AS $$
BEGIN
  IF p IS NULL OR char_length(p) NOT BETWEEN 1 AND 200 THEN RETURN false; END IF;
  -- Backreferences, group syntax other than (?:...), POSIX classes and escapes the two engines read differently.
  IF p ~ '\\[1-9]' OR p ~ '\(\?([^:]|$)' OR p ~ '\[\[[:.=]' OR p ~ '\\[AZmMyYpPkKxuU<>]' THEN RETURN false; END IF;
  BEGIN
    PERFORM '' ~ ('^(?:' || p || ')$');
  EXCEPTION WHEN OTHERS THEN
    RETURN false;
  END;
  RETURN true;
END;
$$;

CREATE FUNCTION public.registration_pattern_matches(p text, v text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT v ~ ('^(?:' || p || ')$');
$$;

CREATE FUNCTION public.registration_patterns_valid(p text[])
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT COALESCE(cardinality(p), 0) <= 10 AND NOT EXISTS (
    SELECT 1 FROM unnest(p) AS x(v) WHERE v IS NULL OR NOT public.registration_pattern_valid(v));
$$;

-- The form --------------------------------------------------------------------------------------------------------

-- The fields every form carries. Legal name and roll number come from the account's identity, not from the form.
CREATE FUNCTION public.registration_field_keys()
RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT ARRAY['phone', 'residence', 'hostel', 'room', 'positions', 'foot', 'jersey'];
$$;

CREATE FUNCTION public.registration_form_defaults()
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT $json${
    "fields": {
      "phone": {"mode": "required", "label": "Mobile number", "help": "Used only for registration.",
        "pattern": "(\\+91[ -]?)?[6-9][0-9]{9}", "patternMessage": "Enter a 10-digit Indian mobile number"},
      "residence": {"mode": "required", "label": "Residence"},
      "hostel": {"mode": "required", "label": "Hostel", "condition": {"field": "residence", "op": "equals", "value": "hostel"}},
      "room": {"mode": "optional", "label": "Room number", "condition": {"field": "residence", "op": "equals", "value": "hostel"}},
      "positions": {"mode": "optional", "label": "Preferred positions"},
      "foot": {"mode": "optional", "label": "Preferred foot"},
      "jersey": {"mode": "optional", "label": "Preferred jersey number"}
    },
    "questions": []
  }$json$::jsonb;
$$;

CREATE FUNCTION public.registration_text_ok(v jsonb, max_len integer)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT jsonb_typeof(v) = 'string' AND char_length(btrim(v #>> '{}')) BETWEEN 1 AND max_len;
$$;

-- A condition shows a field only when another answer equals a value, or the roll number starts with a prefix.
CREATE FUNCTION public.registration_condition_valid(c jsonb, refs text[])
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT jsonb_typeof(c) = 'object'
    AND c - ARRAY['field', 'op', 'value'] = '{}'::jsonb
    AND jsonb_typeof(c -> 'field') = 'string' AND (c ->> 'field') = ANY (refs || ARRAY['roll_number'])
    AND (c ->> 'op') IN ('equals', 'prefix')
    AND public.registration_text_ok(c -> 'value', 80)
    AND ((c ->> 'field') <> 'roll_number' OR (c ->> 'op') = 'prefix');
$$;

CREATE FUNCTION public.registration_form_valid(p_fields jsonb, p_questions jsonb)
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
      IF v_key NOT IN ('phone', 'room') THEN RETURN false; END IF;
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

-- Tables ----------------------------------------------------------------------------------------------------------

CREATE TABLE public.season_registration_settings (
  season_id uuid PRIMARY KEY REFERENCES public.seasons(id) ON DELETE CASCADE,
  opens_at timestamptz,
  closes_at timestamptz,
  teaming_closes_at timestamptz,
  squad_min integer NOT NULL DEFAULT 7 CONSTRAINT registration_squad_min_range CHECK (squad_min BETWEEN 1 AND 40),
  squad_max integer NOT NULL DEFAULT 12 CONSTRAINT registration_squad_max_range CHECK (squad_max BETWEEN 1 AND 40),
  max_teams integer CONSTRAINT registration_max_teams_range CHECK (max_teams IS NULL OR max_teams BETWEEN 1 AND 200),
  captain_applications boolean NOT NULL DEFAULT false,
  roll_patterns text[] NOT NULL DEFAULT '{}' CONSTRAINT registration_roll_patterns_valid CHECK (public.registration_patterns_valid(roll_patterns)),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  CONSTRAINT registration_window_order CHECK (opens_at IS NULL OR closes_at IS NULL OR closes_at > opens_at),
  CONSTRAINT registration_teaming_order CHECK (teaming_closes_at IS NULL OR closes_at IS NULL OR teaming_closes_at >= closes_at),
  CONSTRAINT registration_squad_order CHECK (squad_min <= squad_max)
);
COMMENT ON TABLE public.season_registration_settings IS 'A season''s registration window, teaming deadline, squad limits and roll-number rules. Dictator-written through save_registration_settings.';

CREATE TABLE public.hostels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  division_id uuid NOT NULL REFERENCES public.divisions(id) ON DELETE RESTRICT,
  name text NOT NULL CONSTRAINT hostels_name_length CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  retired_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX hostels_division_name_key ON public.hostels (division_id, lower(btrim(name)));
COMMENT ON TABLE public.hostels IS 'The hostels a division''s registration offers. A hostel is retired, never deleted, so old applications keep its name.';

CREATE TABLE public.registration_form_drafts (
  season_id uuid PRIMARY KEY REFERENCES public.seasons(id) ON DELETE CASCADE,
  fields jsonb NOT NULL,
  questions jsonb NOT NULL DEFAULT '[]'::jsonb,
  based_on_version integer,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  CONSTRAINT registration_form_drafts_valid CHECK (public.registration_form_valid(fields, questions))
);

CREATE TABLE public.registration_form_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Restrict: a season whose applications used a form keeps it.
  season_id uuid NOT NULL REFERENCES public.seasons(id),
  version integer NOT NULL CONSTRAINT registration_form_versions_number CHECK (version > 0),
  fields jsonb NOT NULL,
  questions jsonb NOT NULL DEFAULT '[]'::jsonb,
  published_at timestamptz NOT NULL DEFAULT now(),
  -- No foreign key: deleting an account must not change a published version.
  published_by uuid,
  CONSTRAINT registration_form_versions_unique UNIQUE (season_id, version),
  CONSTRAINT registration_form_versions_valid CHECK (public.registration_form_valid(fields, questions))
);
COMMENT ON TABLE public.registration_form_versions IS 'Published registration forms. Immutable: a later change is a new version, and every application keeps the version it was answered against.';

CREATE FUNCTION public.registration_form_version_is_immutable()
RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN
  RAISE EXCEPTION 'A published registration form cannot be changed or removed' USING ERRCODE = '42501';
END;
$$;
CREATE TRIGGER registration_form_versions_immutable BEFORE UPDATE OR DELETE ON public.registration_form_versions
  FOR EACH ROW EXECUTE FUNCTION public.registration_form_version_is_immutable();
CREATE TRIGGER registration_form_versions_no_truncate BEFORE TRUNCATE ON public.registration_form_versions
  FOR EACH STATEMENT EXECUTE FUNCTION public.registration_form_version_is_immutable();

CREATE TRIGGER audit_season_registration_settings AFTER INSERT OR UPDATE OR DELETE ON public.season_registration_settings
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('season_id');
CREATE TRIGGER audit_hostels AFTER INSERT OR UPDATE OR DELETE ON public.hostels
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('id');
CREATE TRIGGER audit_registration_form_drafts AFTER INSERT OR UPDATE OR DELETE ON public.registration_form_drafts
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('season_id');
CREATE TRIGGER audit_registration_form_versions AFTER INSERT ON public.registration_form_versions
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('season_id,version');

-- Access ----------------------------------------------------------------------------------------------------------

ALTER TABLE public.season_registration_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hostels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.registration_form_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.registration_form_versions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Dictators read registration settings" ON public.season_registration_settings FOR SELECT TO authenticated USING (public.is_dictator());
CREATE POLICY "Dictators read form drafts" ON public.registration_form_drafts FOR SELECT TO authenticated USING (public.is_dictator());
CREATE POLICY "Dictators read form versions" ON public.registration_form_versions FOR SELECT TO authenticated USING (public.is_dictator());
-- An applicant chooses a hostel by name, so the names of a public division's hostels are public. Anonymous visitors cannot
-- run the role check, so they have their own policy.
CREATE POLICY "Hostels of public divisions" ON public.hostels FOR SELECT TO anon USING (
  EXISTS (SELECT 1 FROM public.divisions d WHERE d.id = division_id AND d.visibility = 'public' AND d.archived_at IS NULL));
CREATE POLICY "Hostels of visible divisions" ON public.hostels FOR SELECT TO authenticated USING (
  public.is_dictator() OR EXISTS (SELECT 1 FROM public.divisions d WHERE d.id = division_id AND d.visibility = 'public' AND d.archived_at IS NULL));

REVOKE ALL ON public.season_registration_settings, public.hostels, public.registration_form_drafts, public.registration_form_versions FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.season_registration_settings, public.hostels, public.registration_form_drafts, public.registration_form_versions
  FROM authenticated, service_role;
GRANT SELECT ON public.season_registration_settings, public.registration_form_drafts, public.registration_form_versions TO authenticated, service_role;
GRANT SELECT ON public.hostels TO anon, authenticated, service_role;

-- Functions -------------------------------------------------------------------------------------------------------

-- Saves a season's registration settings. Only the keys below are accepted; an absent key keeps its stored value, a null
-- date clears it.
CREATE FUNCTION public.save_registration_settings(p_season uuid, p_settings jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_old public.season_registration_settings;
  v_new public.season_registration_settings;
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can change registration settings' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_settings) IS DISTINCT FROM 'object'
    OR p_settings - ARRAY['opens_at', 'closes_at', 'teaming_closes_at', 'squad_min', 'squad_max', 'max_teams', 'captain_applications', 'roll_patterns'] <> '{}'::jsonb THEN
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
  v_new.teaming_closes_at := CASE WHEN p_settings ? 'teaming_closes_at' THEN (p_settings ->> 'teaming_closes_at')::timestamptz ELSE v_old.teaming_closes_at END;
  v_new.squad_min := COALESCE((p_settings ->> 'squad_min')::integer, v_old.squad_min, 7);
  v_new.squad_max := COALESCE((p_settings ->> 'squad_max')::integer, v_old.squad_max, 12);
  v_new.max_teams := CASE WHEN p_settings ? 'max_teams' THEN (p_settings ->> 'max_teams')::integer ELSE v_old.max_teams END;
  v_new.captain_applications := COALESCE((p_settings ->> 'captain_applications')::boolean, v_old.captain_applications, false);
  v_new.roll_patterns := CASE WHEN p_settings ? 'roll_patterns'
    THEN COALESCE(ARRAY(SELECT jsonb_array_elements_text(p_settings -> 'roll_patterns')), '{}') ELSE COALESCE(v_old.roll_patterns, '{}') END;
  INSERT INTO public.season_registration_settings AS s
    (season_id, opens_at, closes_at, teaming_closes_at, squad_min, squad_max, max_teams, captain_applications, roll_patterns, updated_at, updated_by)
  VALUES (p_season, v_new.opens_at, v_new.closes_at, v_new.teaming_closes_at, v_new.squad_min, v_new.squad_max, v_new.max_teams,
    v_new.captain_applications, v_new.roll_patterns, now(), auth.uid())
  ON CONFLICT (season_id) DO UPDATE SET opens_at = EXCLUDED.opens_at, closes_at = EXCLUDED.closes_at,
    teaming_closes_at = EXCLUDED.teaming_closes_at, squad_min = EXCLUDED.squad_min, squad_max = EXCLUDED.squad_max,
    max_teams = EXCLUDED.max_teams, captain_applications = EXCLUDED.captain_applications,
    roll_patterns = EXCLUDED.roll_patterns, updated_at = now(), updated_by = auth.uid();
END;
$$;

-- Where a season's registration stands, for anyone who can see the season and only while it has the registration
-- section on. `phase` is unset (no window), upcoming, open or closed; teaming_open is true between the close and the
-- teaming deadline.
CREATE FUNCTION public.season_registration_window(p_season uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT jsonb_build_object(
    'phase', CASE WHEN r.opens_at IS NULL OR r.closes_at IS NULL THEN 'unset'
                  WHEN now() < r.opens_at THEN 'upcoming'
                  WHEN now() < r.closes_at THEN 'open'
                  ELSE 'closed' END,
    'opens_at', r.opens_at, 'closes_at', r.closes_at, 'teaming_closes_at', r.teaming_closes_at,
    'teaming_open', r.closes_at IS NOT NULL AND now() >= r.closes_at AND (r.teaming_closes_at IS NULL OR now() < r.teaming_closes_at),
    'captain_applications', r.captain_applications, 'squad_min', r.squad_min, 'squad_max', r.squad_max)
  FROM public.seasons s
  JOIN public.divisions d ON d.id = s.division_id AND d.visibility = 'public' AND d.archived_at IS NULL
  LEFT JOIN public.season_registration_settings r ON r.season_id = s.id
  WHERE s.id = p_season AND s.visibility = 'public' AND s.archived_at IS NULL AND (public.section_flags(s) ->> 'registration')::boolean;
$$;

-- A hostel is added, renamed or retired (and brought back) by a dictator. Returns the hostel's id.
CREATE FUNCTION public.save_hostel(p_division uuid, p_id uuid, p_name text, p_retired boolean DEFAULT false)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_id uuid;
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can manage hostels' USING ERRCODE = '42501';
  END IF;
  IF char_length(btrim(COALESCE(p_name, ''))) NOT BETWEEN 1 AND 80 THEN
    RAISE EXCEPTION 'A hostel name is 1 to 80 characters' USING ERRCODE = '22023';
  END IF;
  IF p_id IS NULL THEN
    INSERT INTO public.hostels (division_id, name, retired_at) VALUES (p_division, btrim(p_name), CASE WHEN p_retired THEN now() END)
    RETURNING id INTO v_id;
  ELSE
    UPDATE public.hostels SET name = btrim(p_name),
      retired_at = CASE WHEN p_retired THEN COALESCE(retired_at, now()) END
    WHERE id = p_id AND division_id = p_division RETURNING id INTO v_id;
    IF v_id IS NULL THEN
      RAISE EXCEPTION 'Hostel not found' USING ERRCODE = 'P0002';
    END IF;
  END IF;
  RETURN v_id;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'This division already has a hostel with that name' USING ERRCODE = '23505';
END;
$$;

CREATE FUNCTION public.save_registration_form_draft(p_season uuid, p_fields jsonb, p_questions jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can edit the registration form' USING ERRCODE = '42501';
  END IF;
  IF NOT public.registration_form_valid(p_fields, COALESCE(p_questions, '[]'::jsonb)) THEN
    RAISE EXCEPTION 'The registration form is not valid' USING ERRCODE = '22023';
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

CREATE FUNCTION public.publish_registration_form(p_season uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_draft public.registration_form_drafts;
  v_latest public.registration_form_versions;
  v_version integer;
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can publish the registration form' USING ERRCODE = '42501';
  END IF;
  -- The season lock serialises concurrent saves and publishes.
  PERFORM 1 FROM public.seasons WHERE id = p_season AND archived_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Season not found' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_draft FROM public.registration_form_drafts WHERE season_id = p_season;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Save a form draft before publishing' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_latest FROM public.registration_form_versions WHERE season_id = p_season ORDER BY version DESC LIMIT 1;
  IF FOUND AND v_latest.fields = v_draft.fields AND v_latest.questions = v_draft.questions THEN
    RAISE EXCEPTION 'There is nothing new to publish' USING ERRCODE = '22023';
  END IF;
  v_version := COALESCE(v_latest.version, 0) + 1;
  INSERT INTO public.registration_form_versions (season_id, version, fields, questions, published_by)
  VALUES (p_season, v_version, v_draft.fields, v_draft.questions, auth.uid());
  UPDATE public.registration_form_drafts SET based_on_version = v_version WHERE season_id = p_season;
  RETURN v_version;
END;
$$;

-- Starts a season's draft from another season's latest published form (or its draft when it has none). Returns the
-- version it was copied from, or null for a draft.
CREATE FUNCTION public.copy_registration_form(p_season uuid, p_source uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_fields jsonb;
  v_questions jsonb;
  v_version integer;
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can copy a registration form' USING ERRCODE = '42501';
  END IF;
  SELECT fields, questions, version INTO v_fields, v_questions, v_version
  FROM public.registration_form_versions WHERE season_id = p_source ORDER BY version DESC LIMIT 1;
  IF NOT FOUND THEN
    SELECT fields, questions INTO v_fields, v_questions FROM public.registration_form_drafts WHERE season_id = p_source;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'That season has no registration form to copy' USING ERRCODE = 'P0002';
    END IF;
  END IF;
  PERFORM public.save_registration_form_draft(p_season, v_fields, v_questions);
  RETURN v_version;
END;
$$;

-- The form applicants fill: the latest published version, for a season they can see that has the registration section.
CREATE FUNCTION public.registration_form(p_season uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT jsonb_build_object('id', v.id, 'version', v.version, 'published_at', v.published_at, 'fields', v.fields, 'questions', v.questions)
  FROM public.registration_form_versions v
  JOIN public.seasons s ON s.id = v.season_id AND s.visibility = 'public' AND s.archived_at IS NULL
  JOIN public.divisions d ON d.id = s.division_id AND d.visibility = 'public' AND d.archived_at IS NULL
  WHERE v.season_id = p_season AND (public.section_flags(s) ->> 'registration')::boolean
  ORDER BY v.version DESC
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.save_registration_settings(uuid, jsonb), public.save_hostel(uuid, uuid, text, boolean),
  public.save_registration_form_draft(uuid, jsonb, jsonb), public.publish_registration_form(uuid),
  public.copy_registration_form(uuid, uuid), public.season_registration_window(uuid), public.registration_form(uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_registration_settings(uuid, jsonb), public.save_hostel(uuid, uuid, text, boolean),
  public.save_registration_form_draft(uuid, jsonb, jsonb), public.publish_registration_form(uuid),
  public.copy_registration_form(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.season_registration_window(uuid), public.registration_form(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.registration_pattern_valid(text), public.registration_pattern_matches(text, text),
  public.registration_form_defaults() TO anon, authenticated;
