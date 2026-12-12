-- Group: database. Sign-in access wildcards (20261231000006): a domain rule such as *.ac.in lets in every address whose
-- domain ends in .ac.in (any college, any subdomain) but not the bare ac.in or a look-alike; an exact rule stays exact;
-- a dictator can add a pattern and a malformed one is refused. Rolled back.
BEGIN;
SELECT plan(9);

INSERT INTO auth.users (id, aud, role, email, email_confirmed_at) VALUES ('e1020000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'boss@iiitkottayam.ac.in', now());
INSERT INTO public.user_roles (user_id, role) VALUES ('e1020000-0000-4000-8000-000000000001', 'dictator');
CREATE FUNCTION pg_temp.as_boss(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', 'e1020000-0000-4000-8000-000000000001', 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  EXECUTE p_sql INTO v;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  RAISE;
END;
$$;

SELECT throws_ok($$INSERT INTO auth.users (id, aud, role, email) VALUES ('e1020000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'a@iitm.ac.in')$$,
  'P0001', NULL, 'another college is refused before the pattern');
SELECT lives_ok($$SELECT pg_temp.as_boss('SELECT (public.signin_access_add(''domain'', ''*.ac.in'')).value')$$, 'a dictator adds *.ac.in');
SELECT throws_ok($$SELECT pg_temp.as_boss('SELECT (public.signin_access_add(''domain'', ''**.in'')).value')$$, '22023',
  'Enter a domain such as college.edu, or a pattern such as *.ac.in', 'a malformed pattern is refused');

SELECT lives_ok($$INSERT INTO auth.users (id, aud, role, email) VALUES ('e1020000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'a@iitm.ac.in')$$,
  'any college on .ac.in signs up');
SELECT lives_ok($$INSERT INTO auth.users (id, aud, role, email) VALUES ('e1020000-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'B@CS.IITB.AC.IN')$$,
  'a department subdomain too, whatever the case');
SELECT throws_ok($$INSERT INTO auth.users (id, aud, role, email) VALUES ('e1020000-0000-4000-8000-000000000005', 'authenticated', 'authenticated', 'c@ac.in')$$,
  'P0001', NULL, 'the bare ac.in is not matched');
SELECT throws_ok($$INSERT INTO auth.users (id, aud, role, email) VALUES ('e1020000-0000-4000-8000-000000000006', 'authenticated', 'authenticated', 'd@college.ac.in.example.com')$$,
  'P0001', NULL, 'a look-alike that only contains .ac.in is refused');
SELECT throws_ok($$INSERT INTO auth.users (id, aud, role, email) VALUES ('e1020000-0000-4000-8000-000000000007', 'authenticated', 'authenticated', 'e@gmail.com')$$,
  'P0001', NULL, 'other domains stay refused');
SELECT ok(NOT public.signin_access_domain_matches('a.b', 'axb'), 'a dot in a rule is a dot, not any character');

SELECT * FROM finish();
ROLLBACK;
