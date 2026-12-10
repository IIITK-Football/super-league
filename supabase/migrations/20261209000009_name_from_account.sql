-- Registration, part 10: the name is never asked (owner, 2026-12-03).
--   The account already has a name: the linked player's, the real name given at sign-up, or its sign-in provider's.
--   Only an account with none is asked for one. save_my_identity and
--   request_identity_change now take the roll number alone and keep the stored legal name filled from the account, so
--   applications and new players still carry a name. Their signatures are unchanged; a name still passed is used as
--   before. Nothing is dropped and no stored row changes.

-- The account's own name: its linked player, else the sign-up real name, else the name its sign-in provider gave, else
-- its nickname. Empty when the account has none; the page then asks for one, once.
CREATE FUNCTION public.account_name(p_user uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT regexp_replace(btrim(COALESCE(
    (SELECT NULLIF(btrim(concat_ws(' ', p.first_name, p.last_name)), '') FROM public.players p WHERE p.user_id = p_user LIMIT 1),
    (SELECT NULLIF(btrim(u.real_name), '') FROM public.user_profiles u WHERE u.id = p_user),
    (SELECT NULLIF(btrim(COALESCE(a.raw_user_meta_data ->> 'full_name', a.raw_user_meta_data ->> 'name')), '') FROM auth.users a WHERE a.id = p_user),
    (SELECT NULLIF(btrim(u.nickname), '') FROM public.user_profiles u WHERE u.id = p_user),
    '')), '\s+', ' ', 'g');
$$;
REVOKE ALL ON FUNCTION public.account_name(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.save_my_identity(p_legal_name text, p_roll_number text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_user uuid := auth.uid();
  v_legal text := regexp_replace(btrim(COALESCE(p_legal_name, '')), '\s+', ' ', 'g');
  v_roll text := lower(btrim(COALESCE(p_roll_number, '')));
  v_locked timestamptz;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = v_user AND email_confirmed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Verify your email address first' USING ERRCODE = '22023';
  END IF;
  IF v_legal = '' THEN
    v_legal := public.account_name(v_user);
    IF char_length(v_legal) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'Add your name to your profile first' USING ERRCODE = '22023'; END IF;
  END IF;
  IF char_length(v_legal) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'Enter your full legal name' USING ERRCODE = '22023'; END IF;
  IF v_roll !~ '^[a-z0-9]{3,30}$' THEN RAISE EXCEPTION 'Enter your roll number, letters and digits only' USING ERRCODE = '22023'; END IF;
  SELECT locked_at INTO v_locked FROM public.account_private_profiles WHERE user_id = v_user;
  IF v_locked IS NOT NULL THEN
    RAISE EXCEPTION 'Your roll number is on record. Ask the organisers for a correction' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.account_private_profiles (user_id, legal_name, roll_number) VALUES (v_user, v_legal, v_roll)
  ON CONFLICT (user_id) DO UPDATE SET legal_name = EXCLUDED.legal_name, roll_number = EXCLUDED.roll_number, updated_at = now();
END;
$$;

-- A request to correct the roll number. Eligibility keeps using the stored value until a dictator approves.
CREATE OR REPLACE FUNCTION public.request_identity_change(p_legal_name text, p_roll_number text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_user uuid := auth.uid();
  v_legal text := regexp_replace(btrim(COALESCE(p_legal_name, '')), '\s+', ' ', 'g');
  v_roll text := lower(btrim(COALESCE(p_roll_number, '')));
  v_id uuid;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  IF v_legal = '' THEN SELECT legal_name INTO v_legal FROM public.account_private_profiles WHERE user_id = v_user; END IF;
  IF v_legal IS NULL THEN
    RAISE EXCEPTION 'You have no saved identity to correct' USING ERRCODE = 'P0002';
  END IF;
  IF char_length(v_legal) NOT BETWEEN 2 AND 120 OR v_roll !~ '^[a-z0-9]{3,30}$' THEN
    RAISE EXCEPTION 'Enter a roll number of letters and digits' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.application_identity_requests (user_id, kind, details)
  VALUES (v_user, 'correction', jsonb_build_object('legal_name', v_legal, 'roll_number', v_roll))
  ON CONFLICT (user_id, kind) WHERE status = 'open' DO UPDATE SET details = EXCLUDED.details
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;
