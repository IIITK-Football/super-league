-- Group: database. The account remembers the person (20261209000003): identity and contact are saved when entered, identity
-- locks at the first accepted registration, contact stays editable, later registrations reuse both, and the public headcount
-- is a number only. Rolled back.
BEGIN;
SELECT plan(23);

INSERT INTO auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
SELECT ('c3200000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated',
  (ARRAY['ad.boss','ad.ann','ad.ben','ad.cy'])[n] || '@iiitkottayam.ac.in', '', CASE WHEN n = 4 THEN NULL ELSE now() END, now(), now()
FROM generate_series(1, 4) AS n;
INSERT INTO public.user_roles (user_id, role) VALUES ('c3200000-0000-4000-8000-000000000001', 'dictator');
INSERT INTO public.divisions (id, slug, name, visibility) VALUES ('c32a0000-0000-4000-8000-000000000001', 'ad-div', 'AD Division', 'public');
INSERT INTO public.seasons (id, division_id, slug, name, is_current, visibility) VALUES
  ('c32b0000-0000-4000-8000-000000000001', 'c32a0000-0000-4000-8000-000000000001', 'ad-1', 'AD 1', false, 'public'),
  ('c32b0000-0000-4000-8000-000000000002', 'c32a0000-0000-4000-8000-000000000001', 'ad-2', 'AD 2', true, 'public');
INSERT INTO public.season_sections (season_id, section_key, enabled) VALUES
  ('c32b0000-0000-4000-8000-000000000001', 'registration', true), ('c32b0000-0000-4000-8000-000000000002', 'registration', true);
INSERT INTO public.hostels (id, division_id, name) VALUES ('c32e0000-0000-4000-8000-000000000001', 'c32a0000-0000-4000-8000-000000000001', 'Block A');
INSERT INTO public.season_registration_settings (season_id, opens_at, closes_at) VALUES
  ('c32b0000-0000-4000-8000-000000000001', now() - interval '1 day', now() + interval '1 day'),
  ('c32b0000-0000-4000-8000-000000000002', now() - interval '1 day', now() + interval '1 day');
INSERT INTO public.registration_form_versions (id, season_id, version, fields, questions) VALUES
  ('c32f0000-0000-4000-8000-000000000001', 'c32b0000-0000-4000-8000-000000000001', 1, (public.registration_form_defaults() -> 'fields') || '{"positions": {"mode": "optional", "label": "Preferred positions"}, "foot": {"mode": "optional", "label": "Preferred foot"}, "jersey": {"mode": "optional", "label": "Preferred jersey number"}}'::jsonb, '[]'),
  ('c32f0000-0000-4000-8000-000000000002', 'c32b0000-0000-4000-8000-000000000002', 1, (public.registration_form_defaults() -> 'fields') || '{"positions": {"mode": "optional", "label": "Preferred positions"}, "foot": {"mode": "optional", "label": "Preferred foot"}, "jersey": {"mode": "optional", "label": "Preferred jersey number"}}'::jsonb, '[]');

CREATE FUNCTION pg_temp.as_user(p_n integer, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', ('c3200000-0000-4000-8000-00000000000' || p_n)::uuid, 'role', 'authenticated')::text, true);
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
CREATE FUNCTION pg_temp.sign(p_n integer, p_season text, p_answers text) RETURNS text LANGUAGE sql AS $$
  -- The FUT answers and a complete card are always required (20261231000006).
  SELECT pg_temp.as_user(p_n, format('SELECT public.submit_registration(%L, %L::jsonb, %L::jsonb, NULL, %L::jsonb)::text', p_season, '{}',
    p_answers::jsonb || '{"foot": "right", "positions": ["CM"], "jersey": 8}', '{"rating": 70, "style": "Acrobatic", "stats": {"Pace": 70, "Shooting": 70, "Passing": 70, "Dribbling": 70, "Defending": 70, "Physicality": 70}}'::jsonb
      || jsonb_build_object('portrait', 'https://media.example.org/players/pending/c3200000-0000-4000-8000-00000000000' || p_n || '.png')));
$$;

SELECT throws_ok($$SELECT pg_temp.as_user(2, $q$SELECT public.save_my_contact('9876543210', NULL)::text$q$)$$, 'P0002', 'Save your name and roll number first', 'contact needs an identity first');
SELECT throws_ok($$SELECT pg_temp.as_user(4, $q$SELECT public.save_my_identity('Cy Unverified', '2025ad0004')::text$q$)$$, '22023', 'Verify your email address first', 'an unverified account saves nothing');
SELECT throws_ok($$SELECT pg_temp.as_user(2, $q$SELECT public.save_my_identity('A', '2025ad0001')::text$q$)$$, '22023', 'Enter your full legal name', 'a name is checked');
SELECT lives_ok($$SELECT pg_temp.as_user(2, $q$SELECT public.save_my_identity('  Ann   Archer ', '2025AD0001')::text$q$)$$, 'identity is saved as soon as it is entered');
SELECT is((SELECT legal_name || '|' || roll_number FROM public.account_private_profiles WHERE user_id = 'c3200000-0000-4000-8000-000000000002'), 'Ann Archer|2025ad0001', 'tidied and normalised');
SELECT lives_ok($$SELECT pg_temp.as_user(2, $q$SELECT public.save_my_identity('Ann Archer', '2025ad0099')::text$q$)$$, 'and can be changed until the first registration');
SELECT lives_ok($$SELECT pg_temp.as_user(2, $q$SELECT public.save_my_contact('98765 43210', 'c32e0000-0000-4000-8000-000000000001')::text$q$)$$, 'contact is saved on its own');
SELECT is((SELECT phone FROM public.account_private_profiles WHERE user_id = 'c3200000-0000-4000-8000-000000000002'), '+919876543210', 'as E.164, trimmed');
SELECT throws_ok($$SELECT pg_temp.as_user(2, $q$SELECT public.save_my_contact('12', NULL)::text$q$)$$, '22023', 'Enter a valid mobile number', 'a bad number is refused');
SELECT lives_ok($$SELECT pg_temp.as_user(2, $q$SELECT public.save_my_contact('9876543210', NULL)::text$q$)$$, 'contact can be cleared');
SELECT is((SELECT hostel_id::text FROM public.account_private_profiles WHERE user_id = 'c3200000-0000-4000-8000-000000000002'), NULL, 'hostel and room go with it');

-- The first accepted registration locks the identity; contact stays editable.
SELECT is((pg_temp.sign(2, 'c32b0000-0000-4000-8000-000000000001', '{"phone":"9876543210","hostel":"c32e0000-0000-4000-8000-000000000001"}'))::jsonb ->> 'status', 'confirmed', 'registering reuses the saved identity');
SELECT isnt((SELECT locked_at FROM public.account_private_profiles WHERE user_id = 'c3200000-0000-4000-8000-000000000002')::text, NULL, 'and locks it');
SELECT throws_ok($$SELECT pg_temp.as_user(2, $q$SELECT public.save_my_identity('Ann Other', '2025ad0555')::text$q$)$$, '22023', NULL, 'a locked identity is not self-service');
SELECT lives_ok($$SELECT pg_temp.as_user(2, $q$SELECT public.save_my_contact('9123456789', NULL)::text$q$)$$, 'contact still is');
SELECT is((pg_temp.sign(2, 'c32b0000-0000-4000-8000-000000000002', '{"phone":"9123456789","hostel":"c32e0000-0000-4000-8000-000000000001"}'))::jsonb ->> 'status', 'confirmed', 'the next season needs no identity again');
SELECT is((SELECT count(*) FROM public.players WHERE user_id = 'c3200000-0000-4000-8000-000000000002'), 1::bigint, 'and no second player');

-- Roll numbers: a saved profile does not hide a conflict.
SELECT lives_ok($$SELECT pg_temp.as_user(3, $q$SELECT public.save_my_identity('Ben Copy', '2025ad0099')::text$q$)$$, 'a second account can type the same roll number');
SELECT is((pg_temp.sign(3, 'c32b0000-0000-4000-8000-000000000001', '{"phone":"9876543210","hostel":"c32e0000-0000-4000-8000-000000000001"}'))::jsonb ->> 'status', 'review', 'but the registration waits for a dictator');

-- Privacy and the headcount.
SELECT is(pg_temp.as_user(3, 'SELECT count(*) FROM public.account_private_profiles'), '1', 'a player sees only their own details');
SET LOCAL ROLE anon;
SELECT is(public.registration_headcount('c32b0000-0000-4000-8000-000000000001'), 2, 'anyone sees how many have registered');
SELECT throws_ok($$SELECT count(*) FROM public.account_private_profiles$$, '42501', NULL, 'and nothing else');
RESET ROLE;
SELECT is(public.registration_headcount('c32b0000-0000-4000-8000-000000000002'), 1, 'counted per season');

SELECT * FROM finish();
ROLLBACK;
