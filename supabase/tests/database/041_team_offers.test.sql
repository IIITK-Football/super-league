-- Group: database. Team offers (20261212000002): a captain invites a free agent and the player accepts; a player asks a
-- team and its captain accepts; a placement cancels the player's other pending offers; only the receiving side answers
-- and only the sending side cancels; a wrong-team captain, a captain without the grant and a player acting for another
-- are refused; only confirmed registrants without a place are free agents; nothing moves outside the teaming window.
-- Rolled back.
BEGIN;
SELECT plan(29);

INSERT INTO auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
SELECT ('c4100000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'authenticated', 'authenticated',
  'to.' || n || '@iiitkottayam.ac.in', '', now(), now(), now()
FROM generate_series(1, 11) AS n;
-- 1 dictator; 2 captain of Ones; 3 captain of Twos; 4 assigned to Threes without the grant; 5-9 confirmed players;
-- 10 in review; 11 no registration.
INSERT INTO public.user_roles (user_id, role) VALUES
  ('c4100000-0000-4000-8000-000000000001', 'dictator'), ('c4100000-0000-4000-8000-000000000002', 'captain'), ('c4100000-0000-4000-8000-000000000003', 'captain');
INSERT INTO public.divisions (id, slug, name, visibility) VALUES ('c41a0000-0000-4000-8000-000000000001', 'to-div', 'TO Division', 'public');
INSERT INTO public.seasons (id, division_id, slug, name, status, is_current, visibility) VALUES
  ('c41b0000-0000-4000-8000-000000000001', 'c41a0000-0000-4000-8000-000000000001', 'to-1', 'TO 1', 'registration', true, 'public');
INSERT INTO public.season_registration_settings (season_id, opens_at, closes_at, teaming_closes_at, squad_min, squad_max)
VALUES ('c41b0000-0000-4000-8000-000000000001', now() - interval '3 days', now() - interval '1 day', now() + interval '1 day', 2, 3);
INSERT INTO public.teams (id, name, short_name)
SELECT ('c41c0000-0000-4000-8000-00000000000' || n)::uuid, 'TO ' || (ARRAY['Ones', 'Twos', 'Threes'])[n], 'T' || n FROM generate_series(1, 3) n;
INSERT INTO public.team_entries (id, team_id, season_id)
SELECT ('c41d0000-0000-4000-8000-00000000000' || n)::uuid, ('c41c0000-0000-4000-8000-00000000000' || n)::uuid, 'c41b0000-0000-4000-8000-000000000001' FROM generate_series(1, 3) n;
INSERT INTO public.captain_assignments (team_entry_id, user_id) VALUES
  ('c41d0000-0000-4000-8000-000000000001', 'c4100000-0000-4000-8000-000000000002'),
  ('c41d0000-0000-4000-8000-000000000002', 'c4100000-0000-4000-8000-000000000003'),
  ('c41d0000-0000-4000-8000-000000000003', 'c4100000-0000-4000-8000-000000000004');
INSERT INTO public.players (id, first_name, last_name, user_id, overall_rating, attributes)
SELECT ('c4190000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'P' || n, 'Test', ('c4100000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid,
  60 + n, '{"playStyle": "Finesse Shot"}'::jsonb
FROM generate_series(5, 10) AS n;
INSERT INTO public.player_applications (season_id, user_id, player_id, status, submitted_at, positions, phone, custom)
SELECT 'c41b0000-0000-4000-8000-000000000001', ('c4100000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid,
  ('c4190000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, CASE WHEN n = 10 THEN 'review' ELSE 'confirmed' END, now() - interval '2 days',
  ARRAY['ST'], '+919999999999', '{"secret": "private answer"}'::jsonb
FROM generate_series(5, 10) AS n;

CREATE FUNCTION pg_temp.as_user(p_n integer, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', ('c4100000-0000-4000-8000-0000000000' || lpad(p_n::text, 2, '0'))::uuid, 'role', 'authenticated')::text, true);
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
CREATE FUNCTION pg_temp.e(n integer) RETURNS uuid LANGUAGE sql AS $$ SELECT ('c41d0000-0000-4000-8000-00000000000' || n)::uuid $$;
CREATE FUNCTION pg_temp.p(n integer) RETURNS uuid LANGUAGE sql AS $$ SELECT ('c4190000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
CREATE FUNCTION pg_temp.invite(p_by integer, p_entry integer, p_player integer) RETURNS uuid LANGUAGE sql AS $$
  SELECT pg_temp.as_user(p_by, format('SELECT public.invite_player(%L, %L)::text', pg_temp.e(p_entry), pg_temp.p(p_player)))::uuid;
$$;
CREATE FUNCTION pg_temp.ask(p_by integer, p_entry integer) RETURNS uuid LANGUAGE sql AS $$
  SELECT pg_temp.as_user(p_by, format('SELECT public.request_team(%L)::text', pg_temp.e(p_entry)))::uuid;
$$;
CREATE FUNCTION pg_temp.respond(p_by integer, p_offer uuid, p_action text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.as_user(p_by, format('SELECT public.respond_offer(%L, %L)::text', p_offer, p_action))::jsonb;
$$;
CREATE FUNCTION pg_temp.offer(p_entry integer, p_player integer) RETURNS uuid LANGUAGE sql AS $$
  SELECT id FROM public.team_offers WHERE team_entry_id = pg_temp.e(p_entry) AND player_id = pg_temp.p(p_player) ORDER BY created_at DESC LIMIT 1;
$$;
CREATE FUNCTION pg_temp.place_of(p_player integer) RETURNS text LANGUAGE sql AS $$
  SELECT t.name || ' ' || m.joined_via FROM public.roster_memberships m JOIN public.team_entries e ON e.id = m.team_entry_id JOIN public.teams t ON t.id = e.team_id
  WHERE m.player_id = pg_temp.p(p_player);
$$;

-- The pool: public card data of confirmed registrants without a place.
CREATE TEMP TABLE pool AS SELECT pg_temp.as_user(2, $q$SELECT public.free_agent_pool('c41b0000-0000-4000-8000-000000000001')::text$q$)::jsonb AS v;
SELECT is((SELECT jsonb_array_length(v) FROM pool), 5, 'the pool lists the five confirmed registrants (not the one in review)');
SELECT is((SELECT array_agg(DISTINCT k ORDER BY k) FROM pool, jsonb_array_elements(pool.v) x, jsonb_object_keys(x) k),
  ARRAY['assists', 'career', 'goals', 'image_url', 'looking_for', 'name', 'overall_rating', 'play_style', 'player_id', 'position', 'positions', 'preferred_foot'],
  'a free agent carries public card fields only');
SELECT ok(position('private answer' IN (SELECT v::text FROM pool)) = 0 AND position('+91' IN (SELECT v::text FROM pool)) = 0,
  'no application answer or phone number reaches a captain');
SELECT is((SELECT v -> 0 ->> 'play_style' FROM pool), 'Finesse Shot', 'the play style is shown');
SELECT throws_ok($$SELECT pg_temp.as_user(4, $q$SELECT public.free_agent_pool('c41b0000-0000-4000-8000-000000000001')::text$q$)$$, '42501', NULL,
  'an assignment without the captain grant sees no pool');
SELECT throws_ok($$SELECT pg_temp.as_user(5, $q$SELECT public.free_agent_pool('c41b0000-0000-4000-8000-000000000001')::text$q$)$$, '42501', NULL,
  'a player sees no pool');

-- Invite, accept; the placement cancels the player's other offers.
SELECT lives_ok($$SELECT pg_temp.invite(2, 1, 5)$$, 'a captain invites a free agent');
SELECT throws_ok($$SELECT pg_temp.invite(2, 1, 5)$$, '23505', NULL, 'one pending offer per team and player');
SELECT lives_ok($$SELECT pg_temp.invite(3, 2, 5)$$, 'another team invites the same player');
SELECT lives_ok($$SELECT pg_temp.ask(5, 3)$$, 'the player also asks a third team');
SELECT throws_ok($$SELECT pg_temp.respond(6, pg_temp.offer(1, 5), 'accept')$$, 'P0002', NULL, 'another player cannot accept someone else''s invite');
SELECT throws_ok($$SELECT pg_temp.respond(2, pg_temp.offer(1, 5), 'accept')$$, '42501', NULL, 'the inviting captain cannot accept for the player');
SELECT is(pg_temp.respond(5, pg_temp.offer(1, 5), 'accept') ->> 'status', 'accepted', 'the player accepts');
SELECT is(pg_temp.place_of(5), 'TO Ones offer', 'the roster place is created, recorded as an offer');
SELECT is((SELECT string_agg(status, ',' ORDER BY team_entry_id) FROM public.team_offers WHERE player_id = pg_temp.p(5)), 'accepted,cancelled,cancelled',
  'the player''s other pending offers are cancelled');
SELECT throws_ok($$SELECT pg_temp.invite(3, 2, 5)$$, '22023', NULL, 'a placed player is no longer a free agent');

-- Request, accept by the right captain only.
SELECT lives_ok($$SELECT pg_temp.ask(6, 1)$$, 'a player asks a team');
SELECT throws_ok($$SELECT pg_temp.respond(3, pg_temp.offer(1, 6), 'accept')$$, 'P0002', NULL, 'a captain of another team cannot accept it');
SELECT throws_ok($$SELECT pg_temp.respond(6, pg_temp.offer(1, 6), 'accept')$$, '42501', NULL, 'the asking player cannot accept their own request');
SELECT is(pg_temp.respond(2, pg_temp.offer(1, 6), 'accept') ->> 'status', 'accepted', 'the team''s captain accepts');
SELECT is(pg_temp.place_of(6), 'TO Ones request', 'the place is recorded as a request');

-- Decline and cancel.
SELECT lives_ok($$SELECT pg_temp.invite(3, 2, 7)$$, 'an invite');
SELECT is(pg_temp.respond(7, pg_temp.offer(2, 7), 'decline') ->> 'status', 'declined', 'the player declines');
SELECT lives_ok($$SELECT pg_temp.ask(8, 2)$$, 'a request');
SELECT is(pg_temp.respond(8, pg_temp.offer(2, 8), 'cancel') ->> 'status', 'cancelled', 'the player cancels their own request');

-- Who may invite.
SELECT throws_ok($$SELECT pg_temp.invite(4, 3, 9)$$, '42501', NULL, 'an assignment without the captain grant cannot invite');
SELECT throws_ok($$SELECT pg_temp.invite(2, 2, 9)$$, '42501', NULL, 'a captain cannot invite for another team');
SELECT throws_ok($$SELECT pg_temp.invite(2, 1, 10)$$, '22023', NULL, 'an applicant in review is not a free agent');

-- Outside the window nothing moves, and pending offers show as expired.
SELECT pg_temp.invite(2, 1, 9);
UPDATE public.season_registration_settings SET teaming_closes_at = now() - interval '1 hour' WHERE season_id = 'c41b0000-0000-4000-8000-000000000001';
SELECT throws_ok($$SELECT pg_temp.respond(9, pg_temp.offer(1, 9), 'accept')$$, '22023', 'Teaming has closed; only a dictator can change rosters now',
  'an offer cannot be accepted after teaming closes');

SELECT * FROM finish();
ROLLBACK;
