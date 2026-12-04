-- Group: database. The registration Review queue (20261209000011): a season's open requests with the applicant and
-- the players they could be linked to, every open correction, nothing resolved or from another season, and the
-- dictator's link search; captains and applicants get neither. Rolled back.
BEGIN;
SELECT plan(10);

INSERT INTO auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
SELECT ('c3600000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated',
  'rq.' || n || '@iiitkottayam.ac.in', '', now(), now(), now()
FROM generate_series(1, 6) AS n;
INSERT INTO public.user_roles (user_id, role) VALUES ('c3600000-0000-4000-8000-000000000001', 'dictator'), ('c3600000-0000-4000-8000-000000000002', 'captain');
INSERT INTO public.divisions (id, slug, name, visibility) VALUES ('c36a0000-0000-4000-8000-000000000001', 'rq-div', 'RQ Division', 'public');
INSERT INTO public.seasons (id, division_id, slug, name, is_current, visibility) VALUES
  ('c36b0000-0000-4000-8000-000000000001', 'c36a0000-0000-4000-8000-000000000001', 'rq-1', 'RQ 1', true, 'public'),
  ('c36b0000-0000-4000-8000-000000000002', 'c36a0000-0000-4000-8000-000000000001', 'rq-0', 'RQ 0', false, 'public');
-- Two unlinked players share account 3's email; account 4 claimed a third; a linked player never appears.
INSERT INTO public.players (id, first_name, last_name) VALUES
  ('c3690000-0000-4000-8000-000000000001', 'Quinn', 'One'), ('c3690000-0000-4000-8000-000000000002', 'Quinn', 'Two'),
  ('c3690000-0000-4000-8000-000000000003', 'Claimed', 'Player'), ('c3690000-0000-4000-8000-000000000004', 'Quinn', 'Linked');
SET LOCAL session_replication_role = replica; -- the link trigger allows only dictators; this is test setup
UPDATE public.players SET user_id = 'c3600000-0000-4000-8000-000000000001' WHERE id = 'c3690000-0000-4000-8000-000000000004';
SET LOCAL session_replication_role = origin;
INSERT INTO public.player_link_keys (player_id, email) VALUES
  ('c3690000-0000-4000-8000-000000000001', 'rq.3@iiitkottayam.ac.in'), ('c3690000-0000-4000-8000-000000000002', 'rq.3@iiitkottayam.ac.in');
INSERT INTO public.account_private_profiles (user_id, legal_name, roll_number) VALUES ('c3600000-0000-4000-8000-000000000005', 'Cora Rect', '2024rq0005');

INSERT INTO public.player_applications (id, season_id, user_id, status, submitted_at, legal_name, roll_number) VALUES
  ('c36c0000-0000-4000-8000-000000000003', 'c36b0000-0000-4000-8000-000000000001', 'c3600000-0000-4000-8000-000000000003', 'review', now(), 'Quinn Q', '2025rq0003'),
  ('c36c0000-0000-4000-8000-000000000004', 'c36b0000-0000-4000-8000-000000000001', 'c3600000-0000-4000-8000-000000000004', 'review', now(), 'Clay M', '2025rq0004'),
  ('c36c0000-0000-4000-8000-000000000006', 'c36b0000-0000-4000-8000-000000000002', 'c3600000-0000-4000-8000-000000000006', 'review', now(), 'Old S', '2023rq0006');
INSERT INTO public.application_identity_requests (application_id, user_id, kind, details, status) VALUES
  ('c36c0000-0000-4000-8000-000000000003', 'c3600000-0000-4000-8000-000000000003', 'legacy_match', '{}', 'open'),
  ('c36c0000-0000-4000-8000-000000000004', 'c3600000-0000-4000-8000-000000000004', 'played_before', '{"player_id": "c3690000-0000-4000-8000-000000000003", "team": "Reds"}', 'open'),
  (NULL, 'c3600000-0000-4000-8000-000000000005', 'correction', '{"legal_name": "Cora Rect", "roll_number": "2024rq0099"}', 'open'),
  ('c36c0000-0000-4000-8000-000000000006', 'c3600000-0000-4000-8000-000000000006', 'roll_conflict', '{}', 'open');

CREATE FUNCTION pg_temp.as_user(p_n integer, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', ('c3600000-0000-4000-8000-00000000000' || p_n)::uuid, 'role', 'authenticated')::text, true);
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
CREATE FUNCTION pg_temp.queue() RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.as_user(1, $q$SELECT public.registration_review_queue('c36b0000-0000-4000-8000-000000000001')::text$q$)::jsonb;
$$;
CREATE FUNCTION pg_temp.item(p_kind text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT i FROM jsonb_array_elements(pg_temp.queue()) i WHERE i ->> 'kind' = p_kind;
$$;

-- Only this season's requests and every correction. Other open corrections in the database are not counted: only this test's users.
SELECT is((SELECT count(*)::int FROM jsonb_array_elements(pg_temp.queue()) i WHERE (i ->> 'user_id') LIKE 'c3600000-%'), 3,
  'this season''s two requests and the correction; the other season''s is left out');
SELECT is((SELECT jsonb_agg(c ->> 'name' ORDER BY c ->> 'name') FROM jsonb_array_elements(pg_temp.item('legacy_match') -> 'candidates') c),
  '["Quinn One", "Quinn Two"]'::jsonb, 'a legacy match lists the unlinked players waiting for the email');
SELECT is(pg_temp.item('legacy_match') #>> '{applicant,roll_year}', '2025', 'the applicant comes from the funnel view');
SELECT is(pg_temp.item('played_before') -> 'candidates' -> 0 ->> 'name', 'Claimed Player', 'a claim lists the claimed player');
SELECT is(pg_temp.item('correction') #>> '{current,roll_number}', '2024rq0005', 'a correction shows the identity it would replace');

SELECT throws_ok($$SELECT pg_temp.as_user(2, $q$SELECT public.registration_review_queue('c36b0000-0000-4000-8000-000000000001')::text$q$)$$,
  '42501', NULL, 'a captain gets no queue');
SELECT throws_ok($$SELECT pg_temp.as_user(3, $q$SELECT public.registration_review_queue('c36b0000-0000-4000-8000-000000000001')::text$q$)$$,
  '42501', NULL, 'an applicant gets no queue');

-- The link search answers a dictator who has a player of their own, and shows only unlinked players.
SELECT is(pg_temp.as_user(1, $q$SELECT string_agg(name, ',' ORDER BY name) FROM public.registration_link_search('Quinn')$q$), 'Quinn One,Quinn Two',
  'the dictator''s search lists unlinked players only');
SELECT is(pg_temp.as_user(1, $q$SELECT count(*)::text FROM public.registration_link_search('Q')$q$), '0', 'one letter finds nothing');
SELECT throws_ok($$SELECT pg_temp.as_user(2, $q$SELECT count(*)::text FROM public.registration_link_search('Quinn')$q$)$$,
  '42501', NULL, 'a captain cannot search players to link');

SELECT * FROM finish();
ROLLBACK;
