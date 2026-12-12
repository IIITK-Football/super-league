-- Group: database (match-operations, auth-roles). The referee role (SL-125): a referee with a live assignment runs the
-- clock and books, corrects and voids yellow and red cards; every other event, a card turned into a goal, the match
-- row and another match are refused; no assignment, or an expired one, grants nothing; only a dictator assigns and
-- revokes, and the grant goes with the last assignment. Rolled back.
BEGIN;
SELECT plan(28);

-- Fixture: two matches of one season, a player on each side, a referee, a captain and a dictator --------------------
CREATE TEMP TABLE _w AS
SELECT s.id AS season_id, e1.team_id AS ta, e2.team_id AS tb,
  (SELECT player_id FROM public.roster_memberships WHERE team_entry_id = e1.id ORDER BY player_id LIMIT 1) AS pa,
  (SELECT player_id FROM public.roster_memberships WHERE team_entry_id = e2.id ORDER BY player_id LIMIT 1) AS pb
FROM public.seasons s JOIN public.divisions d ON d.id = s.division_id AND d.slug = 'ridge-cup'
JOIN LATERAL (SELECT id, team_id FROM public.team_entries WHERE season_id = s.id ORDER BY id LIMIT 1) e1 ON true
JOIN LATERAL (SELECT id, team_id FROM public.team_entries WHERE season_id = s.id ORDER BY id OFFSET 1 LIMIT 1) e2 ON true
WHERE s.is_current;
GRANT SELECT ON _w TO authenticated;
INSERT INTO public.matches (id, home_team_id, away_team_id, season_id, status, date) VALUES
  ('e1000000-0000-4000-8000-000000000001', (SELECT ta FROM _w), (SELECT tb FROM _w), (SELECT season_id FROM _w), 'scheduled', now()),
  ('e1000000-0000-4000-8000-000000000002', (SELECT ta FROM _w), (SELECT tb FROM _w), (SELECT season_id FROM _w), 'scheduled', now());
INSERT INTO auth.users (id, aud, role, email, encrypted_password, created_at, updated_at) VALUES
  ('e1000000-0000-4000-8000-000000000a01', 'authenticated', 'authenticated', 'ref.one@iiitkottayam.ac.in', '', now(), now()),
  ('e1000000-0000-4000-8000-000000000a02', 'authenticated', 'authenticated', 'ref.two@iiitkottayam.ac.in', '', now(), now()),
  ('e1000000-0000-4000-8000-000000000a03', 'authenticated', 'authenticated', 'ref.boss@iiitkottayam.ac.in', '', now(), now());
INSERT INTO public.user_roles (user_id, role) VALUES ('e1000000-0000-4000-8000-000000000a03', 'dictator');

CREATE FUNCTION pg_temp.as_user(p_user text, p_sql text)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', p_user, true);
  SET LOCAL ROLE authenticated;
  EXECUTE p_sql INTO v;
  RESET ROLE;
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RAISE;
END;
$$;
CREATE FUNCTION pg_temp.ref(p_sql text) RETURNS text LANGUAGE sql AS $$ SELECT pg_temp.as_user('e1000000-0000-4000-8000-000000000a01', p_sql) $$;
CREATE FUNCTION pg_temp.boss(p_sql text) RETURNS text LANGUAGE sql AS $$ SELECT pg_temp.as_user('e1000000-0000-4000-8000-000000000a03', p_sql) $$;
-- An event row insert as the referee, returning its id.
CREATE FUNCTION pg_temp.book(p_kind text, p_match text DEFAULT 'e1000000-0000-4000-8000-000000000001')
RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.ref(format('INSERT INTO public.match_events (match_id, team_id, kind, player_id, minute) VALUES (%L, %L, %L, %L, 12) RETURNING id::text',
    p_match, (SELECT ta FROM _w), p_kind, CASE WHEN p_kind = 'own_goal' OR p_kind = 'goal' THEN NULL ELSE (SELECT pa FROM _w) END))
$$;

-- Assignment: only a dictator ------------------------------------------------------------------------------------
SELECT throws_ok($$ SELECT pg_temp.ref('SELECT public.assign_referee(''e1000000-0000-4000-8000-000000000a01'', NULL, ''e1000000-0000-4000-8000-000000000001'')::text') $$,
  '42501', NULL, 'a person without the dictator role cannot assign a referee');
SELECT ok(pg_temp.ref('SELECT public.can_referee(''e1000000-0000-4000-8000-000000000001'')::text')::boolean = false,
  'no role and no assignment: no refereeing');
SELECT throws_ok($$ SELECT pg_temp.book('yellow') $$, '42501', NULL, 'without an assignment a card is refused');
SELECT throws_ok($$ SELECT pg_temp.boss('SELECT public.assign_referee(''e1000000-0000-4000-8000-000000000a01'', (SELECT season_id FROM _w), ''e1000000-0000-4000-8000-000000000001'')::text') $$,
  '22023', NULL, 'an assignment is a season or one match, not both');
SELECT throws_ok($$ SELECT pg_temp.boss('SELECT public.assign_referee(''e1000000-0000-4000-8000-000000000a01'', NULL, ''e1000000-0000-4000-8000-000000000001'', now() - interval ''1 hour'')::text') $$,
  '22023', NULL, 'an expiry in the past is refused');
SELECT lives_ok($$ SELECT pg_temp.boss('SELECT public.assign_referee(''e1000000-0000-4000-8000-000000000a01'', NULL, ''e1000000-0000-4000-8000-000000000001'')::text') $$,
  'a dictator assigns a referee to one match');
SELECT ok(EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = 'e1000000-0000-4000-8000-000000000a01' AND role = 'referee'),
  'the assignment grants the referee role');
SELECT is(pg_temp.ref('SELECT public.my_roles()::text'), '{referee}', 'my_roles names the referee role');
SELECT is(pg_temp.ref('SELECT count(*)::text FROM public.my_refereed_matches()'), '1', 'the referee lists their one match');
SELECT ok(EXISTS (SELECT 1 FROM public.audit_log WHERE table_name = 'referee_assignments' AND action = 'insert'),
  'the assignment is in the audit history');

-- The clock -----------------------------------------------------------------------------------------------------------
SELECT lives_ok($$ SELECT pg_temp.ref('SELECT public.match_clock(''e1000000-0000-4000-8000-000000000001'', ''start'', ''{"half_minutes": 20}'')::text') $$,
  'the referee kicks off');
SELECT is((SELECT period FROM public.matches WHERE id = 'e1000000-0000-4000-8000-000000000001'), 'first_half', 'the first half is on');
SELECT lives_ok($$ SELECT pg_temp.ref('SELECT public.match_clock(''e1000000-0000-4000-8000-000000000001'', ''end'')::text') $$,
  'the referee calls half time');
SELECT throws_ok($$ SELECT pg_temp.ref('SELECT public.match_clock(''e1000000-0000-4000-8000-000000000002'', ''start'')::text') $$,
  '42501', NULL, 'the clock of another match is refused');

-- Cards ---------------------------------------------------------------------------------------------------------------
CREATE TEMP TABLE _card (id uuid);
GRANT ALL ON _card TO authenticated;
INSERT INTO _card SELECT pg_temp.book('yellow')::uuid;
SELECT is((SELECT kind FROM public.match_events WHERE id = (SELECT id FROM _card)), 'yellow', 'the referee books a yellow card');
SELECT lives_ok($$ SELECT pg_temp.ref(format('UPDATE public.match_events SET kind = ''red'' WHERE id = %L RETURNING kind', (SELECT id FROM _card))) $$,
  'the referee corrects the yellow to a red');
SELECT throws_ok($$ SELECT pg_temp.ref(format('UPDATE public.match_events SET kind = ''goal'' WHERE id = %L RETURNING kind', (SELECT id FROM _card))) $$,
  '42501', NULL, 'a card cannot become a goal');
SELECT lives_ok($$ SELECT pg_temp.ref(format('UPDATE public.match_events SET voided_at = now(), void_reason = ''Wrong player'' WHERE id = %L RETURNING id::text', (SELECT id FROM _card))) $$,
  'the referee voids the card with a reason');
SELECT throws_ok($$ SELECT pg_temp.book('goal') $$, '42501', NULL, 'a goal is refused');
SELECT throws_ok($$ SELECT pg_temp.book('own_goal') $$, '42501', NULL, 'an own goal is refused');
SELECT throws_ok($$ SELECT pg_temp.book('penalty_miss') $$, '42501', NULL, 'a missed penalty is refused');
SELECT throws_ok($$ SELECT pg_temp.book('yellow', 'e1000000-0000-4000-8000-000000000002') $$, '42501', NULL, 'a card in another match is refused');

-- A scorer's goal is out of the referee's reach (the policy hides it from their update).
INSERT INTO public.match_events (id, match_id, team_id, kind, minute)
VALUES ('e1000000-0000-4000-8000-0000000000e1', 'e1000000-0000-4000-8000-000000000001', (SELECT ta FROM _w), 'goal', 5);
SELECT is(pg_temp.ref('WITH u AS (UPDATE public.match_events SET minute = 6 WHERE id = ''e1000000-0000-4000-8000-0000000000e1'' RETURNING 1) SELECT count(*)::text FROM u'),
  '0', 'a goal cannot be corrected or voided by the referee');
SELECT is(pg_temp.ref('WITH u AS (UPDATE public.matches SET status = ''completed'' WHERE id = ''e1000000-0000-4000-8000-000000000001'' RETURNING 1) SELECT count(*)::text FROM u'),
  '0', 'the referee cannot close the match by writing it');
SELECT throws_ok($$ SELECT pg_temp.ref('SELECT public.award_match_result(''e1000000-0000-4000-8000-000000000001'', ''walkover'', 3, 0, ''No show'')::text') $$,
  '42501', NULL, 'the referee cannot award a result');

-- Expiry and revocation ----------------------------------------------------------------------------------------------
UPDATE public.referee_assignments SET expires_at = now() - interval '1 minute' WHERE user_id = 'e1000000-0000-4000-8000-000000000a01';
SELECT ok(pg_temp.ref('SELECT public.can_referee(''e1000000-0000-4000-8000-000000000001'')::text')::boolean = false,
  'an expired assignment grants nothing');
SELECT lives_ok($$ SELECT pg_temp.boss(format('SELECT public.revoke_referee(%L)::text', (SELECT id FROM public.referee_assignments WHERE user_id = 'e1000000-0000-4000-8000-000000000a01'))) $$,
  'a dictator revokes the assignment');
SELECT ok(NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = 'e1000000-0000-4000-8000-000000000a01' AND role = 'referee'),
  'the grant goes with the last assignment');

SELECT * FROM finish();
ROLLBACK;
