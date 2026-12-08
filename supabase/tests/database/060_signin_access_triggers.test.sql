-- Group: database. Sign-in access is configuration the Auth triggers read: an allowed domain and an allowed single
-- address create accounts, anything else is refused, the default is today's domain, and removing a domain leaves an
-- existing account (its id, its sign-in) alone while refusing the next email change. Rolled back.
BEGIN;
SELECT plan(11);

SELECT is((SELECT array_agg(kind || ':' || value) FROM public.signin_access_rules), ARRAY['domain:iiitkottayam.ac.in'],
  'the default configuration is the college domain alone');

SELECT lives_ok($$INSERT INTO auth.users (id, aud, role, email) VALUES
  ('e6000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'Mixed.Case@IIITKottayam.ac.in')$$,
  'the default domain still signs up, whatever the case');
SELECT throws_ok($$INSERT INTO auth.users (id, aud, role, email) VALUES
  ('e6000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'someone@other.edu')$$,
  'P0001', NULL, 'an unlisted domain is refused');
SELECT throws_ok($$INSERT INTO auth.users (id, aud, role, email) VALUES
  ('e6000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'x@sub.iiitkottayam.ac.in')$$,
  'P0001', NULL, 'a subdomain is not the domain');

INSERT INTO public.signin_access_rules (kind, value) VALUES ('domain', 'other.edu'), ('email', 'guest@elsewhere.org');
SELECT lives_ok($$INSERT INTO auth.users (id, aud, role, email) VALUES
  ('e6000000-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'someone@other.edu')$$,
  'a domain added to the list signs up');
SELECT lives_ok($$INSERT INTO auth.users (id, aud, role, email) VALUES
  ('e6000000-0000-4000-8000-000000000005', 'authenticated', 'authenticated', 'Guest@Elsewhere.org')$$,
  'an allowed single address signs up');
SELECT throws_ok($$INSERT INTO auth.users (id, aud, role, email) VALUES
  ('e6000000-0000-4000-8000-000000000006', 'authenticated', 'authenticated', 'other@elsewhere.org')$$,
  'P0001', NULL, 'another address on the same host is refused');

DELETE FROM public.signin_access_rules WHERE value = 'other.edu';
SELECT is((SELECT email FROM auth.users WHERE id = 'e6000000-0000-4000-8000-000000000004'), 'someone@other.edu',
  'removing the domain leaves the existing account and its id');
SELECT lives_ok($$UPDATE auth.users SET last_sign_in_at = now(), updated_at = now() WHERE id = 'e6000000-0000-4000-8000-000000000004'$$,
  'the grandfathered account still signs in (updates without an email change)');
SELECT throws_ok($$UPDATE auth.users SET email = 'moved@other.edu' WHERE id = 'e6000000-0000-4000-8000-000000000004'$$,
  'P0001', NULL, 'moving it to an address the rules do not allow is refused');
SELECT lives_ok($$UPDATE auth.users SET email = 'moved@iiitkottayam.ac.in' WHERE id = 'e6000000-0000-4000-8000-000000000004'$$,
  'moving it to an allowed address works');

SELECT * FROM finish();
ROLLBACK;
