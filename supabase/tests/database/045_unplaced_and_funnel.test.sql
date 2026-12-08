-- Group: database. Leftover players and the teaming figures (20261211000002): at teaming close nothing is placed; the
-- dictator lists every confirmed registrant without a place with a suggested team (a former team with room first), edits
-- the card by player and places them explicitly; only confirmed registrants are placed this way and only by a dictator;
-- the funnel's placed, unplaced and teams-under-minimum equal the lists; the registration share preview reads the
-- window. Rolled back.
BEGIN;
SELECT plan(22);

INSERT INTO auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
SELECT ('c4500000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'authenticated', 'authenticated',
  'up.' || n || '@iiitkottayam.ac.in', '', now(), now(), now()
FROM generate_series(1, 8) AS n;
-- 1 dictator; 2 captain of Ones; 3 placed on Ones; 4 and 5 unplaced (4 played for the Twos before); 6 in review; 7 withdrawn; 8 a normal user.
INSERT INTO public.user_roles (user_id, role) VALUES ('c4500000-0000-4000-8000-000000000001', 'dictator'), ('c4500000-0000-4000-8000-000000000002', 'captain');
INSERT INTO public.divisions (id, slug, name, visibility) VALUES ('c45a0000-0000-4000-8000-000000000001', 'up-div', 'UP Division', 'public');
INSERT INTO public.seasons (id, division_id, slug, name, status, is_current, visibility) VALUES
  ('c45b0000-0000-4000-8000-000000000000', 'c45a0000-0000-4000-8000-000000000001', 'up-0', 'UP 0', 'completed', false, 'public'),
  ('c45b0000-0000-4000-8000-000000000001', 'c45a0000-0000-4000-8000-000000000001', 'up-1', 'UP 1', 'active', true, 'public');
INSERT INTO public.season_sections (season_id, section_key, enabled) VALUES ('c45b0000-0000-4000-8000-000000000001', 'registration', true);
-- Teaming has closed.
INSERT INTO public.season_registration_settings (season_id, opens_at, closes_at, teaming_closes_at, squad_min, squad_max)
VALUES ('c45b0000-0000-4000-8000-000000000001', now() - interval '5 days', now() - interval '3 days', now() - interval '1 day', 2, 3);
INSERT INTO public.teams (id, name) VALUES
  ('c45c0000-0000-4000-8000-000000000001', 'UP Ones'), ('c45c0000-0000-4000-8000-000000000002', 'UP Twos'), ('c45c0000-0000-4000-8000-000000000003', 'UP Threes');
INSERT INTO public.team_entries (id, team_id, season_id) VALUES
  ('c45d0000-0000-4000-8000-000000000001', 'c45c0000-0000-4000-8000-000000000001', 'c45b0000-0000-4000-8000-000000000001'),
  ('c45d0000-0000-4000-8000-000000000002', 'c45c0000-0000-4000-8000-000000000002', 'c45b0000-0000-4000-8000-000000000001'),
  ('c45d0000-0000-4000-8000-000000000003', 'c45c0000-0000-4000-8000-000000000003', 'c45b0000-0000-4000-8000-000000000001'),
  ('c45d0000-0000-4000-8000-000000000020', 'c45c0000-0000-4000-8000-000000000002', 'c45b0000-0000-4000-8000-000000000000');
INSERT INTO public.captain_assignments (team_entry_id, user_id) VALUES ('c45d0000-0000-4000-8000-000000000001', 'c4500000-0000-4000-8000-000000000002');
INSERT INTO public.players (id, first_name, last_name, user_id)
SELECT ('c4590000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'P' || n, 'Test', ('c4500000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid
FROM generate_series(2, 7) AS n;
INSERT INTO public.player_applications (season_id, user_id, player_id, status, submitted_at, phone)
SELECT 'c45b0000-0000-4000-8000-000000000001', ('c4500000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid,
  ('c4590000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid,
  CASE n WHEN 6 THEN 'review' WHEN 7 THEN 'withdrawn' ELSE 'confirmed' END, now() - interval '4 days', '+919999999999'
FROM generate_series(2, 7) AS n;
INSERT INTO public.roster_memberships (player_id, team_entry_id, season_id, joined_via) VALUES
  ('c4590000-0000-4000-8000-000000000002', 'c45d0000-0000-4000-8000-000000000001', 'c45b0000-0000-4000-8000-000000000001', 'captain'),
  ('c4590000-0000-4000-8000-000000000003', 'c45d0000-0000-4000-8000-000000000001', 'c45b0000-0000-4000-8000-000000000001', 'offer'),
  ('c4590000-0000-4000-8000-000000000004', 'c45d0000-0000-4000-8000-000000000020', 'c45b0000-0000-4000-8000-000000000000', NULL);

CREATE FUNCTION pg_temp.as_user(p_n integer, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', ('c4500000-0000-4000-8000-0000000000' || lpad(p_n::text, 2, '0'))::uuid, 'role', 'authenticated')::text, true);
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
CREATE FUNCTION pg_temp.unplaced() RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.as_user(1, $q$SELECT public.unplaced_players('c45b0000-0000-4000-8000-000000000001')::text$q$)::jsonb;
$$;
CREATE FUNCTION pg_temp.funnel() RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.as_user(1, $q$SELECT public.registration_funnel('c45b0000-0000-4000-8000-000000000001')::text$q$)::jsonb -> 'teaming';
$$;
CREATE FUNCTION pg_temp.listed(p_where text) RETURNS integer LANGUAGE sql AS $$
  SELECT pg_temp.as_user(1, format('SELECT count(*)::text FROM public.registration_applicants WHERE season_id = %L AND %s', 'c45b0000-0000-4000-8000-000000000001', p_where))::integer;
$$;
CREATE FUNCTION pg_temp.place(p_by integer, p_player integer, p_entry integer) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.as_user(p_by, format('SELECT public.place_unplaced_player(%L, %L, NULL, %L)::text',
    ('c4590000-0000-4000-8000-0000000000' || lpad(p_player::text, 2, '0'))::uuid, ('c45d0000-0000-4000-8000-00000000000' || p_entry)::uuid, 'GK'));
$$;

-- Nothing is placed at teaming close; the dictator's list.
SELECT is((SELECT count(*)::int FROM public.roster_memberships WHERE season_id = 'c45b0000-0000-4000-8000-000000000001'), 2, 'nothing was placed automatically');
SELECT is((SELECT string_agg(x ->> 'name', ',' ORDER BY x ->> 'name') FROM jsonb_array_elements(pg_temp.unplaced() -> 'players') x), 'P4 Test,P5 Test',
  'the list holds the confirmed registrants without a place');
SELECT is((SELECT x #>> '{suggested,name}' FROM jsonb_array_elements(pg_temp.unplaced() -> 'players') x WHERE x ->> 'name' = 'P4 Test'), 'UP Twos',
  'the suggestion prefers a former team with room');
SELECT is((SELECT x #>> '{suggested,name}' FROM jsonb_array_elements(pg_temp.unplaced() -> 'players') x WHERE x ->> 'name' = 'P5 Test'), 'UP Threes',
  'otherwise the emptiest team with room');
SELECT is((SELECT x #>> '{history,0,team}' FROM jsonb_array_elements(pg_temp.unplaced() -> 'players') x WHERE x ->> 'name' = 'P4 Test'), 'UP Twos', 'with the player''s career');
SELECT is((SELECT jsonb_array_length(pg_temp.unplaced() -> 'teams')), 3, 'and the teams of the season with their counts');
SELECT throws_ok($$SELECT pg_temp.as_user(2, $q$SELECT public.unplaced_players('c45b0000-0000-4000-8000-000000000001')::text$q$)$$, '42501', NULL,
  'a captain gets no unplaced list');

-- The figures equal the lists.
SELECT is((pg_temp.funnel() ->> 'unplaced')::int, pg_temp.listed($$status = 'confirmed' AND team_entry_id IS NULL$$), 'unplaced equals its list');
SELECT is((pg_temp.funnel() ->> 'unplaced')::int, jsonb_array_length(pg_temp.unplaced() -> 'players'), 'and the unplaced list');
SELECT is((pg_temp.funnel() ->> 'placed')::int, 2, 'placed counts confirmed registrants with a place');
SELECT is((pg_temp.funnel() ->> 'under_min')::int, 2, 'two teams are under the squad minimum');
SELECT is((pg_temp.funnel() ->> 'teams')::int, 3, 'the season has three teams');

-- Editing the card, then placing.
SELECT lives_ok($$SELECT pg_temp.as_user(1, $q$SELECT public.update_player_card('c4590000-0000-4000-8000-000000000005', 'Pat', 'Five', 71,
  '{"playStyle": "Finesse Shot"}')::text$q$)$$, 'a dictator edits an unplaced player''s card');
SELECT is((SELECT first_name || ' ' || overall_rating || ' ' || (attributes ->> 'playStyle') FROM public.players WHERE id = 'c4590000-0000-4000-8000-000000000005'),
  'Pat 71 Finesse Shot', 'the card is saved by player');
SELECT throws_ok($$SELECT pg_temp.as_user(2, $q$SELECT public.update_player_card('c4590000-0000-4000-8000-000000000005', 'X', 'Y', 50, '{}')::text$q$)$$, '42501', NULL,
  'a captain cannot edit the card this way');
SELECT throws_ok($$SELECT pg_temp.place(2, 5, 1)$$, '42501', NULL, 'a captain calling the placement is refused');
SELECT throws_ok($$SELECT pg_temp.place(1, 6, 3)$$, '22023', NULL, 'a registrant in review cannot be placed this way');
SELECT throws_ok($$SELECT pg_temp.place(1, 7, 3)$$, '22023', NULL, 'a withdrawn registrant cannot be placed this way');
SELECT lives_ok($$SELECT pg_temp.place(1, 5, 3)$$, 'the dictator places a leftover player after teaming has closed');
SELECT is((SELECT joined_via || ' ' || position FROM public.roster_memberships WHERE player_id = 'c4590000-0000-4000-8000-000000000005'), 'dictator GK',
  'the place is recorded as the dictator''s, with the position chosen');
SELECT is((pg_temp.funnel() ->> 'unplaced')::int, 1, 'the funnel follows');

-- The registration share preview.
SELECT is(public.registration_share('up-div', 'up-1') - 'closes_at', '{"division": "UP Division", "season": "UP 1", "phase": "closed"}'::jsonb,
  'the share preview reads the registration window');

SELECT * FROM finish();
ROLLBACK;
