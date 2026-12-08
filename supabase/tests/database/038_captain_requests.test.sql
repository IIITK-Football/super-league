-- Group: database. Captain requests (20261212000001): a confirmed applicant asks to captain a returning team (one they
-- played for or captained) or a new one while captain applications are on and registration is open; the request changes
-- nothing else; wrong teams, unconfirmed applicants, a closed window and switched-off applications are refused; only the
-- owner and dictators read requests and nobody writes them directly. Rolled back.
BEGIN;
SELECT plan(24);

INSERT INTO auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
SELECT ('c3800000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'authenticated', 'authenticated',
  'cr.' || n || '@iiitkottayam.ac.in', '', now(), now(), now()
FROM generate_series(1, 6) AS n;
-- 1 dictator, 2 Ann (played for the Reds last season), 3 Ben (in review), 4 Cat (no history), 5 a captain elsewhere, 6 no registration.
INSERT INTO public.user_roles (user_id, role) VALUES ('c3800000-0000-4000-8000-000000000001', 'dictator'), ('c3800000-0000-4000-8000-000000000005', 'captain');

INSERT INTO public.divisions (id, slug, name, visibility) VALUES ('c38a0000-0000-4000-8000-000000000001', 'cr-div', 'CR Division', 'public');
INSERT INTO public.seasons (id, division_id, slug, name, status, is_current, visibility) VALUES
  ('c38b0000-0000-4000-8000-000000000000', 'c38a0000-0000-4000-8000-000000000001', 'cr-0', 'CR 0', 'completed', false, 'public'),
  ('c38b0000-0000-4000-8000-000000000001', 'c38a0000-0000-4000-8000-000000000001', 'cr-1', 'CR 1', 'registration', true, 'public');
INSERT INTO public.season_sections (season_id, section_key, enabled) VALUES ('c38b0000-0000-4000-8000-000000000001', 'registration', true);
INSERT INTO public.season_registration_settings (season_id, opens_at, closes_at, teaming_closes_at, captain_applications)
VALUES ('c38b0000-0000-4000-8000-000000000001', now() - interval '1 day', now() + interval '1 day', now() + interval '2 days', true);
INSERT INTO public.teams (id, name, short_name) VALUES
  ('c38c0000-0000-4000-8000-000000000001', 'CR Reds', 'RED'), ('c38c0000-0000-4000-8000-000000000002', 'CR Blues', 'BLU');
INSERT INTO public.team_entries (id, team_id, season_id) VALUES
  ('c38d0000-0000-4000-8000-000000000001', 'c38c0000-0000-4000-8000-000000000001', 'c38b0000-0000-4000-8000-000000000000'),
  ('c38d0000-0000-4000-8000-000000000002', 'c38c0000-0000-4000-8000-000000000002', 'c38b0000-0000-4000-8000-000000000000');
INSERT INTO public.players (id, first_name, last_name, user_id)
SELECT ('c3890000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'P' || n, 'Test', ('c3800000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid
FROM generate_series(2, 4) AS n;
INSERT INTO public.roster_memberships (player_id, team_entry_id, season_id)
VALUES ('c3890000-0000-4000-8000-000000000002', 'c38d0000-0000-4000-8000-000000000001', 'c38b0000-0000-4000-8000-000000000000');
INSERT INTO public.player_applications (season_id, user_id, player_id, status, submitted_at) VALUES
  ('c38b0000-0000-4000-8000-000000000001', 'c3800000-0000-4000-8000-000000000002', 'c3890000-0000-4000-8000-000000000002', 'confirmed', now()),
  ('c38b0000-0000-4000-8000-000000000001', 'c3800000-0000-4000-8000-000000000003', NULL, 'review', now()),
  ('c38b0000-0000-4000-8000-000000000001', 'c3800000-0000-4000-8000-000000000004', 'c3890000-0000-4000-8000-000000000004', 'confirmed', now());

CREATE FUNCTION pg_temp.as_user(p_n integer, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', ('c3800000-0000-4000-8000-0000000000' || lpad(p_n::text, 2, '0'))::uuid, 'role', 'authenticated')::text, true);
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
CREATE FUNCTION pg_temp.ask(p_n integer, p_team text, p_name text, p_short text) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.as_user(p_n, format('SELECT public.request_captaincy(%L, %L, %L, %L, %L)::text',
    'c38b0000-0000-4000-8000-000000000001', p_team, p_name, p_short, 'I will lead'));
$$;

-- Asking.
SELECT lives_ok($$SELECT pg_temp.ask(2, 'c38c0000-0000-4000-8000-000000000001', NULL, NULL)$$, 'a confirmed applicant asks to captain a team they played for');
SELECT is((SELECT count(*)::int FROM public.team_entries WHERE season_id = 'c38b0000-0000-4000-8000-000000000001'), 0, 'the request creates no team entry');
SELECT is((SELECT count(*)::int FROM public.captain_assignments ca JOIN public.team_entries e ON e.id = ca.team_entry_id
           WHERE e.season_id = 'c38b0000-0000-4000-8000-000000000001'), 0, 'the request assigns no captain');
SELECT is((SELECT count(*)::int FROM public.roster_memberships WHERE season_id = 'c38b0000-0000-4000-8000-000000000001'), 0, 'the request places nobody');
SELECT is((SELECT count(*)::int FROM public.user_roles WHERE user_id = 'c3800000-0000-4000-8000-000000000002'), 0, 'the request grants no role');
SELECT is((SELECT count(*)::int FROM public.teams WHERE name LIKE 'CR %'), 2, 'the request creates no team');
SELECT throws_ok($$SELECT pg_temp.ask(2, 'c38c0000-0000-4000-8000-000000000002', NULL, NULL)$$, '42501', NULL,
  'a team the applicant never played for or captained is refused');
SELECT throws_ok($$SELECT pg_temp.ask(3, NULL, 'Ben Town', 'BEN')$$, '22023', NULL, 'an applicant in review cannot ask');
SELECT throws_ok($$SELECT pg_temp.ask(6, NULL, 'Nobody FC', 'NOB')$$, '22023', NULL, 'an account without a registration cannot ask');
SELECT lives_ok($$SELECT pg_temp.ask(4, NULL, '  Fresh   FC ', 'ffc')$$, 'a confirmed applicant asks for a new team');
SELECT is((SELECT new_name || '/' || new_short_name FROM public.captain_requests WHERE user_id = 'c3800000-0000-4000-8000-000000000004'), 'Fresh FC/FFC',
  'the new name is tidied and the short name upper-cased');
SELECT throws_ok($$SELECT pg_temp.ask(4, NULL, 'cr reds', 'CRR')$$, '23505', NULL, 'a new name that already played in the division is refused');
SELECT throws_ok($$SELECT pg_temp.ask(4, 'c38c0000-0000-4000-8000-000000000001', 'Both', 'BTH')$$, '22023', NULL, 'a team and a new name together are refused');
SELECT throws_ok($$SELECT pg_temp.ask(4, NULL, 'Fresh FC', 'TOOLONG')$$, '22023', NULL, 'a short name over five characters is refused');

-- Reading.
SELECT is(pg_temp.as_user(4, 'SELECT count(*)::text FROM public.captain_requests'), '1', 'an applicant reads only their own request');
SELECT is(pg_temp.as_user(5, 'SELECT count(*)::text FROM public.captain_requests'), '0', 'a captain reads no request');
SELECT is(pg_temp.as_user(1, 'SELECT count(*)::text FROM public.captain_requests'), '2', 'a dictator reads every request');
SELECT throws_ok($$SELECT pg_temp.as_user(4, $q$INSERT INTO public.captain_requests (season_id, user_id, application_id, new_name, new_short_name)
  SELECT season_id, user_id, id, 'Direct', 'DIR' FROM public.player_applications WHERE user_id = 'c3800000-0000-4000-8000-000000000004' RETURNING id::text$q$)$$,
  '42501', NULL, 'nobody writes a request directly');
SELECT is((pg_temp.as_user(2, $q$SELECT public.my_captain_request('c38b0000-0000-4000-8000-000000000001')::text$q$)::jsonb #>> '{choices,0,name}'), 'CR Reds',
  'the applicant''s choices are the teams they played for');

-- Withdrawing, the switch and the window.
SELECT lives_ok($$SELECT pg_temp.as_user(4, $q$SELECT public.withdraw_captain_request('c38b0000-0000-4000-8000-000000000001')::text$q$)$$, 'an applicant withdraws');
SELECT throws_ok($$SELECT pg_temp.as_user(4, $q$SELECT public.withdraw_captain_request('c38b0000-0000-4000-8000-000000000001')::text$q$)$$, 'P0002', NULL,
  'nothing is left to withdraw');
UPDATE public.season_registration_settings SET captain_applications = false WHERE season_id = 'c38b0000-0000-4000-8000-000000000001';
SELECT throws_ok($$SELECT pg_temp.ask(4, NULL, 'Fresh FC', 'FFC')$$, '22023', 'Captain applications are not open for this season', 'captain applications switched off');
UPDATE public.season_registration_settings SET captain_applications = true, closes_at = now() - interval '1 hour' WHERE season_id = 'c38b0000-0000-4000-8000-000000000001';
SELECT throws_ok($$SELECT pg_temp.ask(4, NULL, 'Fresh FC', 'FFC')$$, '22023', 'Registration has closed', 'a closed registration takes no request');
SELECT ok(EXISTS (SELECT 1 FROM public.audit_log WHERE table_name = 'captain_requests' AND action = 'insert' AND actor_id = 'c3800000-0000-4000-8000-000000000002'),
  'the request is audited with the applicant as actor');

SELECT * FROM finish();
ROLLBACK;
