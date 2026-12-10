-- A player has one preferred position, from the EA FC positions (owner, 2026-12-03). Applications already stored keep what they hold.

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
      IF jsonb_typeof(v_answers -> 'positions') <> 'array' OR jsonb_array_length(v_answers -> 'positions') <> 1
        OR (v_answers -> 'positions' ->> 0) NOT IN ('GK', 'CB', 'LB', 'RB', 'LWB', 'RWB', 'CDM', 'CM', 'CAM', 'LM', 'RM', 'LW', 'RW', 'CF', 'ST') THEN
        RAISE EXCEPTION 'Choose one preferred position' USING ERRCODE = '22023';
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
