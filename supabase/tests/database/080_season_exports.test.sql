-- Group: database. The season integrity report and the export record (20261222000000): a dictator reads each finding
-- with its affected records; a clean season reports nothing; a captain and a normal user are refused both; an export is
-- recorded in the audit history with its kind, rows and filters and cannot be altered. Rolled back.
BEGIN;
SELECT plan(17);

INSERT INTO auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
SELECT ('c8000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'authenticated', 'authenticated',
  'ex.' || n || '@iiitkottayam.ac.in', '', now(), now(), now()
FROM generate_series(1, 8) AS n;
-- 1 dictator, 2 captain, 3 normal; 4 and 5 and 6 applicants; 7 account holding a player another application claims.
INSERT INTO public.user_roles (user_id, role) VALUES ('c8000000-0000-4000-8000-000000000001', 'dictator'), ('c8000000-0000-4000-8000-000000000002', 'captain');
INSERT INTO public.divisions (id, slug, name, visibility) VALUES ('c80a0000-0000-4000-8000-000000000001', 'ex-div', 'Export Division', 'public');
INSERT INTO public.seasons (id, division_id, slug, name, status, is_current, visibility) VALUES
  ('c80b0000-0000-4000-8000-000000000001', 'c80a0000-0000-4000-8000-000000000001', 'ex-1', 'EX 1', 'active', true, 'public'),
  ('c80b0000-0000-4000-8000-000000000002', 'c80a0000-0000-4000-8000-000000000001', 'ex-2', 'EX 2', 'planned', false, 'public');
INSERT INTO public.teams (id, name) VALUES
  ('c80c0000-0000-4000-8000-000000000001', 'EX Ones'), ('c80c0000-0000-4000-8000-000000000002', 'EX Twos'), ('c80c0000-0000-4000-8000-000000000003', 'EX Outsiders');
INSERT INTO public.team_entries (id, team_id, season_id) VALUES
  ('c80d0000-0000-4000-8000-000000000001', 'c80c0000-0000-4000-8000-000000000001', 'c80b0000-0000-4000-8000-000000000001'),
  ('c80d0000-0000-4000-8000-000000000002', 'c80c0000-0000-4000-8000-000000000002', 'c80b0000-0000-4000-8000-000000000001');
INSERT INTO public.players (id, first_name, last_name, user_id) VALUES
  ('c8090000-0000-4000-8000-000000000004', 'Ann', 'Four', 'c8000000-0000-4000-8000-000000000004'),
  ('c8090000-0000-4000-8000-000000000005', 'Bea', 'Five', 'c8000000-0000-4000-8000-000000000005'),
  ('c8090000-0000-4000-8000-000000000006', 'Cy', 'Six', NULL),
  ('c8090000-0000-4000-8000-000000000007', 'Di', 'Seven', 'c8000000-0000-4000-8000-000000000007');
INSERT INTO public.player_applications (id, season_id, user_id, player_id, status, submitted_at, legal_name, roll_number, phone) VALUES
  -- Ann: complete and confirmed, on a team.
  ('c8080000-0000-4000-8000-000000000004', 'c80b0000-0000-4000-8000-000000000001', 'c8000000-0000-4000-8000-000000000004', 'c8090000-0000-4000-8000-000000000004', 'confirmed', now(), 'Ann Four', '2024bcs0004', '+911'),
  -- Bea: confirmed with no mobile, same roll number as Cy, not on a team.
  ('c8080000-0000-4000-8000-000000000005', 'c80b0000-0000-4000-8000-000000000001', 'c8000000-0000-4000-8000-000000000005', 'c8090000-0000-4000-8000-000000000005', 'confirmed', now(), 'Bea Five', '2024bcs0009', NULL),
  -- Account 6 claims Di's player (linked to account 7) and shares Bea's roll number.
  ('c8080000-0000-4000-8000-000000000006', 'c80b0000-0000-4000-8000-000000000001', 'c8000000-0000-4000-8000-000000000006', 'c8090000-0000-4000-8000-000000000007', 'confirmed', now(), 'Cy Six', '2024BCS0009', '+916');
INSERT INTO public.roster_memberships (player_id, team_entry_id, season_id, joined_via) VALUES
  ('c8090000-0000-4000-8000-000000000004', 'c80d0000-0000-4000-8000-000000000001', 'c80b0000-0000-4000-8000-000000000001', 'dictator'),
  ('c8090000-0000-4000-8000-000000000006', 'c80d0000-0000-4000-8000-000000000002', 'c80b0000-0000-4000-8000-000000000001', 'dictator');
SET LOCAL sl.score_writer = 'on'; -- scores follow events; the report exists for data that drifted
-- Matches: a clean 1-0; a 3-0 with one goal event; a 0-0 with a goal event; one with a team outside the season; a live one with no away team.
INSERT INTO public.matches (id, season_id, home_team_id, away_team_id, home_score, away_score, status, date) VALUES
  ('c8070000-0000-4000-8000-000000000001', 'c80b0000-0000-4000-8000-000000000001', 'c80c0000-0000-4000-8000-000000000001', 'c80c0000-0000-4000-8000-000000000002', 1, 0, 'completed', now()),
  ('c8070000-0000-4000-8000-000000000002', 'c80b0000-0000-4000-8000-000000000001', 'c80c0000-0000-4000-8000-000000000001', 'c80c0000-0000-4000-8000-000000000002', 3, 0, 'completed', now()),
  ('c8070000-0000-4000-8000-000000000003', 'c80b0000-0000-4000-8000-000000000001', 'c80c0000-0000-4000-8000-000000000001', 'c80c0000-0000-4000-8000-000000000002', 0, 0, 'completed', now()),
  ('c8070000-0000-4000-8000-000000000004', 'c80b0000-0000-4000-8000-000000000001', 'c80c0000-0000-4000-8000-000000000001', 'c80c0000-0000-4000-8000-000000000003', 0, 0, 'scheduled', now()),
  ('c8070000-0000-4000-8000-000000000005', 'c80b0000-0000-4000-8000-000000000001', 'c80c0000-0000-4000-8000-000000000001', NULL, 0, 0, 'live', now());
SET LOCAL session_replication_role = replica; -- the event guards refuse this data; it is the drift being reported
INSERT INTO public.match_events (match_id, team_id, kind, player_id) VALUES
  ('c8070000-0000-4000-8000-000000000001', 'c80c0000-0000-4000-8000-000000000001', 'goal', 'c8090000-0000-4000-8000-000000000004'),
  ('c8070000-0000-4000-8000-000000000002', 'c80c0000-0000-4000-8000-000000000001', 'goal', 'c8090000-0000-4000-8000-000000000004'),
  ('c8070000-0000-4000-8000-000000000003', 'c80c0000-0000-4000-8000-000000000001', 'goal', 'c8090000-0000-4000-8000-000000000004'),
  ('c8070000-0000-4000-8000-000000000001', 'c80c0000-0000-4000-8000-000000000001', 'yellow', 'c8090000-0000-4000-8000-000000000005');
-- A card for a team that is not in the match (older data; the guard now refuses it), by a player with no place this season.
UPDATE public.match_events SET team_id = 'c80c0000-0000-4000-8000-000000000003' WHERE kind = 'yellow';
SET LOCAL session_replication_role = origin;

SET LOCAL sl.score_writer = 'off';

CREATE FUNCTION pg_temp.as_user(p_n integer, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', ('c8000000-0000-4000-8000-0000000000' || lpad(p_n::text, 2, '0'))::uuid, 'role', 'authenticated')::text, true);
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
CREATE FUNCTION pg_temp.report(p_season text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.as_user(1, format($q$SELECT COALESCE(jsonb_object_agg(code, jsonb_build_object('severity', severity, 'total', total, 'records', records)), '{}')::text
    FROM public.season_integrity_findings(%L)$q$, p_season))::jsonb;
$$;
CREATE FUNCTION pg_temp.finding(p_code text, p_field text) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.report('c80b0000-0000-4000-8000-000000000001') -> p_code ->> p_field;
$$;

SELECT is(pg_temp.finding('incomplete_registration', 'total'), '1', 'a confirmed registration without a mobile is incomplete');
SELECT ok((pg_temp.report('c80b0000-0000-4000-8000-000000000001') #>> '{incomplete_registration,records,0,label}') LIKE '%mobile missing%', 'and says what is missing');
SELECT is(pg_temp.finding('duplicate_roll_number', 'total'), '2', 'one roll number on two registrations lists both (case ignored)');
SELECT is(pg_temp.finding('link_conflict', 'total'), '1', 'a registration claiming a player linked to another account is a conflict');
SELECT is(pg_temp.finding('confirmed_not_placed', 'severity'), 'note', 'confirmed and not on a team is a note');
SELECT is(pg_temp.finding('roster_not_registered', 'total'), '1', 'a roster place without a confirmed registration is noted');
SELECT is(pg_temp.finding('match_team_missing', 'total'), '1', 'a live match without a team is a problem');
SELECT is(pg_temp.finding('match_team_not_entered', 'total'), '1', 'a team that is not entered in the season is a problem');
SELECT is(pg_temp.finding('event_wrong_team', 'total'), '1', 'an event for a team not in its match is a problem');
SELECT is(pg_temp.finding('event_player_not_rostered', 'total'), '1', 'an event by a player with no team this season is a note');
SELECT is(pg_temp.finding('score_above_events', 'total'), '1', 'a score above its events (3-0 with one goal) is a note');
SELECT is(pg_temp.finding('score_below_events', 'total'), '1', 'events above the score (0-0 with a goal) is a problem');
SELECT is(pg_temp.report('c80b0000-0000-4000-8000-000000000002'), '{}'::jsonb, 'an empty season reports nothing');

SELECT throws_ok($$SELECT pg_temp.as_user(2, $q$SELECT count(*)::text FROM public.season_integrity_findings('c80b0000-0000-4000-8000-000000000001')$q$)$$, '42501', NULL,
  'a captain cannot read the report');
SELECT throws_ok($$SELECT pg_temp.as_user(3, $q$SELECT public.record_season_export('c80b0000-0000-4000-8000-000000000001', 'rosters', 'csv', 2, '{}')::text$q$)$$, '42501', NULL,
  'a normal user cannot record an export');
SELECT lives_ok($$SELECT pg_temp.as_user(1, $q$SELECT public.record_season_export('c80b0000-0000-4000-8000-000000000001', 'registrations', 'csv', 3, '{"status":"confirmed"}')::text$q$)$$,
  'a dictator records an export');
SELECT is((SELECT changes ->> 'kind' || ' ' || (changes ->> 'rows') || ' ' || (changes #>> '{filters,status}') FROM public.audit_log WHERE table_name = 'season_exports' ORDER BY id DESC LIMIT 1),
  'registrations 3 confirmed', 'the history holds the kind, the rows and the filters');

SELECT * FROM finish();
ROLLBACK;
