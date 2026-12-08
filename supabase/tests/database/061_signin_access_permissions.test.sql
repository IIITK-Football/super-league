-- Group: database. Only a dictator reads or changes the sign-in rules; the table and the matching function are closed
-- to everyone else (a normal account, captain, scorer, editor, signed out, even the server key). Rolled back.
BEGIN;
SELECT plan(16);

INSERT INTO auth.users (id, aud, role, email) VALUES
  ('e6100000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'sa.dictator@iiitkottayam.ac.in'),
  ('e6100000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'sa.captain@iiitkottayam.ac.in'),
  ('e6100000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'sa.scorer@iiitkottayam.ac.in'),
  ('e6100000-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'sa.editor@iiitkottayam.ac.in'),
  ('e6100000-0000-4000-8000-000000000005', 'authenticated', 'authenticated', 'sa.normal@iiitkottayam.ac.in');
INSERT INTO public.user_roles (user_id, role) VALUES
  ('e6100000-0000-4000-8000-000000000001', 'dictator'), ('e6100000-0000-4000-8000-000000000002', 'captain'),
  ('e6100000-0000-4000-8000-000000000003', 'scorer'), ('e6100000-0000-4000-8000-000000000004', 'editor');

CREATE FUNCTION pg_temp.as_user(p_n integer, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  IF p_n IS NULL THEN
    PERFORM set_config('request.jwt.claims', '', true);
    SET LOCAL ROLE anon;
  ELSE
    PERFORM set_config('request.jwt.claim.sub', 'e6100000-0000-4000-8000-00000000000' || p_n, true);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', 'e6100000-0000-4000-8000-00000000000' || p_n, 'role', 'authenticated')::text, true);
    SET LOCAL ROLE authenticated;
  END IF;
  BEGIN
    EXECUTE p_sql;
    v := 'ok';
  EXCEPTION WHEN OTHERS THEN
    v := SQLSTATE;
  END;
  RESET ROLE;
  RETURN v;
END;
$$;

-- 2 captain, 3 scorer, 4 editor, 5 normal, NULL signed out
SELECT is(pg_temp.as_user(2, $$SELECT * FROM public.signin_access_list()$$), '42501', 'a captain cannot read the rules');
SELECT is(pg_temp.as_user(3, $$SELECT * FROM public.signin_access_list()$$), '42501', 'a scorer cannot read the rules');
SELECT is(pg_temp.as_user(4, $$SELECT * FROM public.signin_access_list()$$), '42501', 'an editor cannot read the rules');
SELECT is(pg_temp.as_user(5, $$SELECT * FROM public.signin_access_list()$$), '42501', 'a normal account cannot read the rules');
SELECT is(pg_temp.as_user(NULL, $$SELECT * FROM public.signin_access_list()$$), '42501', 'a signed-out visitor cannot read the rules');
SELECT is(pg_temp.as_user(5, $$SELECT public.signin_access_add('domain', 'x.edu')$$), '42501', 'a normal account cannot add a rule');
SELECT is(pg_temp.as_user(2, $$SELECT public.signin_access_add('domain', 'x.edu')$$), '42501', 'a captain cannot add a rule');
SELECT is(pg_temp.as_user(3, $$SELECT public.signin_access_add('email', 'a@x.edu')$$), '42501', 'a scorer cannot add a rule');
SELECT is(pg_temp.as_user(4, $$SELECT public.signin_access_add('email', 'a@x.edu')$$), '42501', 'an editor cannot add a rule');
SELECT is(pg_temp.as_user(5, $$SELECT public.signin_access_remove((SELECT id FROM public.signin_access_rules LIMIT 1))$$), '42501', 'a normal account cannot remove a rule');
SELECT is(pg_temp.as_user(5, $$SELECT * FROM public.signin_access_rules$$), '42501', 'the table is closed to a signed-in account');
SELECT is(pg_temp.as_user(NULL, $$SELECT public.signin_access_allows('a@iiitkottayam.ac.in')$$), '42501', 'the matching function is closed too');

SELECT is(pg_temp.as_user(1, $$SELECT public.signin_access_add('domain', ' @Other.EDU ')$$), 'ok', 'a dictator adds a domain (case and @ normalised)');
SELECT is((SELECT value FROM public.signin_access_rules WHERE kind = 'domain' AND value LIKE '%other%'), 'other.edu', 'it is stored plainly');
SELECT is(pg_temp.as_user(1, $$SELECT public.signin_access_add('email', 'not an address')$$), '22023', 'a malformed address is refused');
SELECT is(pg_temp.as_user(1, $$SELECT public.signin_access_add('domain', 'other.edu')$$), '23505', 'a duplicate is refused');

SELECT * FROM finish();
ROLLBACK;
