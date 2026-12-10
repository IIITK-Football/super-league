-- Group: database (match-operations). The scorer owns the final result of an assigned match (20261212000000): a
-- dictator, a scorer assigned to the match and a season scorer award or clear a walkover or forfeit; an expired, an
-- ungranted or another match's scorer, a captain, a normal account and an anonymous visitor are refused. Creating an
-- awarded fixture stays with dictators, shootout totals stay a scorer's, the result columns stay closed to direct
-- writes, and a correction after grading still flags the regrade. Rolled back.
BEGIN;
SELECT plan(20);

CREATE TEMP TABLE _w AS
SELECT s.id AS season_id, e1.team_id AS ta, e2.team_id AS tb
FROM public.seasons s JOIN public.divisions d ON d.id = s.division_id AND d.slug = 'ridge-cup'
JOIN LATERAL (SELECT team_id FROM public.team_entries WHERE season_id = s.id ORDER BY id LIMIT 1) e1 ON true
JOIN LATERAL (SELECT team_id FROM public.team_entries WHERE season_id = s.id ORDER BY id OFFSET 1 LIMIT 1) e2 ON true
WHERE s.is_current;
GRANT SELECT ON _w TO authenticated, anon;
INSERT INTO public.matches (id, home_team_id, away_team_id, season_id, status, date) VALUES
  ('e4630000-0000-4000-8000-000000000001', (SELECT ta FROM _w), (SELECT tb FROM _w), (SELECT season_id FROM _w), 'live', now()),
  ('e4630000-0000-4000-8000-000000000002', (SELECT tb FROM _w), (SELECT ta FROM _w), (SELECT season_id FROM _w), 'scheduled', now() + interval '1 day'),
  ('e4630000-0000-4000-8000-000000000003', (SELECT ta FROM _w), (SELECT tb FROM _w), (SELECT season_id FROM _w), 'completed', now() - interval '1 day');

-- 1 normal, 2 captain, 3 scorer of match 1, 4 season scorer, 5 expired scorer of match 1, 6 dictator,
-- 7 assignment to match 1 without the scorer grant
INSERT INTO auth.users (id, aud, role, email, encrypted_password, created_at, updated_at)
SELECT ('e46b0000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 'fr.user' || n || '@iiitkottayam.ac.in', '', now(), now()
FROM generate_series(1, 7) AS n;
INSERT INTO public.user_roles (user_id, role) VALUES
  ('e46b0000-0000-4000-8000-000000000002', 'captain'), ('e46b0000-0000-4000-8000-000000000003', 'scorer'),
  ('e46b0000-0000-4000-8000-000000000004', 'scorer'), ('e46b0000-0000-4000-8000-000000000005', 'scorer'),
  ('e46b0000-0000-4000-8000-000000000006', 'dictator');
INSERT INTO public.scorer_assignments (user_id, match_id, season_id, expires_at) VALUES
  ('e46b0000-0000-4000-8000-000000000003', 'e4630000-0000-4000-8000-000000000001', NULL, NULL),
  ('e46b0000-0000-4000-8000-000000000004', NULL, (SELECT season_id FROM _w), NULL),
  ('e46b0000-0000-4000-8000-000000000005', 'e4630000-0000-4000-8000-000000000001', NULL, now() - interval '1 hour'),
  ('e46b0000-0000-4000-8000-000000000007', 'e4630000-0000-4000-8000-000000000001', NULL, NULL);

CREATE FUNCTION pg_temp.as_user(p_n integer, p_sql text)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  IF p_n IS NOT NULL THEN
    PERFORM set_config('request.jwt.claims', json_build_object('sub', ('e46b0000-0000-4000-8000-00000000000' || p_n)::uuid, 'role', 'authenticated')::text, true);
    SET LOCAL ROLE authenticated;
  ELSE
    PERFORM set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
    SET LOCAL ROLE anon;
  END IF;
  EXECUTE p_sql INTO v;
  RESET ROLE;
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RAISE;
END;
$$;
CREATE FUNCTION pg_temp.award(p_n integer, p_match integer, p_kind text, p_home integer, p_away integer, p_reason text) RETURNS text LANGUAGE sql AS
  $$SELECT pg_temp.as_user(p_n, format('SELECT public.award_match_result(%L, %L, %s, %s, %L)::text', 'e4630000-0000-4000-8000-00000000000' || p_match, p_kind, p_home, p_away, p_reason))$$;
CREATE FUNCTION pg_temp.result(p_match integer) RETURNS text LANGUAGE sql AS
  $$SELECT status || ':' || result_kind || ':' || home_score || '-' || away_score FROM public.matches WHERE id = ('e4630000-0000-4000-8000-00000000000' || p_match)::uuid$$;
CREATE FUNCTION pg_temp.version(p_match integer) RETURNS integer LANGUAGE sql AS
  $$SELECT events_version FROM public.matches WHERE id = ('e4630000-0000-4000-8000-00000000000' || p_match)::uuid$$;

-- Allowed ------------------------------------------------------------------------------------------------------------
CREATE TEMP TABLE _v AS SELECT pg_temp.version(1) AS before;
SELECT lives_ok($$SELECT pg_temp.award(3, 1, 'walkover', 3, 0, 'away side did not turn up')$$, 'the match''s scorer awards a walkover');
SELECT is(pg_temp.result(1), 'completed:walkover:3-0', 'the awarded result is stored and completes the match');
SELECT is(pg_temp.version(1), (SELECT before + 1 FROM _v), 'an award counts as a change to the result (events_version)');
SELECT lives_ok($$SELECT pg_temp.award(3, 1, 'played', 0, 0, '')$$, 'the scorer clears the award');
SELECT is(pg_temp.result(1), 'completed:played:0-0', 'a cleared award is played again, scored from its events');
SELECT lives_ok($$SELECT pg_temp.award(4, 2, 'forfeit', 0, 3, 'ineligible player')$$, 'a season scorer awards a forfeit on any match of the season');
SELECT is(pg_temp.result(2), 'completed:forfeit:0-3', 'the forfeit is stored with its own score');
SELECT lives_ok($$SELECT pg_temp.award(6, 2, 'played', 0, 0, '')$$, 'a dictator corrects any result');

-- Refused ------------------------------------------------------------------------------------------------------------
SELECT throws_ok($$SELECT pg_temp.award(3, 2, 'walkover', 3, 0, 'x')$$, '42501', NULL, 'a scorer cannot award another match''s result');
SELECT throws_ok($$SELECT pg_temp.award(5, 1, 'walkover', 3, 0, 'x')$$, '42501', NULL, 'an expired assignment awards nothing');
SELECT throws_ok($$SELECT pg_temp.award(7, 1, 'walkover', 3, 0, 'x')$$, '42501', NULL, 'an assignment without the scorer grant awards nothing');
SELECT throws_ok($$SELECT pg_temp.award(2, 1, 'walkover', 3, 0, 'x')$$, '42501', NULL, 'a captain cannot award a result');
SELECT throws_ok($$SELECT pg_temp.award(1, 1, 'walkover', 3, 0, 'x')$$, '42501', NULL, 'a normal account cannot award a result');
SELECT throws_ok($$SELECT pg_temp.award(NULL, 1, 'walkover', 3, 0, 'x')$$, '42501', NULL, 'an anonymous visitor cannot award a result');
SELECT throws_ok($$SELECT pg_temp.as_user(4, format('SELECT id::text FROM public.create_awarded_match(%L, %L, %L, now(), NULL, %L, 3, 0, %L)', (SELECT season_id FROM _w), (SELECT ta FROM _w), (SELECT tb FROM _w), 'walkover', 'x'))$$,
  '42501', NULL, 'creating an awarded fixture stays with dictators');
SELECT throws_ok($$SELECT pg_temp.as_user(3, $q$UPDATE public.matches SET result_kind = 'walkover' WHERE id = 'e4630000-0000-4000-8000-000000000001' RETURNING 'x'$q$)$$,
  '42501', NULL, 'the result columns stay closed to direct writes');
INSERT INTO public.match_events (match_id, team_id, kind, minute) VALUES ('e4630000-0000-4000-8000-000000000001', (SELECT ta FROM _w), 'goal', 10);
SELECT throws_ok($$SELECT pg_temp.award(3, 1, 'walkover', 3, 0, 'x')$$, '23514', NULL, 'a match with goal events is not awarded until they are voided');

-- Shootout and regrade -----------------------------------------------------------------------------------------------
-- A shootout follows a level score (the penalty rule of 20261213000000), so the away side levels it first.
INSERT INTO public.match_events (match_id, team_id, kind, minute) VALUES ('e4630000-0000-4000-8000-000000000001', (SELECT tb FROM _w), 'goal', 20);
SELECT is(pg_temp.as_user(3, $q$UPDATE public.matches SET home_penalties = 4, away_penalties = 3 WHERE id = 'e4630000-0000-4000-8000-000000000001' RETURNING home_penalties || '-' || away_penalties$q$), '4-3', 'the scorer corrects the shootout totals');
INSERT INTO public.scorer_assignments (user_id, match_id) VALUES ('e46b0000-0000-4000-8000-000000000003', 'e4630000-0000-4000-8000-000000000003');
INSERT INTO public.predictions (user_id, match_id, predicted_home_score, predicted_away_score, points_awarded, status, graded_events_version)
VALUES ('e46b0000-0000-4000-8000-000000000001', 'e4630000-0000-4000-8000-000000000003', 0, 0, 100, 'graded', pg_temp.version(3));
UPDATE public.matches SET is_graded = true WHERE id = 'e4630000-0000-4000-8000-000000000003';
SELECT lives_ok($$SELECT pg_temp.award(3, 3, 'walkover', 3, 0, 'result corrected after the match')$$, 'the scorer corrects a graded match''s result');
SELECT ok('e4630000-0000-4000-8000-000000000003'::uuid IN (SELECT public.matches_needing_regrade((SELECT season_id FROM _w))), 'the corrected graded match is flagged for a regrade');

SELECT * FROM finish();
ROLLBACK;
