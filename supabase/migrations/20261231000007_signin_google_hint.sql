-- Google sign-in's account hint follows Sign-in access (owner, 2026-12-13). Google's hint takes one exact domain, so it is
-- given only when the allowlist is exactly one plain domain (no * pattern, no other domain, no single guest address);
-- otherwise there is none, Google offers every account, and the Auth trigger still refuses an address that is not
-- allowed. Only that one domain, or nothing, is ever revealed: the list itself stays dictator-only.
CREATE FUNCTION public.signin_access_hint()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT CASE WHEN count(*) = 1 AND bool_and(kind = 'domain' AND position('*' IN value) = 0) THEN min(value) END
  FROM public.signin_access_rules;
$$;
REVOKE ALL ON FUNCTION public.signin_access_hint() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.signin_access_hint() TO anon, authenticated;
