-- Group: database. The name is never asked (20261209000009): saving a roll number alone takes the name from the linked
-- player or the sign-up real name, an account with no name is told to add one, and a correction can name only the roll
-- number. Rolled back.
BEGIN;
SELECT plan(8);

INSERT INTO auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
SELECT ('c3400000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated',
  (ARRAY['nm.real','nm.player','nm.none'])[n] || '@iiitkottayam.ac.in', '', now(), now(), now()
FROM generate_series(1, 3) AS n;
UPDATE public.user_profiles SET real_name = '  Rhea   Real ' WHERE id = 'c3400000-0000-4000-8000-000000000001';
UPDATE public.user_profiles SET real_name = 'Ignored Name' WHERE id = 'c3400000-0000-4000-8000-000000000002';
UPDATE public.user_profiles SET real_name = NULL, nickname = NULL WHERE id = 'c3400000-0000-4000-8000-000000000003';
INSERT INTO public.players (id, first_name, last_name) VALUES ('c34c0000-0000-4000-8000-000000000001', 'Pia', 'Player');
SET LOCAL session_replication_role = replica; -- the link trigger allows only dictators; this is test setup
UPDATE public.players SET user_id = 'c3400000-0000-4000-8000-000000000002' WHERE id = 'c34c0000-0000-4000-8000-000000000001';
SET LOCAL session_replication_role = origin;

CREATE FUNCTION pg_temp.as_user(p_n integer, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', ('c3400000-0000-4000-8000-00000000000' || p_n)::uuid, 'role', 'authenticated')::text, true);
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

SELECT lives_ok($$SELECT pg_temp.as_user(1, $q$SELECT public.save_my_identity(NULL, '2025nm0001')::text$q$)$$, 'a roll number alone is enough');
SELECT is((SELECT legal_name FROM public.account_private_profiles WHERE user_id = 'c3400000-0000-4000-8000-000000000001'), 'Rhea Real', 'the name comes from the sign-up real name, tidied');
SELECT lives_ok($$SELECT pg_temp.as_user(2, $q$SELECT public.save_my_identity('', '2025nm0002')::text$q$)$$, 'a linked player saves a roll number alone');
SELECT is((SELECT legal_name FROM public.account_private_profiles WHERE user_id = 'c3400000-0000-4000-8000-000000000002'), 'Pia Player', 'the linked player''s name wins');
SELECT throws_ok($$SELECT pg_temp.as_user(3, $q$SELECT public.save_my_identity(NULL, '2025nm0003')::text$q$)$$, '22023', 'Add your name to your profile first', 'an account with no name is told what to do');
SELECT throws_ok($$SELECT pg_temp.as_user(1, $q$SELECT public.save_my_identity('A', '2025nm0001')::text$q$)$$, '22023', 'Enter your full legal name', 'a name still passed is checked as before');
SELECT lives_ok($$SELECT pg_temp.as_user(1, $q$SELECT public.request_identity_change(NULL, '2025nm0101')::text$q$)$$, 'a correction names only the roll number');
SELECT is((SELECT details::text FROM public.application_identity_requests WHERE user_id = 'c3400000-0000-4000-8000-000000000001'),
  '{"legal_name": "Rhea Real", "roll_number": "2025nm0101"}', 'and keeps the name on record');

SELECT * FROM finish();
ROLLBACK;
