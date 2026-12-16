ALTER TABLE public.signin_access_rules ADD COLUMN restricted boolean NOT NULL DEFAULT false;
ALTER TABLE public.signin_access_rules DROP CONSTRAINT signin_access_unique;
ALTER TABLE public.signin_access_rules ADD CONSTRAINT signin_access_unique UNIQUE (kind, value, restricted);

CREATE FUNCTION public.signin_rule_matches(p_kind text, p_value text, p_email text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT CASE p_kind WHEN 'email' THEN p_value = lower(btrim(p_email))
    WHEN 'domain' THEN public.signin_access_domain_matches(p_value, substring(lower(btrim(p_email)) FROM '@([^@]+)$'))
    ELSE false END;
$$;

CREATE FUNCTION public.signin_email_restricted(p_email text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.signin_access_rules r
    WHERE r.restricted AND public.signin_rule_matches(r.kind, r.value, p_email));
$$;

CREATE OR REPLACE FUNCTION public.signin_access_allows(p_email text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT NOT public.signin_email_restricted(p_email) AND EXISTS (
    SELECT 1 FROM public.signin_access_rules r
    WHERE NOT r.restricted AND public.signin_rule_matches(r.kind, r.value, p_email));
$$;

CREATE OR REPLACE FUNCTION public.signin_access_hint()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT CASE WHEN count(*) = 1 AND bool_and(kind = 'domain' AND position('*' IN value) = 0) THEN min(value) END
  FROM public.signin_access_rules WHERE NOT restricted;
$$;

CREATE FUNCTION public.signin_account_restricted(p_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT coalesce((SELECT public.signin_email_restricted(email) FROM auth.users WHERE id = p_user), false);
$$;

CREATE FUNCTION public.check_signin_restriction()
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF public.signin_account_restricted(auth.uid()) THEN
    RAISE EXCEPTION 'Sign-in restricted for this account.' USING ERRCODE = '42501';
  END IF;
END;
$$;

CREATE FUNCTION public.restrict_signin_token(event jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF public.signin_account_restricted((event->>'user_id')::uuid) THEN
    RETURN jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'Sign-in restricted for this account.'));
  END IF;
  RETURN event;
END;
$$;

CREATE FUNCTION public.signin_access_list(p_restricted boolean)
RETURNS TABLE (id uuid, kind text, value text, created_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can see who may sign in' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT r.id, r.kind, r.value, r.created_at FROM public.signin_access_rules r
    WHERE r.restricted = p_restricted ORDER BY r.kind, r.value;
END;
$$;

CREATE OR REPLACE FUNCTION public.signin_access_list()
RETURNS TABLE (id uuid, kind text, value text, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT * FROM public.signin_access_list(false);
$$;

CREATE FUNCTION public.signin_restriction_impact(p_kind text, p_value text)
RETURNS integer LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can manage sign-in restrictions' USING ERRCODE = '42501';
  END IF;
  RETURN (SELECT count(*) FROM auth.users u
    WHERE public.signin_rule_matches(p_kind, ltrim(lower(btrim(p_value)), '@'), u.email)
      AND NOT public.signin_email_restricted(u.email));
END;
$$;

CREATE FUNCTION public.signin_restriction_add(p_kind text, p_value text)
RETURNS public.signin_access_rules LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_row public.signin_access_rules;
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can manage sign-in restrictions' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(221042, 19);
  PERFORM public.check_signin_restriction();
  INSERT INTO public.signin_access_rules (kind, value, restricted, created_by)
    VALUES (p_kind, CASE WHEN p_kind = 'domain' THEN ltrim(lower(btrim(p_value)), '@') ELSE lower(btrim(p_value)) END, true, auth.uid())
    RETURNING * INTO v_row;
  IF NOT EXISTS (
    SELECT 1 FROM public.user_roles ur JOIN auth.users u ON u.id = ur.user_id
    WHERE ur.role = 'dictator' AND u.email_confirmed_at IS NOT NULL AND NOT public.signin_email_restricted(u.email)
  ) THEN
    RAISE EXCEPTION 'Keep at least one Dictator able to sign in.' USING ERRCODE = '22023';
  END IF;
  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.signin_rule_matches(text, text, text), public.signin_email_restricted(text),
  public.signin_account_restricted(uuid), public.check_signin_restriction(), public.restrict_signin_token(jsonb),
  public.signin_access_list(boolean), public.signin_restriction_impact(text, text), public.signin_restriction_add(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_signin_restriction() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.restrict_signin_token(jsonb) TO supabase_auth_admin;
GRANT EXECUTE ON FUNCTION public.signin_access_list(boolean), public.signin_restriction_impact(text, text),
  public.signin_restriction_add(text, text) TO authenticated;

ALTER ROLE authenticator SET pgrst.db_pre_request = 'public.check_signin_restriction';
NOTIFY pgrst, 'reload config';
