-- Positions, preferred foot and jersey number are FUT details and are always required (owner, 2026-12-03): new forms
-- ask for them, and a dictator cannot make them optional or hidden. Forms already saved keep what they had.

CREATE OR REPLACE FUNCTION public.registration_form_defaults()
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT $json${
    "fields": {
      "phone": {"mode": "required", "label": "Mobile number", "help": "Used only for registration.",
        "pattern": "(\\+91[ -]?)?[6-9][0-9]{9}", "patternMessage": "Enter a 10-digit Indian mobile number"},
      "residence": {"mode": "hidden", "label": "Residence"},
      "hostel": {"mode": "required", "label": "Hostel"},
      "positions": {"mode": "required", "label": "Preferred positions"},
      "foot": {"mode": "required", "label": "Preferred foot"},
      "jersey": {"mode": "required", "label": "Preferred jersey number"}
    },
    "questions": []
  }$json$::jsonb;
$$;




CREATE OR REPLACE FUNCTION public.save_registration_form_draft(p_season uuid, p_fields jsonb, p_questions jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can edit the registration form' USING ERRCODE = '42501';
  END IF;
  IF NOT public.registration_form_valid(p_fields, COALESCE(p_questions, '[]'::jsonb)) THEN
    RAISE EXCEPTION 'The registration form is not valid' USING ERRCODE = '22023';
  END IF;
  -- The FUT details are never optional (owner, 2026-12-03).
  IF COALESCE(p_fields #>> '{positions,mode}', '') <> 'required' OR COALESCE(p_fields #>> '{foot,mode}', '') <> 'required'
    OR COALESCE(p_fields #>> '{jersey,mode}', '') <> 'required' THEN
    RAISE EXCEPTION 'Positions, preferred foot and jersey number are always required' USING ERRCODE = '22023';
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
