-- Group: database. The name of an account comes from the one legacy player waiting for its verified email
-- (20261209000012), so a matched applicant with no sign-up name can save a roll number; two players sharing the
-- email, or an unverified email, give no name. Rolled back.
BEGIN;
SELECT plan(4);

INSERT INTO auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
SELECT ('c3700000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated',
  'an.' || n || '@iiitkottayam.ac.in', '', CASE WHEN n = 3 THEN NULL ELSE now() END, now(), now()
FROM generate_series(1, 3) AS n;
UPDATE public.user_profiles SET real_name = NULL, nickname = NULL WHERE id::text LIKE 'c3700000-%';
INSERT INTO public.players (id, first_name, last_name) VALUES
  ('c3790000-0000-4000-8000-000000000001', 'Lena', 'Legacy'),
  ('c3790000-0000-4000-8000-000000000002', 'Dup', 'One'), ('c3790000-0000-4000-8000-000000000003', 'Dup', 'Two'),
  ('c3790000-0000-4000-8000-000000000004', 'Una', 'Verified');
INSERT INTO public.player_link_keys (player_id, email) VALUES
  ('c3790000-0000-4000-8000-000000000001', 'an.1@iiitkottayam.ac.in'),
  ('c3790000-0000-4000-8000-000000000002', 'an.2@iiitkottayam.ac.in'), ('c3790000-0000-4000-8000-000000000003', 'an.2@iiitkottayam.ac.in'),
  ('c3790000-0000-4000-8000-000000000004', 'an.3@iiitkottayam.ac.in');

CREATE FUNCTION pg_temp.as_user(p_n integer, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', ('c3700000-0000-4000-8000-00000000000' || p_n)::uuid, 'role', 'authenticated')::text, true);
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

SELECT is(public.account_name('c3700000-0000-4000-8000-000000000001'), 'Lena Legacy', 'the one player waiting for the email names the account');
SELECT lives_ok($$SELECT pg_temp.as_user(1, $q$SELECT public.save_my_identity(NULL, '2025an0001')::text$q$)$$, 'so a matched applicant saves a roll number alone');
SELECT is(public.account_name('c3700000-0000-4000-8000-000000000002'), '', 'two players sharing the email give no name');
SELECT is(public.account_name('c3700000-0000-4000-8000-000000000003'), '', 'an unverified email gives no name');

SELECT * FROM finish();
ROLLBACK;
