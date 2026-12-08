-- Group: database. The captain short list (20261211000000): the dictator sees each request with the team proposed, the
-- applicant and their public history (past teams and past captaincies) and whether the team already has a captain; the
-- applicant sees their own request and choices; nobody else sees either. Rolled back.
BEGIN;
SELECT plan(14);

INSERT INTO auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
SELECT ('c4000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'authenticated', 'authenticated',
  'cl.' || n || '@iiitkottayam.ac.in', '', now(), now(), now()
FROM generate_series(1, 5) AS n;
-- 1 dictator; 2 Ann captained the Reds in CL 0 and asks to captain them again; 3 Ben asks for a new team; 4 a captain; 5 a normal user.
INSERT INTO public.user_roles (user_id, role) VALUES ('c4000000-0000-4000-8000-000000000001', 'dictator'), ('c4000000-0000-4000-8000-000000000004', 'captain');
INSERT INTO public.divisions (id, slug, name, visibility) VALUES ('c40a0000-0000-4000-8000-000000000001', 'cl-div', 'CL Division', 'public');
INSERT INTO public.seasons (id, division_id, slug, name, status, is_current, visibility, starts_on) VALUES
  ('c40b0000-0000-4000-8000-000000000000', 'c40a0000-0000-4000-8000-000000000001', 'cl-0', 'CL 0', 'completed', false, 'public', '2025-01-01'),
  ('c40b0000-0000-4000-8000-000000000001', 'c40a0000-0000-4000-8000-000000000001', 'cl-1', 'CL 1', 'registration', true, 'public', '2026-01-01');
INSERT INTO public.season_sections (season_id, section_key, enabled) VALUES ('c40b0000-0000-4000-8000-000000000001', 'registration', true);
INSERT INTO public.season_registration_settings (season_id, opens_at, closes_at, captain_applications)
VALUES ('c40b0000-0000-4000-8000-000000000001', now() - interval '1 day', now() + interval '1 day', true);
INSERT INTO public.teams (id, name, short_name, logo_url) VALUES ('c40c0000-0000-4000-8000-000000000001', 'CL Reds', 'RED', 'https://example.test/reds.png');
INSERT INTO public.team_entries (id, team_id, season_id) VALUES
  ('c40d0000-0000-4000-8000-000000000001', 'c40c0000-0000-4000-8000-000000000001', 'c40b0000-0000-4000-8000-000000000000');
INSERT INTO public.captain_assignments (team_entry_id, user_id) VALUES ('c40d0000-0000-4000-8000-000000000001', 'c4000000-0000-4000-8000-000000000002');
INSERT INTO public.players (id, first_name, last_name, display_name, user_id, overall_rating) VALUES
  ('c4090000-0000-4000-8000-000000000002', 'Ann', 'Archer', 'Annie', 'c4000000-0000-4000-8000-000000000002', 80),
  ('c4090000-0000-4000-8000-000000000003', 'Ben', 'Baker', NULL, 'c4000000-0000-4000-8000-000000000003', NULL);
INSERT INTO public.roster_memberships (player_id, team_entry_id, season_id)
VALUES ('c4090000-0000-4000-8000-000000000002', 'c40d0000-0000-4000-8000-000000000001', 'c40b0000-0000-4000-8000-000000000000');
INSERT INTO public.player_applications (season_id, user_id, player_id, status, submitted_at, legal_name, phone) VALUES
  ('c40b0000-0000-4000-8000-000000000001', 'c4000000-0000-4000-8000-000000000002', 'c4090000-0000-4000-8000-000000000002', 'confirmed', now(), 'Ann Archer', '+919999999999'),
  ('c40b0000-0000-4000-8000-000000000001', 'c4000000-0000-4000-8000-000000000003', 'c4090000-0000-4000-8000-000000000003', 'confirmed', now(), 'Ben Baker', '+918888888888');

CREATE FUNCTION pg_temp.as_user(p_n integer, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', ('c4000000-0000-4000-8000-0000000000' || lpad(p_n::text, 2, '0'))::uuid, 'role', 'authenticated')::text, true);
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
SELECT pg_temp.as_user(2, $q$SELECT public.request_captaincy('c40b0000-0000-4000-8000-000000000001', 'c40c0000-0000-4000-8000-000000000001', NULL, NULL, 'Again')::text$q$);
SELECT pg_temp.as_user(3, $q$SELECT public.request_captaincy('c40b0000-0000-4000-8000-000000000001', NULL, 'Bravo FC', 'BRV', NULL)::text$q$);
CREATE TEMP TABLE l AS SELECT pg_temp.as_user(1, $q$SELECT public.captain_request_list('c40b0000-0000-4000-8000-000000000001')::text$q$)::jsonb AS v;
CREATE FUNCTION pg_temp.row_of(p_name text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT x FROM l, jsonb_array_elements(l.v) x WHERE x #>> '{applicant,legal_name}' = p_name;
$$;

SELECT is((SELECT jsonb_array_length(v) FROM l), 2, 'the dictator lists every request of the season');
SELECT is(pg_temp.row_of('Ann Archer') #>> '{team,name}', 'CL Reds', 'a returning team is named');
SELECT is(pg_temp.row_of('Ann Archer') #>> '{applicant,name}', 'Annie', 'the applicant shows by their card name');
SELECT is(pg_temp.row_of('Ann Archer') #>> '{history,0,team}', 'CL Reds', 'the applicant''s past team is listed');
SELECT is(pg_temp.row_of('Ann Archer') #>> '{history,0,captain}', 'true', 'and that they captained it');
SELECT is(pg_temp.row_of('Ann Archer') #>> '{statement}', 'Again', 'the statement is shown');
SELECT is(pg_temp.row_of('Ben Baker') -> 'team', '{"new": true, "name": "Bravo FC", "short_name": "BRV"}'::jsonb, 'a new team is shown by name and short name');
SELECT is(pg_temp.row_of('Ben Baker') -> 'history', '[]'::jsonb, 'a newcomer has no history');
SELECT ok(position('+91' IN (SELECT v::text FROM l)) = 0, 'the short list carries no phone number');

SELECT throws_ok($$SELECT pg_temp.as_user(4, $q$SELECT public.captain_request_list('c40b0000-0000-4000-8000-000000000001')::text$q$)$$, '42501', NULL, 'a captain gets no short list');
SELECT throws_ok($$SELECT pg_temp.as_user(5, $q$SELECT public.captain_request_list('c40b0000-0000-4000-8000-000000000001')::text$q$)$$, '42501', NULL, 'a normal user gets no short list');
SELECT is((pg_temp.as_user(3, $q$SELECT public.my_captain_request('c40b0000-0000-4000-8000-000000000001')::text$q$))::jsonb #>> '{request,new_name}', 'Bravo FC',
  'the applicant reads their own request');
SELECT is((pg_temp.as_user(5, $q$SELECT public.my_captain_request('c40b0000-0000-4000-8000-000000000001')::text$q$))::jsonb -> 'request', 'null'::jsonb,
  'another account sees no request');
SELECT throws_ok($$SET LOCAL ROLE anon; SELECT public.captain_request_list('c40b0000-0000-4000-8000-000000000001')$$, '42501', NULL, 'anonymous visitors cannot call it');

SELECT * FROM finish();
ROLLBACK;
