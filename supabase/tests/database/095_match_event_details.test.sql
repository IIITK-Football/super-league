-- Group: database (match-operations). Match event details (SL-120): how a goal was scored, missed penalties,
-- substitutions and the half-time event. Covers the constraints, the assigned scorer allowed and a captain refused, and
-- that none of the new kinds changes the score cache or the season statistics. Rolled back.
BEGIN;
SELECT plan(24);

SELECT has_column('public', 'match_events', 'detail', 'events say how a goal was scored');
SELECT col_is_null('public', 'match_events', 'team_id', 'team_id may be null (half time only)');

-- Fixture: two teams of the seeded current season, a live match, three roster players, a scorer and a captain -------
CREATE TEMP TABLE _w AS
SELECT s.id AS season_id, e1.team_id AS ta, e2.team_id AS tb, e1.id AS ea, e2.id AS eb
FROM public.seasons s JOIN public.divisions d ON d.id = s.division_id AND d.slug = 'ridge-cup'
JOIN LATERAL (SELECT id, team_id FROM public.team_entries WHERE season_id = s.id ORDER BY id LIMIT 1) e1 ON true
JOIN LATERAL (SELECT id, team_id FROM public.team_entries WHERE season_id = s.id ORDER BY id OFFSET 1 LIMIT 1) e2 ON true
WHERE s.is_current;
GRANT SELECT ON _w TO authenticated;
CREATE TEMP TABLE _p AS
SELECT (SELECT player_id FROM public.roster_memberships WHERE team_entry_id = (SELECT ea FROM _w) ORDER BY jersey_number, player_id LIMIT 1) AS a1,
       (SELECT player_id FROM public.roster_memberships WHERE team_entry_id = (SELECT ea FROM _w) ORDER BY jersey_number, player_id OFFSET 1 LIMIT 1) AS a2,
       (SELECT player_id FROM public.roster_memberships WHERE team_entry_id = (SELECT eb FROM _w) ORDER BY jersey_number, player_id LIMIT 1) AS b1;
GRANT SELECT ON _p TO authenticated;
-- A fresh player with no events yet in this season, so the statistics check sees only what this test records.
INSERT INTO public.players (id, first_name, last_name) VALUES
  ('e0950000-0000-4000-8000-0000000000aa', 'Sub', 'Only'), ('e0950000-0000-4000-8000-0000000000bb', 'Miss', 'Only');
INSERT INTO public.roster_memberships (player_id, team_entry_id, season_id, jersey_number)
SELECT 'e0950000-0000-4000-8000-0000000000aa'::uuid, ea, season_id, 98 FROM _w
UNION ALL SELECT 'e0950000-0000-4000-8000-0000000000bb'::uuid, eb, season_id, 98 FROM _w;
INSERT INTO public.matches (id, home_team_id, away_team_id, season_id, status, date) VALUES
  ('e0950000-0000-4000-8000-000000000001', (SELECT ta FROM _w), (SELECT tb FROM _w), (SELECT season_id FROM _w), 'live', now());
INSERT INTO auth.users (id, aud, role, email, encrypted_password, created_at, updated_at) VALUES
  ('e0950000-0000-4000-8000-000000000b01', 'authenticated', 'authenticated', 'details.scorer@iiitkottayam.ac.in', '', now(), now()),
  ('e0950000-0000-4000-8000-000000000b02', 'authenticated', 'authenticated', 'details.captain@iiitkottayam.ac.in', '', now(), now());
INSERT INTO public.user_roles (user_id, role) VALUES
  ('e0950000-0000-4000-8000-000000000b01', 'scorer'), ('e0950000-0000-4000-8000-000000000b02', 'captain');
INSERT INTO public.scorer_assignments (user_id, match_id) VALUES ('e0950000-0000-4000-8000-000000000b01', 'e0950000-0000-4000-8000-000000000001');
INSERT INTO public.captain_assignments (team_entry_id, user_id) VALUES ((SELECT ea FROM _w), 'e0950000-0000-4000-8000-000000000b02');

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
-- An event as the assigned scorer: (id suffix, team, kind, player, second player, detail, minute)
CREATE FUNCTION pg_temp.ev(p_id text, p_team uuid, p_kind text, p_player uuid, p_other uuid, p_detail text, p_minute int, p_user text DEFAULT 'e0950000-0000-4000-8000-000000000b01')
RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.as_user(p_user, format(
    'INSERT INTO public.match_events (id, match_id, team_id, kind, player_id, assist_player_id, detail, minute) VALUES (%L, %L, %L, %L, %L, %L, %L, %s) RETURNING id::text',
    'e0950000-0000-4000-8000-0000000c' || lpad(p_id, 4, '0'), 'e0950000-0000-4000-8000-000000000001', p_team, p_kind, p_player, p_other, p_detail, coalesce(p_minute::text, 'NULL')))
$$;
CREATE FUNCTION pg_temp.score() RETURNS text LANGUAGE sql AS
  $$SELECT home_score || '-' || away_score FROM public.matches WHERE id = 'e0950000-0000-4000-8000-000000000001'$$;

-- Goal detail ----------------------------------------------------------------------------------------------------------
SELECT lives_ok($$SELECT pg_temp.ev('1', (SELECT ta FROM _w), 'goal', (SELECT a1 FROM _p), NULL, 'penalty', 10)$$, 'the assigned scorer records a penalty goal');
SELECT is(pg_temp.score(), '1-0', 'a penalty goal counts like any goal');
SELECT throws_ok($$SELECT pg_temp.ev('2', (SELECT ta FROM _w), 'goal', (SELECT a1 FROM _p), NULL, 'volley', 11)$$, '23514', NULL, 'a goal detail is penalty, free_kick or header only');
SELECT throws_ok($$SELECT pg_temp.ev('3', (SELECT ta FROM _w), 'yellow', (SELECT a1 FROM _p), NULL, 'header', 12)$$, '23514', NULL, 'only a goal has a detail');

-- Missed penalty -------------------------------------------------------------------------------------------------------
SELECT lives_ok($$SELECT pg_temp.ev('4', (SELECT tb FROM _w), 'penalty_miss', 'e0950000-0000-4000-8000-0000000000bb', NULL, NULL, 20)$$, 'the scorer records a missed penalty');
SELECT throws_ok($$SELECT pg_temp.ev('5', (SELECT tb FROM _w), 'penalty_miss', NULL, NULL, NULL, 21)$$, '23514', NULL, 'a missed penalty needs its taker');
SELECT is(pg_temp.score(), '1-0', 'a missed penalty does not change the score');

-- Substitution ---------------------------------------------------------------------------------------------------------
SELECT lives_ok($$SELECT pg_temp.ev('6', (SELECT ta FROM _w), 'sub', (SELECT a2 FROM _p), 'e0950000-0000-4000-8000-0000000000aa', NULL, 30)$$, 'the scorer records a substitution');
SELECT throws_ok($$SELECT pg_temp.ev('7', (SELECT ta FROM _w), 'sub', (SELECT a2 FROM _p), NULL, NULL, 31)$$, '23514', NULL, 'a substitution needs the player coming on');
SELECT throws_ok($$SELECT pg_temp.ev('8', (SELECT ta FROM _w), 'sub', (SELECT a2 FROM _p), (SELECT a2 FROM _p), NULL, 31)$$, '23514', NULL, 'the player coming on is someone else');
SELECT throws_ok($$SELECT pg_temp.ev('9', (SELECT ta FROM _w), 'sub', (SELECT a2 FROM _p), (SELECT b1 FROM _p), NULL, 31)$$, '23514', NULL, 'the player coming on is on the same team''s roster');
SELECT throws_ok($$SELECT pg_temp.ev('10', (SELECT ta FROM _w), 'own_goal', (SELECT a2 FROM _p), (SELECT a1 FROM _p), NULL, 32)$$, '23514', NULL, 'an own goal still has no second player');
SELECT is(pg_temp.score(), '1-0', 'a substitution does not change the score');

-- Half time ------------------------------------------------------------------------------------------------------------
SELECT lives_ok($$SELECT pg_temp.ev('11', NULL, 'half_time', NULL, NULL, NULL, 45)$$, 'half time is an event of neither team');
SELECT throws_ok($$SELECT pg_temp.ev('12', NULL, 'half_time', NULL, NULL, NULL, 46)$$, '23505', NULL, 'one half time per match');
SELECT throws_ok($$SELECT pg_temp.ev('13', NULL, 'goal', NULL, NULL, NULL, 47)$$, '23514', NULL, 'every other event belongs to a team');
SELECT throws_ok($$SELECT pg_temp.ev('14', (SELECT ta FROM _w), 'half_time', NULL, NULL, NULL, 47)$$, '23514', NULL, 'half time belongs to no team');
SELECT is(pg_temp.score(), '1-0', 'half time does not change the score');

-- Who may record them --------------------------------------------------------------------------------------------------
SELECT throws_ok($$SELECT pg_temp.ev('15', (SELECT ta FROM _w), 'sub', (SELECT a1 FROM _p), (SELECT a2 FROM _p), NULL, 50, 'e0950000-0000-4000-8000-000000000b02')$$, '42501', NULL, 'a captain cannot record a substitution, even for their own team');

-- Statistics -----------------------------------------------------------------------------------------------------------
SELECT is((SELECT count(*)::int FROM public.season_player_stats WHERE player_id = 'e0950000-0000-4000-8000-0000000000aa'), 0,
  'a player whose only event is coming on as a substitute has no statistics line');
SELECT is((SELECT count(*)::int FROM public.season_player_stats WHERE player_id = 'e0950000-0000-4000-8000-0000000000bb'), 0,
  'a player whose only event is a missed penalty has no statistics line');
SELECT is((SELECT count(*)::int FROM public.match_events WHERE match_id = 'e0950000-0000-4000-8000-000000000001' AND voided_at IS NULL), 4,
  'the match holds the penalty goal, the miss, the substitution and half time');

SELECT * FROM finish();
ROLLBACK;
