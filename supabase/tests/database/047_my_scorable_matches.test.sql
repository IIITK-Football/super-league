-- Group: database (match-operations). my_scorable_matches (20261212000000) lists every match the caller may score,
-- across divisions and seasons, by the same rule as can_score: a dictator has every match of each division's current
-- season; a scorer the matches of their live assignments (one match, or a whole season); an expired or removed
-- assignment, an assignment without the grant, a captain and a normal account have none; anonymous callers cannot
-- call it. Rolled back.
BEGIN;
SELECT plan(9);

CREATE TEMP TABLE _w AS
SELECT s.id AS season_id, e1.team_id AS ta, e2.team_id AS tb
FROM public.seasons s JOIN public.divisions d ON d.id = s.division_id AND d.slug = 'ridge-cup'
JOIN LATERAL (SELECT team_id FROM public.team_entries WHERE season_id = s.id ORDER BY id LIMIT 1) e1 ON true
JOIN LATERAL (SELECT team_id FROM public.team_entries WHERE season_id = s.id ORDER BY id OFFSET 1 LIMIT 1) e2 ON true
WHERE s.is_current;
INSERT INTO public.matches (id, home_team_id, away_team_id, season_id, status, date) VALUES
  ('e4730000-0000-4000-8000-000000000001', (SELECT ta FROM _w), (SELECT tb FROM _w), (SELECT season_id FROM _w), 'live', now()),
  ('e4730000-0000-4000-8000-000000000002', (SELECT tb FROM _w), (SELECT ta FROM _w), (SELECT season_id FROM _w), 'scheduled', now() + interval '1 day');

-- 1 normal, 2 captain, 3 scorer of match 1, 4 season scorer, 5 expired scorer, 6 dictator, 7 assignment without the grant
INSERT INTO auth.users (id, aud, role, email, encrypted_password, created_at, updated_at)
SELECT ('e47b0000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 'sm.user' || n || '@iiitkottayam.ac.in', '', now(), now()
FROM generate_series(1, 7) AS n;
INSERT INTO public.user_roles (user_id, role) VALUES
  ('e47b0000-0000-4000-8000-000000000002', 'captain'), ('e47b0000-0000-4000-8000-000000000003', 'scorer'),
  ('e47b0000-0000-4000-8000-000000000004', 'scorer'), ('e47b0000-0000-4000-8000-000000000005', 'scorer'),
  ('e47b0000-0000-4000-8000-000000000006', 'dictator');
INSERT INTO public.scorer_assignments (user_id, match_id, season_id, expires_at) VALUES
  ('e47b0000-0000-4000-8000-000000000003', 'e4730000-0000-4000-8000-000000000001', NULL, now() + interval '1 day'),
  ('e47b0000-0000-4000-8000-000000000004', NULL, (SELECT season_id FROM _w), NULL),
  ('e47b0000-0000-4000-8000-000000000005', 'e4730000-0000-4000-8000-000000000001', NULL, now() - interval '1 hour'),
  ('e47b0000-0000-4000-8000-000000000007', 'e4730000-0000-4000-8000-000000000001', NULL, NULL);

CREATE FUNCTION pg_temp.ids(p_n integer)
RETURNS uuid[] LANGUAGE plpgsql AS $$
DECLARE v uuid[];
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', ('e47b0000-0000-4000-8000-00000000000' || p_n)::uuid, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT coalesce(array_agg(m.id ORDER BY m.id), '{}') INTO v FROM public.my_scorable_matches() AS m;
  RESET ROLE;
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RAISE;
END;
$$;

SELECT is(pg_temp.ids(3), ARRAY['e4730000-0000-4000-8000-000000000001'::uuid], 'a match scorer has exactly the assigned match');
SELECT is(pg_temp.ids(4), (SELECT array_agg(id ORDER BY id) FROM public.matches WHERE season_id = (SELECT season_id FROM _w)), 'a season scorer has every match of the season');
SELECT is(pg_temp.ids(6), (SELECT array_agg(m.id ORDER BY m.id) FROM public.matches m JOIN public.seasons s ON s.id = m.season_id WHERE s.is_current),
  'a dictator has every match of each current season');
SELECT is(pg_temp.ids(5), '{}'::uuid[], 'an expired assignment gives nothing');
SELECT is(pg_temp.ids(7), '{}'::uuid[], 'an assignment without the scorer grant gives nothing');
SELECT is(pg_temp.ids(2), '{}'::uuid[], 'a captain has no match to score');
SELECT is(pg_temp.ids(1), '{}'::uuid[], 'a normal account has no match to score');
DELETE FROM public.scorer_assignments WHERE user_id = 'e47b0000-0000-4000-8000-000000000003';
SELECT is(pg_temp.ids(3), '{}'::uuid[], 'a removed assignment gives nothing');
SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT * FROM public.my_scorable_matches()$$, '42501', NULL, 'an anonymous caller cannot list scorable matches');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
