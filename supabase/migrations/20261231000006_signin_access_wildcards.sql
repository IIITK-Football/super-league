-- Sign-in access domains may use * as a wildcard (owner, 2026-12-13): `*.ac.in` lets in every Indian college address
-- (iiitkottayam.ac.in, iitm.ac.in, cs.iitb.ac.in, ...). A * stands for one or more characters of a domain name, so
-- `*.ac.in` does not match the bare `ac.in`. Rules without a * keep matching the domain exactly. Nothing stored changes.

-- A domain rule: labels of letters, digits and hyphens, where * may stand for part of a name.
CREATE FUNCTION public.signin_access_domain_valid(p_value text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT p_value !~ '\*\*' AND replace(p_value, '*', 'x') ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$';
$$;

-- Does an email's domain match a rule? Every * becomes "one or more domain characters"; everything else is literal.
CREATE FUNCTION public.signin_access_domain_matches(p_rule text, p_domain text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT CASE WHEN position('*' IN p_rule) = 0 THEN p_rule = p_domain
    ELSE p_domain ~ ('^' || replace(regexp_replace(p_rule, '([.\-])', '\\\1', 'g'), '*', '[a-z0-9.-]+') || '$') END;
$$;
REVOKE ALL ON FUNCTION public.signin_access_domain_valid(text), public.signin_access_domain_matches(text, text) FROM PUBLIC, anon, authenticated;

ALTER TABLE public.signin_access_rules DROP CONSTRAINT signin_access_value_form;
ALTER TABLE public.signin_access_rules ADD CONSTRAINT signin_access_value_form CHECK (
  (kind = 'domain' AND public.signin_access_domain_valid(value))
  OR (kind = 'email' AND value ~ '^[^@[:space:]]+@[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$')
);

CREATE OR REPLACE FUNCTION public.signin_access_allows(p_email text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT p_email IS NOT NULL AND lower(btrim(p_email)) ~ '^[^@[:space:]]+@[^@[:space:]]+$' AND EXISTS (
    SELECT 1 FROM public.signin_access_rules r
    WHERE (r.kind = 'email' AND r.value = lower(btrim(p_email)))
       OR (r.kind = 'domain' AND public.signin_access_domain_matches(r.value, substring(lower(btrim(p_email)) FROM '@([^@]+)$')))
  );
$$;

CREATE OR REPLACE FUNCTION public.signin_access_add(p_kind text, p_value text)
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
    IF NOT public.signin_access_domain_valid(v_value) THEN
      RAISE EXCEPTION 'Enter a domain such as college.edu, or a pattern such as *.ac.in' USING ERRCODE = '22023';
    END IF;
  ELSIF v_value !~ '^[^@[:space:]]+@[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' THEN
    RAISE EXCEPTION 'Enter a full email address' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.signin_access_rules (kind, value, created_by) VALUES (p_kind, v_value, auth.uid())
    RETURNING * INTO v_row;
  RETURN v_row;
END;
$$;
