-- Group: database. Google's sign-in hint follows Sign-in access (20261231000007): one plain domain is the hint; a *
-- pattern, a second domain or a guest address means no hint; a visitor can read the hint but still not the list.
-- Rolled back.
BEGIN;
SELECT plan(6);

CREATE FUNCTION pg_temp.as_anon(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  EXECUTE 'SET LOCAL ROLE anon';
  EXECUTE p_sql INTO v;
  RESET ROLE;
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RAISE;
END;
$$;

DELETE FROM public.signin_access_rules;
INSERT INTO public.signin_access_rules (kind, value) VALUES ('domain', 'iiitkottayam.ac.in');
SELECT is(pg_temp.as_anon('SELECT public.signin_access_hint()'), 'iiitkottayam.ac.in', 'one plain domain is the hint, readable by a visitor');

INSERT INTO public.signin_access_rules (kind, value) VALUES ('domain', '*.ac.in');
SELECT is(public.signin_access_hint(), NULL, 'a * pattern means no hint');
DELETE FROM public.signin_access_rules WHERE value = '*.ac.in';

INSERT INTO public.signin_access_rules (kind, value) VALUES ('domain', 'other.edu');
SELECT is(public.signin_access_hint(), NULL, 'two domains mean no hint');
DELETE FROM public.signin_access_rules WHERE value = 'other.edu';

INSERT INTO public.signin_access_rules (kind, value) VALUES ('email', 'guest@elsewhere.org');
SELECT is(public.signin_access_hint(), NULL, 'a guest address means no hint, so the guest''s Google account is offered');
DELETE FROM public.signin_access_rules WHERE kind = 'email';

SELECT is(public.signin_access_hint(), 'iiitkottayam.ac.in', 'back to one domain, the hint returns');
SELECT throws_ok($$SELECT pg_temp.as_anon('SELECT count(*)::text FROM public.signin_access_list()')$$, '42501', NULL, 'a visitor still cannot read the list');

SELECT * FROM finish();
ROLLBACK;
