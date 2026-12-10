-- Group: database. Approving and rejecting captain requests (20261212000001): one call approves a short list with a
-- result per row; each approval creates or reuses the team, creates the season's entry within the team limit, assigns
-- the captain (D-03 grant) and places them on the roster; a retry changes nothing; a team that already has a captain
-- needs review instead of a transfer; a refusal undoes everything for that row only; a rejection leaves the player's
-- registration untouched; only dictators decide. Rolled back.
BEGIN;
SELECT plan(30);

INSERT INTO auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
SELECT ('c3900000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'authenticated', 'authenticated',
  'ca.' || n || '@iiitkottayam.ac.in', '', now(), now(), now()
FROM generate_series(1, 11) AS n;
-- 1 dictator; 2 Ann returns with the Reds; 3 Ben asks for a new team; 4 Cat returns with the Blues, whose entry this season
-- already has captain 5; 6 Dan asks for a new team (over the limit); 7 Gil withdraws after asking; 8 Hal is rejected;
-- 9 and 10 both ask for "Echo FC"; 11 a scorer.
INSERT INTO public.user_roles (user_id, role) VALUES
  ('c3900000-0000-4000-8000-000000000001', 'dictator'), ('c3900000-0000-4000-8000-000000000005', 'captain'), ('c3900000-0000-4000-8000-000000000011', 'scorer');

INSERT INTO public.divisions (id, slug, name, visibility) VALUES ('c39a0000-0000-4000-8000-000000000001', 'ca-div', 'CA Division', 'public');
INSERT INTO public.seasons (id, division_id, slug, name, status, is_current, visibility) VALUES
  ('c39b0000-0000-4000-8000-000000000000', 'c39a0000-0000-4000-8000-000000000001', 'ca-0', 'CA 0', 'completed', false, 'public'),
  ('c39b0000-0000-4000-8000-000000000001', 'c39a0000-0000-4000-8000-000000000001', 'ca-1', 'CA 1', 'registration', true, 'public');
INSERT INTO public.season_sections (season_id, section_key, enabled) VALUES ('c39b0000-0000-4000-8000-000000000001', 'registration', true);
INSERT INTO public.season_registration_settings (season_id, opens_at, closes_at, max_teams, captain_applications)
VALUES ('c39b0000-0000-4000-8000-000000000001', now() - interval '1 day', now() + interval '1 day', 3, true);
INSERT INTO public.teams (id, name, short_name) VALUES
  ('c39c0000-0000-4000-8000-000000000001', 'CA Reds', 'RED'), ('c39c0000-0000-4000-8000-000000000002', 'CA Blues', 'BLU');
INSERT INTO public.team_entries (id, team_id, season_id) VALUES
  ('c39d0000-0000-4000-8000-000000000001', 'c39c0000-0000-4000-8000-000000000001', 'c39b0000-0000-4000-8000-000000000000'),
  ('c39d0000-0000-4000-8000-000000000002', 'c39c0000-0000-4000-8000-000000000002', 'c39b0000-0000-4000-8000-000000000000'),
  ('c39d0000-0000-4000-8000-000000000012', 'c39c0000-0000-4000-8000-000000000002', 'c39b0000-0000-4000-8000-000000000001');
INSERT INTO public.captain_assignments (team_entry_id, user_id) VALUES ('c39d0000-0000-4000-8000-000000000012', 'c3900000-0000-4000-8000-000000000005');
INSERT INTO public.players (id, first_name, last_name, user_id)
SELECT ('c3990000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'P' || n, 'Test', ('c3900000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid
FROM generate_series(2, 10) AS n WHERE n <> 5;
INSERT INTO public.roster_memberships (player_id, team_entry_id, season_id) VALUES
  ('c3990000-0000-4000-8000-000000000002', 'c39d0000-0000-4000-8000-000000000001', 'c39b0000-0000-4000-8000-000000000000'),
  ('c3990000-0000-4000-8000-000000000004', 'c39d0000-0000-4000-8000-000000000002', 'c39b0000-0000-4000-8000-000000000000');
INSERT INTO public.player_applications (id, season_id, user_id, player_id, status, submitted_at, positions, jersey)
SELECT ('c39e0000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'c39b0000-0000-4000-8000-000000000001',
  ('c3900000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, ('c3990000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid,
  'confirmed', now() - interval '1 hour', ARRAY['CM'], n
FROM generate_series(2, 10) AS n WHERE n <> 5;

CREATE FUNCTION pg_temp.as_user(p_n integer, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', ('c3900000-0000-4000-8000-0000000000' || lpad(p_n::text, 2, '0'))::uuid, 'role', 'authenticated')::text, true);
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
  SELECT pg_temp.as_user(p_n, format('SELECT public.request_captaincy(%L, %L, %L, %L, NULL)::text', 'c39b0000-0000-4000-8000-000000000001', p_team, p_name, p_short));
$$;
CREATE FUNCTION pg_temp.req(p_n integer) RETURNS uuid LANGUAGE sql AS $$
  SELECT id FROM public.captain_requests WHERE user_id = ('c3900000-0000-4000-8000-0000000000' || lpad(p_n::text, 2, '0'))::uuid;
$$;
CREATE FUNCTION pg_temp.approve(p_by integer, p_ns integer[]) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.as_user(p_by, format('SELECT public.approve_captain_requests(%L::uuid[], %L)::text',
    (SELECT array_agg(pg_temp.req(n) ORDER BY o) FROM unnest(p_ns) WITH ORDINALITY AS u(n, o)), 'c39b0000-0000-4000-8000-000000000001'))::jsonb;
$$;
CREATE FUNCTION pg_temp.entry_of(p_team text) RETURNS uuid LANGUAGE sql AS $$
  SELECT e.id FROM public.team_entries e JOIN public.teams t ON t.id = e.team_id WHERE t.name = p_team AND e.season_id = 'c39b0000-0000-4000-8000-000000000001';
$$;

SELECT pg_temp.ask(2, 'c39c0000-0000-4000-8000-000000000001', NULL, NULL);
SELECT pg_temp.ask(3, NULL, 'Bravo FC', 'BRV');
SELECT pg_temp.ask(4, 'c39c0000-0000-4000-8000-000000000002', NULL, NULL);
SELECT pg_temp.ask(6, NULL, 'Delta FC', 'DLT');
SELECT pg_temp.ask(7, NULL, 'Golf FC', 'GLF');
SELECT pg_temp.ask(8, NULL, 'Hotel FC', 'HTL');
SELECT pg_temp.ask(9, NULL, 'Echo FC', 'ECH');
SELECT pg_temp.ask(10, NULL, 'Echo FC', 'ECO');
UPDATE public.player_applications SET status = 'withdrawn' WHERE user_id = 'c3900000-0000-4000-8000-000000000007';

-- Who may decide.
SELECT throws_ok($$SELECT pg_temp.approve(2, ARRAY[2])$$, '42501', NULL, 'an applicant cannot approve');
SELECT throws_ok($$SELECT pg_temp.approve(5, ARRAY[2])$$, '42501', NULL, 'a captain cannot approve');
SELECT throws_ok($$SELECT pg_temp.approve(11, ARRAY[2])$$, '42501', NULL, 'a scorer cannot approve');
SELECT throws_ok($$SELECT pg_temp.as_user(5, format('SELECT public.reject_captain_requests(ARRAY[%L]::uuid[])::text', pg_temp.req(8)))$$, '42501', NULL,
  'a captain cannot reject');

-- One action, a result per row. The season holds the Blues already, so its limit of three leaves room for two more.
CREATE TEMP TABLE r AS SELECT pg_temp.approve(1, ARRAY[2, 3, 4, 6]) AS v;
SELECT is((SELECT string_agg(x ->> 'status', ',' ORDER BY o) FROM r, jsonb_array_elements(r.v) WITH ORDINALITY AS a(x, o)),
  'approved,approved,needs_review,refused', 'returning and new teams approved, the taken team needs review, the team over the limit is refused');
SELECT ok((SELECT (r.v -> 3 ->> 'reason') LIKE '%limit of 3 teams%' FROM r), 'the refusal names the team limit');

-- Ann: the returning team reused, a new entry, the assignment, the grant and the roster place.
SELECT is((SELECT count(*)::int FROM public.teams WHERE name = 'CA Reds'), 1, 'the returning team is reused, not copied');
SELECT is((SELECT ca.user_id FROM public.captain_assignments ca WHERE ca.team_entry_id = pg_temp.entry_of('CA Reds')), 'c3900000-0000-4000-8000-000000000002'::uuid,
  'Ann captains the Reds'' new entry');
SELECT ok(EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = 'c3900000-0000-4000-8000-000000000002' AND role = 'captain'), 'Ann gains the captain grant');
SELECT is((SELECT joined_via || ' ' || position || ' ' || jersey_number FROM public.roster_memberships WHERE player_id = 'c3990000-0000-4000-8000-000000000002'
           AND season_id = 'c39b0000-0000-4000-8000-000000000001'), 'captain CM 2', 'Ann is on the roster as its captain, with her position and number');
SELECT is((SELECT status || ' ' || (team_entry_id = pg_temp.entry_of('CA Reds'))::text FROM public.captain_requests WHERE id = pg_temp.req(2)), 'approved true',
  'the request records the entry');

-- Ben: a new team with its short name.
SELECT is((SELECT short_name FROM public.teams WHERE name = 'Bravo FC'), 'BRV', 'the new team is created with its short name');
SELECT ok(pg_temp.entry_of('Bravo FC') IS NOT NULL, 'the new team has an entry this season');

-- Cat: never a silent transfer.
SELECT is((SELECT status FROM public.captain_requests WHERE id = pg_temp.req(4)), 'needs_review', 'the stale request waits for review');
SELECT is((SELECT user_id FROM public.captain_assignments WHERE team_entry_id = 'c39d0000-0000-4000-8000-000000000012'), 'c3900000-0000-4000-8000-000000000005'::uuid,
  'the Blues keep their captain');
SELECT is((SELECT count(*)::int FROM public.roster_memberships WHERE player_id = 'c3990000-0000-4000-8000-000000000004' AND season_id = 'c39b0000-0000-4000-8000-000000000001'), 0,
  'the stale applicant is not placed');

-- Dan: the refusal undid the row.
SELECT is((SELECT status FROM public.captain_requests WHERE id = pg_temp.req(6)), 'pending', 'a refused row stays pending');
SELECT is((SELECT count(*)::int FROM public.teams WHERE name = 'Delta FC'), 0, 'a refused row leaves no team behind');

-- A retry leaves one result.
SELECT is((SELECT v -> 0 ->> 'status' FROM (SELECT pg_temp.approve(1, ARRAY[2]) AS v) x), 'approved', 'a retry reports the same approval');
SELECT is((SELECT count(*)::int FROM public.team_entries WHERE season_id = 'c39b0000-0000-4000-8000-000000000001'), 3, 'a retry adds no entry');
SELECT is((SELECT count(*)::int FROM public.captain_assignments WHERE user_id = 'c3900000-0000-4000-8000-000000000002'), 1, 'a retry adds no assignment');
SELECT is((SELECT count(*)::int FROM public.roster_memberships WHERE player_id = 'c3990000-0000-4000-8000-000000000002'), 2, 'a retry adds no roster place');

-- Raising the limit lets the refused row through; a withdrawn registration is refused; two requests for one new name.
UPDATE public.season_registration_settings SET max_teams = 10 WHERE season_id = 'c39b0000-0000-4000-8000-000000000001';
SELECT is((SELECT string_agg(x ->> 'status', ',' ORDER BY o) FROM jsonb_array_elements(pg_temp.approve(1, ARRAY[6, 7, 9, 10])) WITH ORDINALITY AS a(x, o)),
  'approved,refused,approved,needs_review', 'the limit raised, a withdrawn registration refused, a second claim on one new name held for review');
SELECT is((SELECT count(*)::int FROM public.teams WHERE name = 'Echo FC'), 1, 'one team per new name');

-- Rejection.
CREATE TEMP TABLE before_reject AS SELECT * FROM public.player_applications WHERE user_id = 'c3900000-0000-4000-8000-000000000008';
SELECT is((pg_temp.as_user(1, format('SELECT public.reject_captain_requests(ARRAY[%L, %L]::uuid[], %L)::text', pg_temp.req(8), pg_temp.req(2), 'Not this season')))::jsonb,
  jsonb_build_array(jsonb_build_object('id', pg_temp.req(8), 'status', 'rejected'),
    jsonb_build_object('id', pg_temp.req(2), 'status', 'refused', 'reason', 'This request was approved; revoke the captain instead')),
  'a pending request is rejected; an approved one is not');
SELECT is((SELECT reason FROM public.captain_requests WHERE id = pg_temp.req(8)), 'Not this season', 'the reason is kept');
SELECT ok((SELECT row(a.*)::text FROM public.player_applications a WHERE user_id = 'c3900000-0000-4000-8000-000000000008')
          = (SELECT row(b.*)::text FROM before_reject b), 'the rejected applicant''s registration is untouched');
SELECT is((pg_temp.approve(1, ARRAY[8])) -> 0 ->> 'status', 'refused', 'a rejected request cannot be approved');
SELECT is((pg_temp.as_user(1, $q$SELECT public.approve_captain_requests(ARRAY['c39f0000-0000-4000-8000-000000000000']::uuid[])::text$q$))::jsonb -> 0 ->> 'status',
  'not_found', 'an unknown request is reported, not raised');
SELECT ok(EXISTS (SELECT 1 FROM public.audit_log WHERE table_name = 'captain_assignments' AND action = 'insert' AND actor_id = 'c3900000-0000-4000-8000-000000000001'),
  'the assignment is audited with the dictator as actor');

SELECT * FROM finish();
ROLLBACK;
