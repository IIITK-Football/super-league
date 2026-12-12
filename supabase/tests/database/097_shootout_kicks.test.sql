-- Group: database (match-operations). A penalty shoot-out kick by kick (SL-121): the totals equal the scored kicks that
-- stand, through a correction and a removal; kicks never count as goals or statistics; a kick needs a level match, a
-- taker and its own turn; totals entered by hand stay on a match without kicks and cannot be changed by hand while a
-- kick stands; a captain and a normal user are refused. Rolled back.
BEGIN;
SELECT plan(31);

SELECT has_column('public', 'match_events', 'kick_order', 'a kick has its place in the order');
SELECT has_column('public', 'match_events', 'kick_scored', 'a kick says whether it went in');

-- Fixture: two teams of the seeded current season, a level match, two players a side, a scorer, a captain, a user ---
CREATE TEMP TABLE _w AS
SELECT s.id AS season_id, e1.team_id AS ta, e2.team_id AS tb, e1.id AS ea, e2.id AS eb
FROM public.seasons s JOIN public.divisions d ON d.id = s.division_id AND d.slug = 'ridge-cup'
JOIN LATERAL (SELECT id, team_id FROM public.team_entries WHERE season_id = s.id ORDER BY id LIMIT 1) e1 ON true
JOIN LATERAL (SELECT id, team_id FROM public.team_entries WHERE season_id = s.id ORDER BY id OFFSET 1 LIMIT 1) e2 ON true
WHERE s.is_current;
GRANT SELECT ON _w TO authenticated;
-- Fresh players with no events, so the statistics check sees only the kicks.
INSERT INTO public.players (id, first_name, last_name) VALUES
  ('e0970000-0000-4000-8000-0000000000a1', 'Kick', 'Home'), ('e0970000-0000-4000-8000-0000000000a2', 'Kick', 'Home Two'),
  ('e0970000-0000-4000-8000-0000000000b1', 'Kick', 'Away');
INSERT INTO public.roster_memberships (player_id, team_entry_id, season_id, jersey_number)
SELECT 'e0970000-0000-4000-8000-0000000000a1'::uuid, ea, season_id, 97 FROM _w
UNION ALL SELECT 'e0970000-0000-4000-8000-0000000000a2'::uuid, ea, season_id, 96 FROM _w
UNION ALL SELECT 'e0970000-0000-4000-8000-0000000000b1'::uuid, eb, season_id, 97 FROM _w;
INSERT INTO public.matches (id, home_team_id, away_team_id, season_id, status, date) VALUES
  ('e0970000-0000-4000-8000-000000000001', (SELECT ta FROM _w), (SELECT tb FROM _w), (SELECT season_id FROM _w), 'completed', now()),
  ('e0970000-0000-4000-8000-000000000002', (SELECT ta FROM _w), (SELECT tb FROM _w), (SELECT season_id FROM _w), 'completed', now());
INSERT INTO auth.users (id, aud, role, email, encrypted_password, created_at, updated_at) VALUES
  ('e0970000-0000-4000-8000-000000000c01', 'authenticated', 'authenticated', 'kicks.scorer@iiitkottayam.ac.in', '', now(), now()),
  ('e0970000-0000-4000-8000-000000000c02', 'authenticated', 'authenticated', 'kicks.captain@iiitkottayam.ac.in', '', now(), now()),
  ('e0970000-0000-4000-8000-000000000c03', 'authenticated', 'authenticated', 'kicks.user@iiitkottayam.ac.in', '', now(), now());
INSERT INTO public.user_roles (user_id, role) VALUES
  ('e0970000-0000-4000-8000-000000000c01', 'scorer'), ('e0970000-0000-4000-8000-000000000c02', 'captain');
INSERT INTO public.scorer_assignments (user_id, match_id) VALUES
  ('e0970000-0000-4000-8000-000000000c01', 'e0970000-0000-4000-8000-000000000001'),
  ('e0970000-0000-4000-8000-000000000c01', 'e0970000-0000-4000-8000-000000000002');
INSERT INTO public.captain_assignments (team_entry_id, user_id) VALUES ((SELECT ea FROM _w), 'e0970000-0000-4000-8000-000000000c02');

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
-- A kick on the first match as the scorer: (id suffix, team, taker, order, scored)
CREATE FUNCTION pg_temp.kick(p_id text, p_team uuid, p_player text, p_order int, p_scored boolean,
  p_user text DEFAULT 'e0970000-0000-4000-8000-000000000c01', p_match text DEFAULT 'e0970000-0000-4000-8000-000000000001')
RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.as_user(p_user, format(
    'INSERT INTO public.match_events (id, match_id, team_id, kind, player_id, kick_order, kick_scored) VALUES (%L, %L, %L, %L, %L, %s, %s) RETURNING id::text',
    'e0970000-0000-4000-8000-0000000d' || lpad(p_id, 4, '0'), p_match, p_team, 'shootout_kick', p_player,
    coalesce(p_order::text, 'NULL'), coalesce(p_scored::text, 'NULL')))
$$;
CREATE FUNCTION pg_temp.scorer(p_sql text) RETURNS text LANGUAGE sql AS
  $$SELECT pg_temp.as_user('e0970000-0000-4000-8000-000000000c01', p_sql)$$;
CREATE FUNCTION pg_temp.result(p_match text DEFAULT 'e0970000-0000-4000-8000-000000000001') RETURNS text LANGUAGE sql AS
  $$SELECT home_score || '-' || away_score || ' pens ' || coalesce(home_penalties::text, '-') || '-' || coalesce(away_penalties::text, '-')
    FROM public.matches WHERE id = p_match::uuid$$;

-- Kicks make the totals ------------------------------------------------------------------------------------------------
SELECT lives_ok($$SELECT pg_temp.kick('1', (SELECT ta FROM _w), 'e0970000-0000-4000-8000-0000000000a1', 1, true)$$, 'the assigned scorer records a scored kick');
SELECT lives_ok($$SELECT pg_temp.kick('2', (SELECT tb FROM _w), 'e0970000-0000-4000-8000-0000000000b1', 1, false)$$, 'and a missed kick');
SELECT lives_ok($$SELECT pg_temp.kick('3', (SELECT ta FROM _w), 'e0970000-0000-4000-8000-0000000000a2', 2, true)$$, 'and the next kick in the order');
SELECT is(pg_temp.result(), '0-0 pens 2-0', 'the totals are the scored kicks; the score is unchanged');

-- Correct and remove ---------------------------------------------------------------------------------------------------
SELECT lives_ok($$SELECT pg_temp.scorer('UPDATE public.match_events SET kick_scored = true WHERE id = ''e0970000-0000-4000-8000-0000000d0002'' RETURNING id::text')$$,
  'the scorer corrects a missed kick to scored');
SELECT is(pg_temp.result(), '0-0 pens 2-1', 'a correction updates the totals');
SELECT lives_ok($$SELECT pg_temp.scorer('UPDATE public.match_events SET voided_at = now(), void_reason = ''Wrong taker'' WHERE id = ''e0970000-0000-4000-8000-0000000d0003'' RETURNING id::text')$$,
  'the scorer removes a kick');
SELECT is(pg_temp.result(), '0-0 pens ---', 'a removal updates the totals: 1-1 so far names no winner, so none is stored');
SELECT lives_ok($$SELECT pg_temp.kick('4', (SELECT ta FROM _w), 'e0970000-0000-4000-8000-0000000000a2', 2, false)$$, 'the removed kick''s turn can be recorded again');
SELECT is(pg_temp.result(), '0-0 pens ---', 'a missed kick adds nothing');
SELECT lives_ok($$SELECT pg_temp.kick('13', (SELECT ta FROM _w), 'e0970000-0000-4000-8000-0000000000a1', 3, true)$$, 'sudden death goes on');
SELECT is(pg_temp.result(), '0-0 pens 2-1', 'the kicks decide a winner again');
SELECT lives_ok($$INSERT INTO public.match_events (match_id, team_id, kind) VALUES ('e0970000-0000-4000-8000-000000000001', (SELECT tb FROM _w), 'goal') RETURNING id::text$$,
  'a late goal correction is still accepted');
SELECT is(pg_temp.result(), '0-1 pens ---', 'a score that is no longer level has no shoot-out winner');
UPDATE public.match_events SET voided_at = now(), void_reason = 'Test' WHERE match_id = 'e0970000-0000-4000-8000-000000000001' AND kind = 'goal' AND voided_at IS NULL;
SELECT is(pg_temp.result(), '0-0 pens 2-1', 'level again, the kicks count again');

-- What a kick must be --------------------------------------------------------------------------------------------------
SELECT throws_ok($$SELECT pg_temp.kick('5', (SELECT ta FROM _w), 'e0970000-0000-4000-8000-0000000000a1', 2, true)$$, '23505', NULL, 'one kick per team and turn');
SELECT throws_ok($$SELECT pg_temp.kick('6', (SELECT ta FROM _w), NULL, 3, true)$$, '23514', NULL, 'a kick needs its taker');
SELECT throws_ok($$SELECT pg_temp.kick('7', (SELECT ta FROM _w), 'e0970000-0000-4000-8000-0000000000a1', NULL, true)$$, '23514', NULL, 'a kick needs its place in the order');
SELECT throws_ok($$SELECT pg_temp.kick('8', (SELECT ta FROM _w), 'e0970000-0000-4000-8000-0000000000b1', 3, true)$$, '23514', NULL, 'the taker is on the kicking team''s roster');
SELECT throws_ok($$SELECT pg_temp.scorer('UPDATE public.match_events SET kind = ''goal'', kick_order = NULL, kick_scored = NULL WHERE id = ''e0970000-0000-4000-8000-0000000d0001'' RETURNING id::text')$$,
  '23514', NULL, 'a kick never becomes a goal');
SELECT throws_ok($$SELECT pg_temp.scorer('UPDATE public.matches SET home_penalties = 5 WHERE id = ''e0970000-0000-4000-8000-000000000001'' RETURNING id::text')$$,
  '23514', 'The shoot-out totals follow the kicks; correct a kick instead', 'the totals are not changed by hand while a kick stands');

-- Level matches only ---------------------------------------------------------------------------------------------------
INSERT INTO public.match_events (match_id, team_id, kind) VALUES ('e0970000-0000-4000-8000-000000000002', (SELECT ta FROM _w), 'goal');
SELECT throws_ok($$SELECT pg_temp.kick('9', (SELECT ta FROM _w), 'e0970000-0000-4000-8000-0000000000a1', 1, true, p_match => 'e0970000-0000-4000-8000-000000000002')$$,
  '23514', 'A shoot-out follows a level match; the score is not level', 'no kick after a match that was not level');

-- Hand totals stay; removing every kick clears derived totals ---------------------------------------------------------
INSERT INTO public.match_events (match_id, team_id, kind) VALUES ('e0970000-0000-4000-8000-000000000002', (SELECT tb FROM _w), 'goal');
UPDATE public.matches SET home_penalties = 4, away_penalties = 3 WHERE id = 'e0970000-0000-4000-8000-000000000002';
INSERT INTO public.match_events (match_id, team_id, kind, player_id) VALUES ('e0970000-0000-4000-8000-000000000002', (SELECT ta FROM _w), 'yellow', 'e0970000-0000-4000-8000-0000000000a1');
SELECT is(pg_temp.result('e0970000-0000-4000-8000-000000000002'), '1-1 pens 4-3', 'a match without kicks keeps the totals entered by hand');
UPDATE public.match_events SET voided_at = now(), void_reason = 'Test' WHERE match_id = 'e0970000-0000-4000-8000-000000000001' AND kind = 'shootout_kick' AND voided_at IS NULL;
SELECT is(pg_temp.result(), '0-0 pens ---', 'removing every kick removes the shoot-out');
SELECT lives_ok($$SELECT pg_temp.kick('10', (SELECT ta FROM _w), 'e0970000-0000-4000-8000-0000000000a1', 1, true)$$, 'a new kick starts the shoot-out again');
SELECT is(pg_temp.result(), '0-0 pens 1-0', 'with the totals from the kicks that stand');

-- Who may record them --------------------------------------------------------------------------------------------------
SELECT throws_ok($$SELECT pg_temp.kick('11', (SELECT ta FROM _w), 'e0970000-0000-4000-8000-0000000000a2', 2, true, 'e0970000-0000-4000-8000-000000000c02')$$,
  '42501', NULL, 'a captain cannot record a kick, even for their own team');
SELECT throws_ok($$SELECT pg_temp.kick('12', (SELECT ta FROM _w), 'e0970000-0000-4000-8000-0000000000a2', 2, true, 'e0970000-0000-4000-8000-000000000c03')$$,
  '42501', NULL, 'a normal user cannot record a kick');

-- Never a goal ---------------------------------------------------------------------------------------------------------
SELECT is((SELECT count(*)::int FROM public.season_player_stats WHERE player_id IN
  ('e0970000-0000-4000-8000-0000000000a1', 'e0970000-0000-4000-8000-0000000000a2', 'e0970000-0000-4000-8000-0000000000b1') AND goals > 0), 0,
  'a scored kick is never a goal in the statistics');

SELECT * FROM finish();
ROLLBACK;
