-- Group: database (fantasy). Season fantasy settings: the scoreline and win/draw/loss types with their points,
-- the pick lock (earlier of kickoff and live), switching the game off and on, and who may change the settings.
-- Rolled back.
BEGIN;
SELECT plan(24);

CREATE TEMP TABLE _w AS
SELECT s.id AS season_id, e1.team_id AS ta, e2.team_id AS tb
FROM public.seasons s JOIN public.divisions d ON d.id = s.division_id AND d.slug = 'ridge-cup'
JOIN LATERAL (SELECT team_id FROM public.team_entries WHERE season_id = s.id ORDER BY id LIMIT 1) e1 ON true
JOIN LATERAL (SELECT team_id FROM public.team_entries WHERE season_id = s.id ORDER BY id OFFSET 1 LIMIT 1) e2 ON true
WHERE s.is_current;
INSERT INTO auth.users (id, aud, role, email, encrypted_password, created_at, updated_at)
SELECT ('e7000000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 'fs.user' || n || '@iiitkottayam.ac.in', '', now(), now()
FROM generate_series(1, 2) AS n;
INSERT INTO public.user_roles (user_id, role) VALUES ('e7000000-0000-4000-8000-000000000002', 'dictator');
INSERT INTO public.matches (id, home_team_id, away_team_id, season_id, status, date)
VALUES ('e7100000-0000-4000-8000-000000000001', (SELECT ta FROM _w), (SELECT tb FROM _w), (SELECT season_id FROM _w), 'scheduled', now() + interval '1 day'),
       ('e7100000-0000-4000-8000-000000000002', (SELECT ta FROM _w), (SELECT tb FROM _w), (SELECT season_id FROM _w), 'scheduled', now() + interval '2 days');

GRANT SELECT ON _w TO authenticated;
CREATE FUNCTION pg_temp.as_user(p_n integer, p_sql text)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', ('e7000000-0000-4000-8000-00000000000' || p_n)::uuid, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', ('e7000000-0000-4000-8000-00000000000' || p_n), true);
  SET LOCAL ROLE authenticated;
  EXECUTE p_sql INTO v;
  RESET ROLE;
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RAISE;
END;
$$;

-- Defaults keep the original points
SELECT is(public.fantasy_settings((SELECT season_id FROM _w))->>'exact_points', '300', 'a season with no settings uses the original points');
SELECT is(public.prediction_points(2, 1, NULL, '[]', '[]', 2, 1, NULL, NULL, public.fantasy_settings((SELECT season_id FROM _w))), 300, 'exact scoreline');
SELECT is(public.prediction_points(1, 0, NULL, '[]', '[]', 3, 1, NULL, NULL, public.fantasy_settings((SELECT season_id FROM _w))), 70, 'outcome less the goal difference');

-- Settings change the points
SELECT is(public.prediction_points(2, 1, NULL, '[]', '[]', 2, 1, NULL, NULL,
  '{"scoreline_enabled":true,"outcome_enabled":true,"exact_points":500,"outcome_points":100,"goal_penalty":10,"scorer_points":100,"assist_points":50}'), 500, 'exact points follow the setting');
SELECT is(public.prediction_points(1, 0, NULL, '[]', '[]', 3, 1, NULL, NULL,
  '{"scoreline_enabled":true,"outcome_enabled":false,"exact_points":300,"outcome_points":100,"goal_penalty":10,"scorer_points":100,"assist_points":50}'), -30, 'without the outcome type only the goal difference counts');
SELECT is(public.prediction_points(NULL, NULL, 'home', '[]', '[]', 3, 1, NULL, NULL,
  '{"scoreline_enabled":false,"outcome_enabled":true,"exact_points":300,"outcome_points":150,"goal_penalty":10,"scorer_points":100,"assist_points":50}'), 150, 'a right win/draw/loss call earns the outcome points');
SELECT is(public.prediction_points(NULL, NULL, 'draw', '[]', '[]', 3, 1, NULL, NULL,
  '{"scoreline_enabled":false,"outcome_enabled":true,"exact_points":300,"outcome_points":150,"goal_penalty":10,"scorer_points":100,"assist_points":50}'), 0, 'a wrong call earns nothing');

-- Who may save settings
SELECT throws_ok($$SELECT pg_temp.as_user(1, 'SELECT public.save_fantasy_settings((SELECT season_id FROM _w), true, ''{}''::jsonb)::text')$$,
  '42501', NULL, 'a normal user cannot change settings');
SELECT throws_ok($$SELECT pg_temp.as_user(2, 'SELECT public.save_fantasy_settings((SELECT season_id FROM _w), true, ''{"scoreline_enabled":false,"outcome_enabled":false,"exact_points":1,"outcome_points":1,"goal_penalty":1,"scorer_points":1,"assist_points":1}''::jsonb)::text')$$,
  '22023', NULL, 'at least one type stays on');
SELECT throws_ok($$SELECT pg_temp.as_user(2, 'SELECT public.save_fantasy_settings((SELECT season_id FROM _w), true, ''{"scoreline_enabled":true,"outcome_enabled":true,"exact_points":-5,"outcome_points":1,"goal_penalty":1,"scorer_points":1,"assist_points":1}''::jsonb)::text')$$,
  '22023', NULL, 'points are whole numbers from 0');

-- Scoreline type (the default): a pick is saved and changed until the lock
SELECT lives_ok($$INSERT INTO public.predictions (user_id, match_id, predicted_home_score, predicted_away_score) VALUES ('e7000000-0000-4000-8000-000000000001', 'e7100000-0000-4000-8000-000000000001', 1, 0)$$, 'the server key can insert');
DELETE FROM public.predictions;
SELECT lives_ok($$SELECT pg_temp.as_user(1, 'WITH i AS (INSERT INTO public.predictions (user_id, match_id, predicted_home_score, predicted_away_score) VALUES (''e7000000-0000-4000-8000-000000000001'', ''e7100000-0000-4000-8000-000000000001'', 1, 0) RETURNING 1) SELECT count(*)::text FROM i')$$,
  'a user saves a scoreline before kickoff');
SELECT lives_ok($$SELECT pg_temp.as_user(1, 'WITH u AS (UPDATE public.predictions SET predicted_home_score = 2 WHERE match_id = ''e7100000-0000-4000-8000-000000000001'' RETURNING 1) SELECT count(*)::text FROM u')$$,
  'and changes it before kickoff');
SELECT is((SELECT predicted_home_score FROM public.predictions WHERE match_id = 'e7100000-0000-4000-8000-000000000001'), 2, 'the change is stored');
SELECT throws_ok($$SELECT pg_temp.as_user(1, 'WITH i AS (INSERT INTO public.predictions (user_id, match_id, predicted_outcome) VALUES (''e7000000-0000-4000-8000-000000000001'', ''e7100000-0000-4000-8000-000000000002'', ''draw'') RETURNING 1) SELECT count(*)::text FROM i')$$,
  '22023', NULL, 'a scoreline season needs both scores');
SELECT is(pg_temp.as_user(1, 'WITH u AS (UPDATE public.predictions SET points_awarded = 999, status = ''graded'' WHERE match_id = ''e7100000-0000-4000-8000-000000000001'' RETURNING 1) SELECT count(*)::text FROM u'), '1', 'a user update of points is accepted but ignored');
SELECT is((SELECT points_awarded FROM public.predictions WHERE match_id = 'e7100000-0000-4000-8000-000000000001'), 0, 'players cannot give themselves points');

-- The lock: a delay past kickoff does not reopen, and live locks early
UPDATE public.matches SET date = now() - interval '5 minutes' WHERE id = 'e7100000-0000-4000-8000-000000000001';
SELECT throws_ok($$SELECT pg_temp.as_user(1, 'WITH u AS (UPDATE public.predictions SET predicted_home_score = 3 WHERE match_id = ''e7100000-0000-4000-8000-000000000001'' RETURNING 1) SELECT count(*)::text FROM u')$$,
  '22023', NULL, 'a late kickoff (still scheduled) is locked');
UPDATE public.matches SET status = 'live', date = now() + interval '1 hour' WHERE id = 'e7100000-0000-4000-8000-000000000002';
SELECT throws_ok($$SELECT pg_temp.as_user(1, 'WITH i AS (INSERT INTO public.predictions (user_id, match_id, predicted_home_score, predicted_away_score) VALUES (''e7000000-0000-4000-8000-000000000001'', ''e7100000-0000-4000-8000-000000000002'', 0, 0) RETURNING 1) SELECT count(*)::text FROM i')$$,
  '22023', NULL, 'a live match is locked even before its scheduled time');

-- Win/draw/loss season, and switching off and on
UPDATE public.matches SET status = 'scheduled', date = now() + interval '2 days' WHERE id = 'e7100000-0000-4000-8000-000000000002';
SELECT is(pg_temp.as_user(2, 'SELECT (public.save_fantasy_settings((SELECT season_id FROM _w), true, ''{"scoreline_enabled":false,"outcome_enabled":true,"exact_points":300,"outcome_points":120,"goal_penalty":10,"scorer_points":100,"assist_points":50}''::jsonb))->>''outcome_points''::text'),
  '120', 'a dictator saves the types and points');
SELECT lives_ok($$SELECT pg_temp.as_user(1, 'WITH i AS (INSERT INTO public.predictions (user_id, match_id, predicted_outcome) VALUES (''e7000000-0000-4000-8000-000000000001'', ''e7100000-0000-4000-8000-000000000002'', ''draw'') RETURNING 1) SELECT count(*)::text FROM i')$$,
  'a win/draw/loss season takes an outcome pick');
SELECT is((SELECT predicted_home_score FROM public.predictions WHERE match_id = 'e7100000-0000-4000-8000-000000000002'), NULL, 'and stores no scoreline');
SELECT pg_temp.as_user(2, 'SELECT (public.save_fantasy_settings((SELECT season_id FROM _w), false, public.fantasy_settings((SELECT season_id FROM _w))))::text');
SELECT throws_ok($$SELECT pg_temp.as_user(1, 'WITH u AS (UPDATE public.predictions SET predicted_outcome = ''home'' WHERE match_id = ''e7100000-0000-4000-8000-000000000002'' RETURNING 1) SELECT count(*)::text FROM u')$$,
  '22023', NULL, 'switched off, picks cannot change');
SELECT is((SELECT enabled || '/' || nav_visible FROM public.season_sections WHERE season_id = (SELECT season_id FROM _w) AND section_key = 'fantasy'), 'false/false',
  'switching off hides the navigation entry');

SELECT * FROM finish();
ROLLBACK;
