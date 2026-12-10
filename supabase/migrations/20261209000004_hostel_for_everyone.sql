-- Everyone who plays lives in a hostel (owner, 2026-12-03): there is no residence question. A new form asks for the hostel and
-- room directly, and the account's contact details are phone, hostel and room. The residence field stays a dictator option
-- (hidden by default) so no stored answer is lost.

CREATE OR REPLACE FUNCTION public.registration_form_defaults()
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT $json${
    "fields": {
      "phone": {"mode": "required", "label": "Mobile number", "help": "Used only for registration.",
        "pattern": "(\\+91[ -]?)?[6-9][0-9]{9}", "patternMessage": "Enter a 10-digit Indian mobile number"},
      "residence": {"mode": "hidden", "label": "Residence"},
      "hostel": {"mode": "required", "label": "Hostel"},
      "room": {"mode": "optional", "label": "Room number"},
      "positions": {"mode": "optional", "label": "Preferred positions"},
      "foot": {"mode": "optional", "label": "Preferred foot"},
      "jersey": {"mode": "optional", "label": "Preferred jersey number"}
    },
    "questions": []
  }$json$::jsonb;
$$;

DROP FUNCTION public.save_my_contact(text, text, uuid, text);
CREATE FUNCTION public.save_my_contact(p_phone text, p_hostel uuid, p_room text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_user uuid := auth.uid();
  v_phone text := NULLIF(regexp_replace(btrim(COALESCE(p_phone, '')), '[ -]', '', 'g'), '');
  v_room text := NULLIF(btrim(COALESCE(p_room, '')), '');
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
  IF v_room IS NOT NULL AND char_length(v_room) > 20 THEN RAISE EXCEPTION 'Room number is too long' USING ERRCODE = '22023'; END IF;
  UPDATE public.account_private_profiles SET phone = v_phone, hostel_id = p_hostel, room = v_room, updated_at = now() WHERE user_id = v_user;
END;
$$;
REVOKE ALL ON FUNCTION public.save_my_contact(text, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_my_contact(text, uuid, text) TO authenticated;
