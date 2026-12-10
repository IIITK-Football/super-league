-- Group: database. Leaving and releasing (20261212000002): during teaming a player leaves and a captain releases a
-- player who joined through an offer, a request or a link, both audited; a captain cannot release a player a dictator
-- placed, another team's player or themselves, nor leave their own team; after the window only a dictator changes the
-- roster. Rolled back.
BEGIN;
SELECT plan(16);

INSERT INTO auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
SELECT ('c4400000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'authenticated', 'authenticated',
  'lr.' || n || '@iiitkottayam.ac.in', '', now(), now(), now()
FROM generate_series(1, 8) AS n;
-- 1 dictator; 2 captain of Ones (on its roster); 3 captain of Twos; 4 offer, 5 request, 6 link, 7 dictator-placed (all on Ones); 8 on Twos.
INSERT INTO public.user_roles (user_id, role) VALUES
  ('c4400000-0000-4000-8000-000000000001', 'dictator'), ('c4400000-0000-4000-8000-000000000002', 'captain'), ('c4400000-0000-4000-8000-000000000003', 'captain');
INSERT INTO public.divisions (id, slug, name, visibility) VALUES ('c44a0000-0000-4000-8000-000000000001', 'lr-div', 'LR Division', 'public');
INSERT INTO public.seasons (id, division_id, slug, name, status, is_current, visibility) VALUES
  ('c44b0000-0000-4000-8000-000000000001', 'c44a0000-0000-4000-8000-000000000001', 'lr-1', 'LR 1', 'registration', true, 'public');
INSERT INTO public.season_registration_settings (season_id, opens_at, closes_at, teaming_closes_at)
VALUES ('c44b0000-0000-4000-8000-000000000001', now() - interval '3 days', now() - interval '1 day', now() + interval '1 day');
INSERT INTO public.teams (id, name) VALUES ('c44c0000-0000-4000-8000-000000000001', 'LR Ones'), ('c44c0000-0000-4000-8000-000000000002', 'LR Twos');
INSERT INTO public.team_entries (id, team_id, season_id) VALUES
  ('c44d0000-0000-4000-8000-000000000001', 'c44c0000-0000-4000-8000-000000000001', 'c44b0000-0000-4000-8000-000000000001'),
  ('c44d0000-0000-4000-8000-000000000002', 'c44c0000-0000-4000-8000-000000000002', 'c44b0000-0000-4000-8000-000000000001');
INSERT INTO public.captain_assignments (team_entry_id, user_id) VALUES
  ('c44d0000-0000-4000-8000-000000000001', 'c4400000-0000-4000-8000-000000000002'), ('c44d0000-0000-4000-8000-000000000002', 'c4400000-0000-4000-8000-000000000003');
INSERT INTO public.players (id, first_name, last_name, user_id)
SELECT ('c4490000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'P' || n, 'Test', ('c4400000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid
FROM generate_series(2, 8) AS n;
INSERT INTO public.roster_memberships (id, player_id, team_entry_id, season_id, joined_via)
SELECT ('c44e0000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, ('c4490000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid,
  CASE WHEN n = 8 THEN 'c44d0000-0000-4000-8000-000000000002' ELSE 'c44d0000-0000-4000-8000-000000000001' END::uuid, 'c44b0000-0000-4000-8000-000000000001',
  (ARRAY['captain', NULL, 'offer', 'request', 'link', 'dictator', 'offer'])[n - 1]
FROM generate_series(2, 8) AS n;

CREATE FUNCTION pg_temp.as_user(p_n integer, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', ('c4400000-0000-4000-8000-0000000000' || lpad(p_n::text, 2, '0'))::uuid, 'role', 'authenticated')::text, true);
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
CREATE FUNCTION pg_temp.release(p_by integer, p_place integer) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.as_user(p_by, format('SELECT public.release_player(%L)::text', ('c44e0000-0000-4000-8000-0000000000' || lpad(p_place::text, 2, '0'))::uuid));
$$;
CREATE FUNCTION pg_temp.leave(p_by integer) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.as_user(p_by, $q$SELECT public.leave_team('c44b0000-0000-4000-8000-000000000001')::text$q$);
$$;
CREATE FUNCTION pg_temp.placed(p_n integer) RETURNS boolean LANGUAGE sql AS $$
  SELECT EXISTS (SELECT 1 FROM public.roster_memberships WHERE player_id = ('c4490000-0000-4000-8000-0000000000' || lpad(p_n::text, 2, '0'))::uuid);
$$;

SELECT lives_ok($$SELECT pg_temp.release(2, 4)$$, 'the captain releases a player who joined through an offer');
SELECT ok(NOT pg_temp.placed(4), 'the released player is a free agent again');
SELECT ok(EXISTS (SELECT 1 FROM public.audit_log WHERE table_name = 'roster_memberships' AND action = 'delete' AND record_id = 'c44e0000-0000-4000-8000-000000000004'
  AND actor_id = 'c4400000-0000-4000-8000-000000000002'), 'the release is audited with the captain as actor');
SELECT lives_ok($$SELECT pg_temp.release(2, 5)$$, 'a player who joined by request can be released');
SELECT throws_ok($$SELECT pg_temp.release(2, 7)$$, '42501', NULL, 'a player a dictator placed cannot be released by the captain');
SELECT throws_ok($$SELECT pg_temp.release(2, 3)$$, '42501', NULL, 'a place made before joins were recorded cannot be released by the captain');
SELECT throws_ok($$SELECT pg_temp.release(2, 8)$$, '42501', NULL, 'a captain cannot release another team''s player');
SELECT throws_ok($$SELECT pg_temp.release(6, 6)$$, '42501', NULL, 'a player cannot release anyone, even themselves');
SELECT throws_ok($$SELECT pg_temp.leave(2)$$, '22023', NULL, 'a captain cannot leave their own team');
SELECT lives_ok($$SELECT pg_temp.leave(7)$$, 'a player placed by a dictator may still leave during teaming');
SELECT throws_ok($$SELECT pg_temp.leave(7)$$, 'P0002', NULL, 'a player without a team has nothing to leave');

-- After the window.
UPDATE public.season_registration_settings SET teaming_closes_at = now() - interval '1 second' WHERE season_id = 'c44b0000-0000-4000-8000-000000000001';
SELECT throws_ok($$SELECT pg_temp.leave(6)$$, '22023', 'Teaming has closed; only a dictator can change rosters now', 'nobody leaves after teaming closes');
SELECT throws_ok($$SELECT pg_temp.release(2, 6)$$, '22023', 'Teaming has closed; only a dictator can change rosters now', 'a captain releases nobody after teaming closes');
SELECT lives_ok($$SELECT pg_temp.release(1, 6)$$, 'a dictator still changes the roster');
SELECT ok(NOT pg_temp.placed(6), 'the dictator''s release took effect');
SELECT ok(EXISTS (SELECT 1 FROM public.audit_log WHERE table_name = 'roster_memberships' AND action = 'delete' AND record_id = 'c44e0000-0000-4000-8000-000000000007'
  AND actor_id = 'c4400000-0000-4000-8000-000000000007'), 'leaving is audited with the player as actor');

SELECT * FROM finish();
ROLLBACK;
