-- Group: database. An applicant who has played before claims their own player record (20261209000002): the search shows only
-- unlinked players, nothing to an account that already has a player, a claim must be an unlinked player, and the dictator's
-- link defaults to the claimed player. A unique legacy email match is reported as a hint without a name. Rolled back.
BEGIN;
SELECT plan(28);

INSERT INTO auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
SELECT ('c3100000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated',
  (ARRAY['pm.boss','pm.claimer','pm.linked','pm.legacy','pm.early'])[n] || '@iiitkottayam.ac.in', '', now(), now(), now()
FROM generate_series(1, 5) AS n;
INSERT INTO public.user_roles (user_id, role) VALUES ('c3100000-0000-4000-8000-000000000001', 'dictator');
INSERT INTO public.divisions (id, slug, name, visibility) VALUES ('c31a0000-0000-4000-8000-000000000001', 'pm-div', 'PM Division', 'public');
INSERT INTO public.seasons (id, division_id, slug, name, is_current, visibility) VALUES ('c31b0000-0000-4000-8000-000000000001', 'c31a0000-0000-4000-8000-000000000001', 'pm-1', 'PM 1', true, 'public');
INSERT INTO public.season_sections (season_id, section_key, enabled) VALUES ('c31b0000-0000-4000-8000-000000000001', 'registration', true);
INSERT INTO public.season_registration_settings (season_id, opens_at, closes_at) VALUES ('c31b0000-0000-4000-8000-000000000001', now() - interval '1 day', now() + interval '1 day');
INSERT INTO public.registration_form_versions (id, season_id, version, fields, questions)
VALUES ('c31f0000-0000-4000-8000-000000000001', 'c31b0000-0000-4000-8000-000000000001', 1,
  jsonb_set(jsonb_set((public.registration_form_defaults() -> 'fields') || '{"positions": {"mode": "optional", "label": "Preferred positions"}, "foot": {"mode": "optional", "label": "Preferred foot"}, "jersey": {"mode": "optional", "label": "Preferred jersey number"}}'::jsonb, '{phone,mode}', '"optional"'), '{hostel,mode}', '"optional"'), '[]');
INSERT INTO public.players (id, first_name, last_name) VALUES
  ('c3190000-0000-4000-8000-000000000001', 'Sunil', 'Chhetri'), ('c3190000-0000-4000-8000-000000000002', 'Legacy', 'Wanted'),
  ('c3190000-0000-4000-8000-000000000005', 'Early', 'Player');
INSERT INTO public.players (id, first_name, last_name, user_id) VALUES ('c3190000-0000-4000-8000-000000000003', 'Sunil', 'Linked', 'c3100000-0000-4000-8000-000000000003');
INSERT INTO public.player_link_keys (player_id, email) VALUES ('c3190000-0000-4000-8000-000000000002', 'pm.legacy@iiitkottayam.ac.in');

CREATE FUNCTION pg_temp.as_user(p_n integer, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', ('c3100000-0000-4000-8000-00000000000' || p_n)::uuid, 'role', 'authenticated')::text, true);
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
CREATE FUNCTION pg_temp.submit(p_n integer, p_identity text) RETURNS text LANGUAGE sql AS $$
  -- The FUT answers and a complete card are always required (20261231000006).
  SELECT pg_temp.as_user(p_n, format('SELECT public.submit_registration(%L, %L::jsonb, %L::jsonb, NULL, %L::jsonb)::text', 'c31b0000-0000-4000-8000-000000000001', p_identity,
    '{"foot": "right", "positions": ["CM"], "jersey": 8}', '{"rating": 70, "style": "Acrobatic", "stats": {"Pace": 70, "Shooting": 70, "Passing": 70, "Dribbling": 70, "Defending": 70, "Physicality": 70}}'::jsonb
      || jsonb_build_object('portrait', 'https://media.example.org/players/pending/c3100000-0000-4000-8000-00000000000' || p_n || '.png')));
$$;

SELECT is(pg_temp.as_user(2, $$SELECT string_agg(name, ',') FROM public.search_unlinked_players('sunil')$$), 'Sunil Chhetri', 'the search finds unlinked players only');
SELECT is(pg_temp.as_user(2, $$SELECT count(*) FROM public.search_unlinked_players('su')$$), '0', 'and needs three characters');
SELECT is(pg_temp.as_user(3, $$SELECT count(*) FROM public.search_unlinked_players('sunil')$$), '0', 'and shows nothing to an account that already has a player');
SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT * FROM public.search_unlinked_players('sunil')$$, '42501', NULL, 'and nothing to a visitor');
RESET ROLE;
SELECT is(pg_temp.as_user(4, 'SELECT public.registration_legacy_hint()::text'), 'true', 'a unique legacy email match is reported as a hint');
SELECT is(pg_temp.as_user(2, 'SELECT public.registration_legacy_hint()::text'), 'false', 'and no hint is given otherwise');
SELECT is(pg_temp.as_user(3, 'SELECT public.registration_legacy_hint()::text'), 'false', 'or to an account with a player');

SELECT throws_ok($$SELECT pg_temp.submit(2, '{"legal_name":"Sunil Claimer","roll_number":"2025pm0001","played_before":{"player_id":"c3190000-0000-4000-8000-000000000003"}}')$$,
  '22023', 'That player is not available to claim', 'a linked player cannot be claimed');
SELECT throws_ok($$SELECT pg_temp.submit(2, '{"legal_name":"Sunil Claimer","roll_number":"2025pm0001","played_before":{"player_id":"nope"}}')$$,
  '22023', 'That player is not available to claim', 'nor can something that is not a player');
SELECT is((pg_temp.submit(2, '{"legal_name":"Sunil Claimer","roll_number":"2025pm0001","played_before":{"player_id":"c3190000-0000-4000-8000-000000000001","season":"2025","team":"Reds"}}'))::jsonb ->> 'status', 'review', 'claiming an unlinked player goes to review');
SELECT is((SELECT details ->> 'player_id' FROM public.application_identity_requests WHERE user_id = 'c3100000-0000-4000-8000-000000000002'), 'c3190000-0000-4000-8000-000000000001', 'with the claim recorded');
SELECT is((SELECT user_id FROM public.players WHERE id = 'c3190000-0000-4000-8000-000000000001')::text, NULL, 'and nothing linked yet');
SELECT lives_ok($$SELECT pg_temp.as_user(1, $q$SELECT public.resolve_identity_request((SELECT id FROM public.application_identity_requests WHERE user_id = 'c3100000-0000-4000-8000-000000000002'), 'link')::text$q$)$$, 'a dictator confirms with one click');
SELECT is((SELECT user_id FROM public.players WHERE id = 'c3190000-0000-4000-8000-000000000001'), 'c3100000-0000-4000-8000-000000000002'::uuid, 'which links the claimed player');

CREATE FUNCTION pg_temp.early_match() RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.as_user(5, $q$SELECT public.request_registration_match('c31b0000-0000-4000-8000-000000000001', 'c3190000-0000-4000-8000-000000000005')::text$q$);
$$;
CREATE FUNCTION pg_temp.resolve_early(p_n integer, p_decision text) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.as_user(p_n, format('SELECT public.resolve_identity_request((SELECT id FROM public.application_identity_requests WHERE user_id = %L AND status = ''open''), %L)::text',
    'c3100000-0000-4000-8000-000000000005', p_decision));
$$;
SELECT throws_ok($$SELECT pg_temp.as_user(5, $q$SELECT public.request_registration_match('c31b0000-0000-4000-8000-000000000001')::text$q$)$$,
  '22023', 'Enter the season and team you played for', 'the fallback needs identifying details');
SELECT lives_ok($$SELECT pg_temp.early_match()$$, 'an applicant can request a match before providing identity or card answers');
SELECT is(pg_temp.early_match(), (SELECT id::text FROM public.application_identity_requests WHERE user_id = 'c3100000-0000-4000-8000-000000000005'),
  'retrying keeps the same request');
SELECT is((SELECT status FROM public.player_applications WHERE user_id = 'c3100000-0000-4000-8000-000000000005'), 'draft', 'the claim is not a submitted registration');
SELECT throws_ok($$SELECT pg_temp.as_user(5, $q$SELECT public.save_application_draft('c31b0000-0000-4000-8000-000000000001', '{"played":"no"}', '{}')::text$q$)$$,
  '22023', 'Wait for an organiser to confirm your player match before continuing', 'a stale form cannot overwrite the claim with No');
SELECT throws_ok($$SELECT pg_temp.submit(5, '{"legal_name":"Early Player","roll_number":"2025pm0005"}')$$,
  '22023', 'Wait for an organiser to confirm your player match before continuing', 'a complete direct submission still waits for the link');
SELECT throws_ok($$SELECT pg_temp.resolve_early(5, 'link')$$, '42501', 'Only a dictator can resolve identity requests', 'the applicant cannot confirm their own match');
SELECT throws_ok($$SELECT pg_temp.resolve_early(1, 'new')$$, '22023', 'Link an existing player or refuse the match', 'review cannot create another player');
SELECT lives_ok($$SELECT pg_temp.resolve_early(1, 'link')$$, 'the dictator confirms the selected link');
SELECT is((SELECT status FROM public.player_applications WHERE user_id = 'c3100000-0000-4000-8000-000000000005'), 'draft', 'approval keeps the registration unfinished');
SELECT is((pg_temp.submit(5, '{"legal_name":"Early Player","roll_number":"2025pm0005"}'))::jsonb ->> 'status',
  'confirmed', 'the applicant can register after the player is linked');

SELECT throws_ok($$SELECT pg_temp.as_user(5, $q$SELECT public.write_my_registration(
  'c31b0000-0000-4000-8000-000000000001', -1, 'withdraw', '{}')::text$q$)$$,
  'PT409', NULL, 'a stale tab cannot withdraw the current application');
SELECT lives_ok($$SELECT pg_temp.as_user(5, $q$SELECT public.write_my_registration(
  'c31b0000-0000-4000-8000-000000000001',
  (SELECT revision FROM public.player_applications WHERE user_id = auth.uid()), 'withdraw', '{}')::text$q$)$$,
  'withdrawal keeps the current application without leaving an active draft');
SELECT lives_ok($$SELECT pg_temp.as_user(5, $q$SELECT public.write_my_registration(
  'c31b0000-0000-4000-8000-000000000001',
  (SELECT revision FROM public.player_applications WHERE user_id = auth.uid()), 'resume', '{}')::text$q$)$$,
  'reopening a withdrawn application reuses its saved row');
SELECT * FROM finish();
ROLLBACK;
