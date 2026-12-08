-- Group: database. The squad maximum and the views around it (20261211000001): accepts stop at the squad maximum with
-- the reason, an invite to a full squad is refused, a dictator's placement is not bound by it; the player's offers page,
-- the account badge and the captain's squad board report the same facts; pending offers expire with the window.
-- (Concurrent accepts are raced through the API in the rosters group.) Rolled back.
BEGIN;
SELECT plan(18);

INSERT INTO auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
SELECT ('c4200000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'authenticated', 'authenticated',
  'sl.' || n || '@iiitkottayam.ac.in', '', now(), now(), now()
FROM generate_series(1, 8) AS n;
-- 1 dictator; 2 captain of Ones (and on its roster); 3-8 confirmed players.
INSERT INTO public.user_roles (user_id, role) VALUES ('c4200000-0000-4000-8000-000000000001', 'dictator'), ('c4200000-0000-4000-8000-000000000002', 'captain');
INSERT INTO public.divisions (id, slug, name, visibility) VALUES ('c42a0000-0000-4000-8000-000000000001', 'sl-div', 'SL Division', 'public');
INSERT INTO public.seasons (id, division_id, slug, name, status, is_current, visibility) VALUES
  ('c42b0000-0000-4000-8000-000000000001', 'c42a0000-0000-4000-8000-000000000001', 'sl-1', 'SL 1', 'registration', true, 'public');
INSERT INTO public.season_registration_settings (season_id, opens_at, closes_at, teaming_closes_at, squad_min, squad_max)
VALUES ('c42b0000-0000-4000-8000-000000000001', now() - interval '3 days', now() - interval '1 day', now() + interval '1 day', 2, 3);
INSERT INTO public.teams (id, name, short_name) VALUES
  ('c42c0000-0000-4000-8000-000000000001', 'SL Ones', 'ONE'), ('c42c0000-0000-4000-8000-000000000002', 'SL Twos', 'TWO');
INSERT INTO public.team_entries (id, team_id, season_id) VALUES
  ('c42d0000-0000-4000-8000-000000000001', 'c42c0000-0000-4000-8000-000000000001', 'c42b0000-0000-4000-8000-000000000001'),
  ('c42d0000-0000-4000-8000-000000000002', 'c42c0000-0000-4000-8000-000000000002', 'c42b0000-0000-4000-8000-000000000001');
INSERT INTO public.captain_assignments (team_entry_id, user_id) VALUES ('c42d0000-0000-4000-8000-000000000001', 'c4200000-0000-4000-8000-000000000002');
INSERT INTO public.players (id, first_name, last_name, user_id)
SELECT ('c4290000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'P' || n, 'Test', ('c4200000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid
FROM generate_series(2, 8) AS n;
INSERT INTO public.player_applications (season_id, user_id, player_id, status, submitted_at, jersey)
SELECT 'c42b0000-0000-4000-8000-000000000001', ('c4200000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid,
  ('c4290000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'confirmed', now() - interval '2 days', 7
FROM generate_series(2, 8) AS n;
-- The captain is already on the roster (one of three places).
INSERT INTO public.roster_memberships (player_id, team_entry_id, season_id, joined_via, jersey_number)
VALUES ('c4290000-0000-4000-8000-000000000002', 'c42d0000-0000-4000-8000-000000000001', 'c42b0000-0000-4000-8000-000000000001', 'captain', 1);

CREATE FUNCTION pg_temp.as_user(p_n integer, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', ('c4200000-0000-4000-8000-0000000000' || lpad(p_n::text, 2, '0'))::uuid, 'role', 'authenticated')::text, true);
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
CREATE FUNCTION pg_temp.p(n integer) RETURNS uuid LANGUAGE sql AS $$ SELECT ('c4290000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
CREATE FUNCTION pg_temp.invite(p_player integer) RETURNS uuid LANGUAGE sql AS $$
  SELECT pg_temp.as_user(2, format('SELECT public.invite_player(%L, %L)::text', 'c42d0000-0000-4000-8000-000000000001', pg_temp.p(p_player)))::uuid;
$$;
CREATE FUNCTION pg_temp.accept(p_player integer) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.as_user(p_player, format('SELECT public.respond_offer(%L, %L)::text',
    (SELECT id FROM public.team_offers WHERE player_id = pg_temp.p(p_player) AND status = 'pending'), 'accept'));
$$;
CREATE FUNCTION pg_temp.count_on(p_entry text) RETURNS integer LANGUAGE sql AS $$
  SELECT count(*)::int FROM public.roster_memberships WHERE team_entry_id = p_entry::uuid;
$$;

SELECT pg_temp.invite(3);
SELECT pg_temp.invite(4);
SELECT pg_temp.invite(5);
SELECT is((pg_temp.as_user(3, 'SELECT public.my_offer_count()::text'))::int, 1, 'the badge counts a pending invite');
SELECT is((pg_temp.as_user(3, $q$SELECT public.my_team_offers('c42b0000-0000-4000-8000-000000000001')::text$q$))::jsonb #>> '{offers,0,team}', 'SL Ones',
  'the player sees the invite with the team');
SELECT lives_ok($$SELECT pg_temp.accept(3)$$, 'the second place is taken');
SELECT is((SELECT jersey_number FROM public.roster_memberships WHERE player_id = pg_temp.p(3)), 7, 'the preferred number is used while free');
SELECT lives_ok($$SELECT pg_temp.accept(4)$$, 'the third and last place is taken');
SELECT is((SELECT jersey_number FROM public.roster_memberships WHERE player_id = pg_temp.p(4)), NULL, 'a taken number is left for the captain to set');
SELECT throws_ok($$SELECT pg_temp.accept(5)$$, '22023', 'The squad is full (3 players)', 'an accept over the squad maximum is refused with the reason');
SELECT is(pg_temp.count_on('c42d0000-0000-4000-8000-000000000001'), 3, 'the squad holds at its maximum');
SELECT throws_ok($$SELECT pg_temp.invite(6)$$, '22023', 'The squad is full (3 players)', 'a full squad cannot invite');
SELECT throws_ok($$SELECT pg_temp.as_user(6, $q$SELECT public.request_team('c42d0000-0000-4000-8000-000000000001')::text$q$)$$, '22023',
  'The squad is full (3 players)', 'nobody can ask a full squad');

-- The captain's board.
CREATE TEMP TABLE board AS SELECT pg_temp.as_user(2, $q$SELECT public.team_squad_board('c42d0000-0000-4000-8000-000000000001')::text$q$)::jsonb AS v;
SELECT is((SELECT jsonb_array_length(v -> 'squad') || ' of ' || (v ->> 'squad_max') || ', minimum ' || (v ->> 'squad_min') FROM board), '3 of 3, minimum 2',
  'the board shows the squad against its limits');
SELECT is((SELECT string_agg((x ->> 'is_captain') || '/' || (x ->> 'releasable'), ',' ORDER BY x ->> 'name') FROM board, jsonb_array_elements(board.v -> 'squad') x),
  'true/false,false/true,false/true', 'the captain is marked and cannot be released; offer joiners can');
SELECT is((SELECT x ->> 'status' FROM board, jsonb_array_elements(board.v -> 'offers') x WHERE x #>> '{player,name}' = 'P5 Test'), 'pending',
  'the open invite is on the board');
SELECT throws_ok($$SELECT pg_temp.as_user(3, $q$SELECT public.team_squad_board('c42d0000-0000-4000-8000-000000000001')::text$q$)$$, '42501', NULL,
  'a player sees no board');

-- A dictator's placement is explicit and not bound by the maximum.
SELECT lives_ok($$SELECT pg_temp.as_user(1, format('SELECT public.place_unplaced_player(%L, %L)::text', pg_temp.p(6), 'c42d0000-0000-4000-8000-000000000001'))$$,
  'a dictator places a fourth player');
SELECT is((pg_temp.as_user(4, $q$SELECT public.my_team_offers('c42b0000-0000-4000-8000-000000000001')::text$q$))::jsonb #>> '{place,joined_via}', 'offer',
  'the player sees their place');

-- When the window closes, the open invite expires.
UPDATE public.season_registration_settings SET teaming_closes_at = now() - interval '1 minute' WHERE season_id = 'c42b0000-0000-4000-8000-000000000001';
SELECT is((pg_temp.as_user(5, $q$SELECT public.my_team_offers('c42b0000-0000-4000-8000-000000000001')::text$q$))::jsonb #>> '{offers,0,status}', 'expired',
  'a pending invite shows as expired after the window');
SELECT is((pg_temp.as_user(5, 'SELECT public.my_offer_count()::text'))::int, 0, 'and leaves the badge');
SELECT * FROM finish();
ROLLBACK;
