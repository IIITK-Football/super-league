-- Group: database. The registration funnel (20261209000010): the roll year, counts by status, hostel and roll year
-- that equal the rows of the view the dictator's lists read, the name and hostel falling back to the account, and
-- access (dictators every row, an applicant their own, a captain nothing, anon refused). Rolled back.
BEGIN;
SELECT plan(20);

INSERT INTO auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
SELECT ('c3500000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated',
  'fn.' || n || '@iiitkottayam.ac.in', '', now(), now(), now()
FROM generate_series(1, 7) AS n;
INSERT INTO public.user_roles (user_id, role) VALUES ('c3500000-0000-4000-8000-000000000001', 'dictator'), ('c3500000-0000-4000-8000-000000000002', 'captain');

INSERT INTO public.divisions (id, slug, name, visibility) VALUES ('c35a0000-0000-4000-8000-000000000001', 'fn-div', 'FN Division', 'public');
INSERT INTO public.seasons (id, division_id, slug, name, is_current, visibility) VALUES
  ('c35b0000-0000-4000-8000-000000000001', 'c35a0000-0000-4000-8000-000000000001', 'fn-1', 'FN 1', true, 'public'),
  ('c35b0000-0000-4000-8000-000000000002', 'c35a0000-0000-4000-8000-000000000001', 'fn-0', 'FN 0', false, 'public');
INSERT INTO public.hostels (id, division_id, name) VALUES
  ('c35e0000-0000-4000-8000-000000000001', 'c35a0000-0000-4000-8000-000000000001', 'Block A'),
  ('c35e0000-0000-4000-8000-000000000002', 'c35a0000-0000-4000-8000-000000000001', 'Block B');
INSERT INTO public.players (id, first_name, last_name, display_name) VALUES ('c3590000-0000-4000-8000-000000000003', 'Pat', 'Player', 'Patty');
-- Account 5's saved hostel belongs to another division, so it is no hostel here.
INSERT INTO public.divisions (id, slug, name, visibility) VALUES ('c35a0000-0000-4000-8000-000000000002', 'fn-other', 'FN Other', 'public');
INSERT INTO public.hostels (id, division_id, name) VALUES ('c35e0000-0000-4000-8000-000000000009', 'c35a0000-0000-4000-8000-000000000002', 'Elsewhere');
INSERT INTO public.account_private_profiles (user_id, legal_name, roll_number, hostel_id)
VALUES ('c3500000-0000-4000-8000-000000000005', 'Ola Other', '2024abc0005', 'c35e0000-0000-4000-8000-000000000009');
-- Account 4 has its hostel and roll number only on its saved profile, not on the application.
INSERT INTO public.account_private_profiles (user_id, legal_name, roll_number, hostel_id)
VALUES ('c3500000-0000-4000-8000-000000000004', 'Sam Saved', '2024abc0004', 'c35e0000-0000-4000-8000-000000000002');

INSERT INTO public.player_applications (season_id, user_id, player_id, status, submitted_at, legal_name, roll_number, hostel_id) VALUES
  ('c35b0000-0000-4000-8000-000000000001', 'c3500000-0000-4000-8000-000000000003', 'c3590000-0000-4000-8000-000000000003', 'confirmed', now(), 'Pat Legal', '2025abc0003', 'c35e0000-0000-4000-8000-000000000001'),
  ('c35b0000-0000-4000-8000-000000000001', 'c3500000-0000-4000-8000-000000000004', NULL, 'review', now(), NULL, NULL, NULL),
  ('c35b0000-0000-4000-8000-000000000001', 'c3500000-0000-4000-8000-000000000005', NULL, 'draft', NULL, NULL, NULL, NULL),
  ('c35b0000-0000-4000-8000-000000000001', 'c3500000-0000-4000-8000-000000000006', NULL, 'withdrawn', now(), 'Wes Withdrawn', '2025abc0006', 'c35e0000-0000-4000-8000-000000000001'),
  ('c35b0000-0000-4000-8000-000000000001', 'c3500000-0000-4000-8000-000000000007', NULL, 'refused', now(), 'Rae Refused', 'x99', NULL),
  -- Another season, never counted.
  ('c35b0000-0000-4000-8000-000000000002', 'c3500000-0000-4000-8000-000000000003', 'c3590000-0000-4000-8000-000000000003', 'confirmed', now(), 'Pat Legal', '2025abc0003', NULL);

CREATE FUNCTION pg_temp.as_user(p_n integer, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', ('c3500000-0000-4000-8000-00000000000' || p_n)::uuid, 'role', 'authenticated')::text, true);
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
CREATE FUNCTION pg_temp.funnel() RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.as_user(1, $q$SELECT public.registration_funnel('c35b0000-0000-4000-8000-000000000001')::text$q$)::jsonb;
$$;
CREATE FUNCTION pg_temp.listed(p_where text) RETURNS integer LANGUAGE sql AS $$
  SELECT pg_temp.as_user(1, format('SELECT count(*)::text FROM public.registration_applicants WHERE season_id = %L AND %s', 'c35b0000-0000-4000-8000-000000000001', p_where))::integer;
$$;

-- The roll year.
SELECT is(public.registration_roll_year('2023bcs0001'), 2023, 'the year a roll number starts with');
SELECT is(public.registration_roll_year('x99'), NULL, 'no year when the roll number starts with none');
SELECT is(public.registration_roll_year(NULL), NULL, 'no year without a roll number');

-- Counts, and each equals the list it opens.
SELECT is((pg_temp.funnel() -> 'statuses' ->> 'started')::int, 5, 'started counts every application of the season, drafts included');
SELECT is((pg_temp.funnel() -> 'statuses' ->> 'started')::int, pg_temp.listed('true'), 'started equals the whole list');
SELECT is((pg_temp.funnel() -> 'statuses' ->> 'confirmed')::int, pg_temp.listed($$status = 'confirmed'$$), 'confirmed equals its list');
SELECT is((pg_temp.funnel() -> 'statuses' ->> 'review')::int, pg_temp.listed($$status = 'review'$$), 'in review equals its list');
SELECT is((pg_temp.funnel() -> 'statuses' ->> 'refused')::int, 1, 'one refused');
SELECT is((pg_temp.funnel() -> 'statuses' ->> 'withdrawn')::int, 1, 'one withdrawn');
SELECT is((SELECT (h ->> 'started')::int FROM jsonb_array_elements(pg_temp.funnel() -> 'hostels') h WHERE h ->> 'name' = 'Block A'),
  pg_temp.listed($$hostel_id = 'c35e0000-0000-4000-8000-000000000001'$$), 'a hostel''s figure equals its list');
SELECT is((SELECT (h ->> 'started')::int FROM jsonb_array_elements(pg_temp.funnel() -> 'hostels') h WHERE h ->> 'name' = 'Block B'), 1,
  'the hostel saved on the account counts when the application has none');
SELECT is((SELECT (y ->> 'started')::int FROM jsonb_array_elements(pg_temp.funnel() -> 'years') y WHERE y -> 'year' = 'null'::jsonb),
  pg_temp.listed('roll_year IS NULL'), 'the unknown year equals its list');
SELECT is((SELECT (y ->> 'confirmed')::int FROM jsonb_array_elements(pg_temp.funnel() -> 'years') y WHERE y ->> 'year' = '2025'), 1, 'confirmed by year');

SELECT is(pg_temp.as_user(1, $q$SELECT coalesce(hostel_id::text, 'none') FROM public.registration_applicants WHERE user_id = 'c3500000-0000-4000-8000-000000000005'$q$), 'none',
  'a saved hostel of another division is no hostel in this season');

-- Names: the player's card name first, then the legal name, then the account's saved name.
SELECT is(pg_temp.as_user(1, $q$SELECT name FROM public.registration_applicants WHERE user_id = 'c3500000-0000-4000-8000-000000000003' AND season_id = 'c35b0000-0000-4000-8000-000000000001'$q$), 'Patty', 'the name on the card');
SELECT is(pg_temp.as_user(1, $q$SELECT name || ' ' || roll_year FROM public.registration_applicants WHERE user_id = 'c3500000-0000-4000-8000-000000000004'$q$), 'Sam Saved 2024', 'the saved identity fills what the application lacks');

-- Access.
SELECT throws_ok($$SELECT pg_temp.as_user(2, $q$SELECT public.registration_funnel('c35b0000-0000-4000-8000-000000000001')::text$q$)$$, '42501', NULL, 'a captain gets no funnel');
SELECT is(pg_temp.as_user(2, $q$SELECT count(*)::text FROM public.registration_applicants$q$), '0', 'a captain sees no applicant');
SELECT is(pg_temp.as_user(6, $q$SELECT count(*)::text FROM public.registration_applicants$q$), '1', 'an applicant sees only their own row');
SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT count(*) FROM public.registration_applicants$$, '42501', NULL, 'anon is refused');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
