-- Dictator-managed sign-in access.
--
-- The college domain was a constant inside the Auth trigger. It is now configuration: allowed email domains and
-- optional individual addresses, kept in one table that nobody reads or writes directly. The Auth triggers read it
-- through a private function; dictators list and change it through SECURITY DEFINER functions that check the role
-- themselves, and every change is written to the audit history.
--
-- The rule applies to new accounts (insert into auth.users) and to email changes only. Taking a domain away never
-- touches an existing account, its id or its sessions. The default configuration is today's domain.

CREATE TABLE public.signin_access_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CONSTRAINT signin_access_kind CHECK (kind IN ('domain', 'email')),
  value text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  CONSTRAINT signin_access_value_form CHECK (
    (kind = 'domain' AND value ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$')
    OR (kind = 'email' AND value ~ '^[^@[:space:]]+@[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$')
  ),
  CONSTRAINT signin_access_value_lower CHECK (value = lower(value)),
  CONSTRAINT signin_access_unique UNIQUE (kind, value)
);
COMMENT ON TABLE public.signin_access_rules IS 'Who may create an account or move one to a new email: whole domains and single addresses. Read only through signin_access_allows / signin_access_list.';

ALTER TABLE public.signin_access_rules ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.signin_access_rules FROM PUBLIC, anon, authenticated, service_role;

INSERT INTO public.signin_access_rules (kind, value) VALUES ('domain', 'iiitkottayam.ac.in');

CREATE TRIGGER audit_signin_access_rules AFTER INSERT OR UPDATE OR DELETE ON public.signin_access_rules
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();

-- Does an email match a rule? Private: the Auth triggers call it; no signed-in or signed-out caller may.
CREATE FUNCTION public.signin_access_allows(p_email text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT p_email IS NOT NULL AND lower(btrim(p_email)) ~ '^[^@[:space:]]+@[^@[:space:]]+$' AND EXISTS (
    SELECT 1 FROM public.signin_access_rules r
    WHERE (r.kind = 'email' AND r.value = lower(btrim(p_email)))
       OR (r.kind = 'domain' AND r.value = substring(lower(btrim(p_email)) FROM '@([^@]+)$'))
  );
$$;
REVOKE ALL ON FUNCTION public.signin_access_allows(text) FROM PUBLIC, anon, authenticated, service_role;

-- The Auth trigger function keeps its name; the constant is gone.
CREATE OR REPLACE FUNCTION public.enforce_college_domain()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
BEGIN
  IF NOT public.signin_access_allows(NEW.email) THEN
    RAISE EXCEPTION 'Access denied: this email address is not allowed to sign up here.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
ALTER FUNCTION public.enforce_college_domain() OWNER TO postgres;

-- Dictator-only reads and writes ------------------------------------------------------------------------------------
CREATE FUNCTION public.signin_access_list()
RETURNS TABLE (id uuid, kind text, value text, created_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can see who may sign in' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT r.id, r.kind, r.value, r.created_at FROM public.signin_access_rules r
    ORDER BY r.kind, r.value;
END;
$$;

CREATE FUNCTION public.signin_access_add(p_kind text, p_value text)
RETURNS public.signin_access_rules LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_value text := lower(btrim(coalesce(p_value, '')));
  v_row public.signin_access_rules;
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can change who may sign in' USING ERRCODE = '42501';
  END IF;
  IF p_kind NOT IN ('domain', 'email') THEN
    RAISE EXCEPTION 'Choose a domain or an email address' USING ERRCODE = '22023';
  END IF;
  IF p_kind = 'domain' THEN
    v_value := regexp_replace(v_value, '^@', '');
    IF v_value !~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' THEN
      RAISE EXCEPTION 'Enter a domain such as college.edu' USING ERRCODE = '22023';
    END IF;
  ELSIF v_value !~ '^[^@[:space:]]+@[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' THEN
    RAISE EXCEPTION 'Enter a full email address' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.signin_access_rules (kind, value, created_by) VALUES (p_kind, v_value, auth.uid())
    RETURNING * INTO v_row;
  RETURN v_row;
END;
$$;

CREATE FUNCTION public.signin_access_remove(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can change who may sign in' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.signin_access_rules WHERE id = p_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'That rule no longer exists' USING ERRCODE = 'P0002';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.signin_access_list(), public.signin_access_add(text, text), public.signin_access_remove(uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.signin_access_list(), public.signin_access_add(text, text), public.signin_access_remove(uuid)
  TO authenticated, service_role;
