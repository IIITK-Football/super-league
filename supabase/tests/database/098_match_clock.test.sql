-- Group: database (match-operations). The match clock in seconds with periods (SL-122): the minute arithmetic,
-- injury time and extra time; one writer (match_clock) whose actions land at the time the scorer acted; pause and
-- correction keep the seconds; half time records its event; a level full time chooses extra time, then penalties;
-- the minute cache follows the clock; a completed match is finished; a captain and a normal user are refused and
-- nobody writes the clock columns directly. Rolled back.
BEGIN;
SELECT plan(41);

-- The minute a period's seconds stand for ---------------------------------------------------------------------
SELECT is(public.clock_minute('first_half', 45, NULL, 0), ARRAY[1, NULL]::integer[], 'kick-off is the first minute');
SELECT is(public.clock_minute('first_half', 45, NULL, 2699.9), ARRAY[45, NULL]::integer[], '44:59 is the 45th minute');
SELECT is(public.clock_minute('first_half', 45, NULL, 2700), ARRAY[45, 1]::integer[], '45:00 is 45+1');
SELECT is(public.clock_minute('first_half', 45, NULL, 2700 + 130), ARRAY[45, 3]::integer[], '47:10 is 45+3');
SELECT is(public.clock_minute('second_half', 45, NULL, 600), ARRAY[56, NULL]::integer[], 'the second half counts on from the half length');
SELECT is(public.clock_minute('second_half', 20, NULL, 0), ARRAY[21, NULL]::integer[], 'a 20-minute half starts the second at 21');
SELECT is(public.clock_minute('extra_first', 45, 15, 0), ARRAY[91, NULL]::integer[], 'extra time starts at 91');
SELECT is(public.clock_minute('extra_second', 45, 15, 900), ARRAY[120, 1]::integer[], 'the end of extra time runs into 120+1');
SELECT is(public.clock_minute('half_time', 45, NULL, 100), NULL, 'a break has no minute');
SELECT is(public.clock_minute('first_half', 45, NULL, 99999), ARRAY[45, 30]::integer[], 'added time is held at 30 minutes');

-- Fixture: a scheduled match and a scorer, a captain and a user ------------------------------------------------
CREATE TEMP TABLE _w AS
SELECT s.id AS season_id, e1.team_id AS ta, e2.team_id AS tb, e1.id AS ea
FROM public.seasons s JOIN public.divisions d ON d.id = s.division_id AND d.slug = 'ridge-cup'
JOIN LATERAL (SELECT id, team_id FROM public.team_entries WHERE season_id = s.id ORDER BY id LIMIT 1) e1 ON true
JOIN LATERAL (SELECT id, team_id FROM public.team_entries WHERE season_id = s.id ORDER BY id OFFSET 1 LIMIT 1) e2 ON true
WHERE s.is_current;
INSERT INTO public.matches (id, home_team_id, away_team_id, season_id, status, date) VALUES
  ('e0980000-0000-4000-8000-000000000001', (SELECT ta FROM _w), (SELECT tb FROM _w), (SELECT season_id FROM _w), 'scheduled', now()),
  ('e0980000-0000-4000-8000-000000000002', (SELECT ta FROM _w), (SELECT tb FROM _w), (SELECT season_id FROM _w), 'scheduled', now());
INSERT INTO auth.users (id, aud, role, email, encrypted_password, created_at, updated_at) VALUES
  ('e0980000-0000-4000-8000-000000000c01', 'authenticated', 'authenticated', 'clock.scorer@iiitkottayam.ac.in', '', now(), now()),
  ('e0980000-0000-4000-8000-000000000c02', 'authenticated', 'authenticated', 'clock.captain@iiitkottayam.ac.in', '', now(), now()),
  ('e0980000-0000-4000-8000-000000000c03', 'authenticated', 'authenticated', 'clock.user@iiitkottayam.ac.in', '', now(), now());
INSERT INTO public.user_roles (user_id, role) VALUES
  ('e0980000-0000-4000-8000-000000000c01', 'scorer'), ('e0980000-0000-4000-8000-000000000c02', 'captain');
INSERT INTO public.scorer_assignments (user_id, match_id) VALUES
  ('e0980000-0000-4000-8000-000000000c01', 'e0980000-0000-4000-8000-000000000001'),
  ('e0980000-0000-4000-8000-000000000c01', 'e0980000-0000-4000-8000-000000000002');
INSERT INTO public.captain_assignments (team_entry_id, user_id) VALUES ((SELECT ea FROM _w), 'e0980000-0000-4000-8000-000000000c02');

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
-- A clock action as the scorer on the first match, acting p_ago before now.
CREATE FUNCTION pg_temp.clock(p_action text, p_args jsonb DEFAULT '{}', p_ago interval DEFAULT '0',
  p_user text DEFAULT 'e0980000-0000-4000-8000-000000000c01', p_match text DEFAULT 'e0980000-0000-4000-8000-000000000001')
RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.as_user(p_user, format('SELECT public.match_clock(%L, %L, %L::jsonb, now() - %L::interval)::text',
    p_match, p_action, p_args, p_ago))
$$;
CREATE FUNCTION pg_temp.m(p_match text DEFAULT 'e0980000-0000-4000-8000-000000000001')
RETURNS public.matches LANGUAGE sql AS $$ SELECT * FROM public.matches WHERE id = p_match::uuid $$;

-- A whole match, its actions sent with the time they happened ---------------------------------------------------
SELECT pg_temp.clock('start', '{"half_minutes": 20}', '50 minutes');
SELECT is(((pg_temp.m()).period, (pg_temp.m()).half_minutes, (pg_temp.m()).status::text),
  ('first_half'::text, 20::smallint, 'live'::text), 'the first half starts with the half length chosen, and the match is live');
SELECT pg_temp.clock('pause', '{}', '45 minutes');
SELECT ok((pg_temp.m()).period_started_at IS NULL AND (pg_temp.m()).period_elapsed_seconds = 300,
  'a pause keeps the five minutes played to the second');
SELECT pg_temp.clock('resume', '{}', '44 minutes');
SELECT pg_temp.clock('end', '{}', '24 minutes');
SELECT is(((pg_temp.m()).period, (pg_temp.m()).period_elapsed_seconds, (pg_temp.m()).minute),
  ('half_time'::text, 1500.000::numeric(9,3), 'HT'::text), 'half time stops the clock at 25:00 played');
SELECT is((SELECT (minute, added_minute)::text FROM public.match_events
  WHERE match_id = 'e0980000-0000-4000-8000-000000000001' AND kind = 'half_time' AND voided_at IS NULL),
  '(20,6)', 'the half time event is at 20+6, from the clock');
SELECT pg_temp.clock('start', '{}', '20 minutes');
SELECT is((pg_temp.m()).period, 'second_half', 'the second half starts');
UPDATE public.matches SET venue = venue WHERE id = 'e0980000-0000-4000-8000-000000000001';
SELECT is((pg_temp.m()).minute, '40+1''', 'twenty minutes into a 20-minute second half, the cache reads 40+1''');
SELECT pg_temp.clock('set_clock', '{"seconds": 600}');
SELECT is(((pg_temp.m()).period_elapsed_seconds, (pg_temp.m()).minute), (600.000::numeric(9,3), '31'''::text),
  'a correction sets the seconds played and keeps the clock running');
SELECT ok((pg_temp.m()).period_started_at IS NOT NULL, 'the corrected clock still runs');
SELECT pg_temp.clock('added', '{"minutes": 3}');
SELECT is((pg_temp.m()).added_minutes, 3::smallint, 'the board''s added time is shown');
SELECT pg_temp.clock('end');
SELECT is(((pg_temp.m()).period, (pg_temp.m()).minute, (pg_temp.m()).status::text, (pg_temp.m()).added_minutes),
  ('full_time_pending'::text, 'FT'::text, 'live'::text, NULL::smallint), 'full time waits for the scorer''s choice, the match still live');
SELECT pg_temp.clock('choose', '{"choice": "extra_time_then_penalties", "extra_half_minutes": 10}');
SELECT is(((pg_temp.m()).period, (pg_temp.m()).extra_half_minutes, (pg_temp.m()).after_level),
  ('extra_first'::text, 10::smallint, 'extra_time_then_penalties'::text), 'a level full time goes to extra time of 10-minute halves');
SELECT ok((pg_temp.m()).period_started_at IS NULL, 'extra time waits for its kick-off');
SELECT throws_ok($$ SELECT pg_temp.clock('pause') $$, '22023', NULL, 'a clock that is not running cannot pause');
SELECT pg_temp.clock('resume');
SELECT pg_temp.clock('end');
SELECT is((pg_temp.m()).period, 'extra_break', 'the first half of extra time ends in a break');
SELECT pg_temp.clock('start');
SELECT pg_temp.clock('end');
SELECT is(((pg_temp.m()).period, (pg_temp.m()).minute), ('penalties'::text, 'Pens'::text),
  'a level extra time goes straight to the penalties chosen');
SELECT throws_ok($$ SELECT pg_temp.clock('end') $$, '22023', NULL, 'there is no period to end during penalties');
SELECT throws_ok($$ SELECT pg_temp.clock('start', '{"half_minutes": 0}', '0', 'e0980000-0000-4000-8000-000000000c01',
  'e0980000-0000-4000-8000-000000000002') $$, '22023', NULL, 'a half of no minutes is refused');

-- An action time is never in the future nor before its period started -------------------------------------------
SELECT pg_temp.clock('start', '{}', '0', 'e0980000-0000-4000-8000-000000000c01', 'e0980000-0000-4000-8000-000000000002');
SELECT pg_temp.as_user('e0980000-0000-4000-8000-000000000c01',
  $$SELECT public.match_clock('e0980000-0000-4000-8000-000000000002', 'pause', '{}', now() + interval '1 hour')::text$$);
SELECT is((pg_temp.m('e0980000-0000-4000-8000-000000000002')).period_elapsed_seconds, 0.000::numeric(9,3),
  'a time from the future is taken as now');

-- A level choice needs a level score ----------------------------------------------------------------------------
INSERT INTO public.match_events (id, match_id, team_id, kind, minute)
  VALUES (gen_random_uuid(), 'e0980000-0000-4000-8000-000000000002', (SELECT ta FROM _w), 'goal', 10);
SELECT pg_temp.clock('resume', '{}', '0', 'e0980000-0000-4000-8000-000000000c01', 'e0980000-0000-4000-8000-000000000002');
SELECT pg_temp.clock('end', '{}', '0', 'e0980000-0000-4000-8000-000000000c01', 'e0980000-0000-4000-8000-000000000002');
SELECT throws_ok($$ SELECT pg_temp.clock('end', '{}', '0', 'e0980000-0000-4000-8000-000000000c01',
  'e0980000-0000-4000-8000-000000000002') $$, '22023', NULL, 'half time ends nothing twice');
SELECT pg_temp.clock('start', '{}', '0', 'e0980000-0000-4000-8000-000000000c01', 'e0980000-0000-4000-8000-000000000002');
SELECT pg_temp.clock('end', '{}', '0', 'e0980000-0000-4000-8000-000000000c01', 'e0980000-0000-4000-8000-000000000002');
SELECT throws_ok($$ SELECT pg_temp.clock('choose', '{"choice": "extra_time"}', '0', 'e0980000-0000-4000-8000-000000000c01',
  'e0980000-0000-4000-8000-000000000002') $$, '23514', NULL, 'extra time needs a level score');

-- Completing a match finishes its clock; reopening returns to full time -----------------------------------------
UPDATE public.matches SET status = 'completed' WHERE id = 'e0980000-0000-4000-8000-000000000002';
SELECT is(((pg_temp.m('e0980000-0000-4000-8000-000000000002')).period, (pg_temp.m('e0980000-0000-4000-8000-000000000002')).minute),
  ('finished'::text, 'FT'::text), 'a completed match is finished');
UPDATE public.matches SET status = 'live' WHERE id = 'e0980000-0000-4000-8000-000000000002';
SELECT is((pg_temp.m('e0980000-0000-4000-8000-000000000002')).period, 'full_time_pending', 'a reopened match is back at full time');

-- Who may run the clock -----------------------------------------------------------------------------------------
SELECT throws_ok($$ SELECT pg_temp.clock('half_minutes', '{"minutes": 30}', '0', 'e0980000-0000-4000-8000-000000000c02') $$,
  '42501', NULL, 'a captain cannot run the clock');
SELECT throws_ok($$ SELECT pg_temp.clock('half_minutes', '{"minutes": 30}', '0', 'e0980000-0000-4000-8000-000000000c03') $$,
  '42501', NULL, 'a normal user cannot run the clock');
SELECT throws_ok($$ SELECT pg_temp.as_user('e0980000-0000-4000-8000-000000000c01',
  'UPDATE public.matches SET period = ''finished'' WHERE id = ''e0980000-0000-4000-8000-000000000001'' RETURNING id') $$,
  '42501', NULL, 'nobody writes the clock columns directly, the scorer included');
-- Expiration keeps the recorded result for a scorer to confirm.
UPDATE public.matches SET status = 'live', period = 'second_half',
  period_started_at = now() - interval '2 hours', live_deadline_at = now() - interval '1 second'
WHERE id = 'e0980000-0000-4000-8000-000000000002';
SELECT is((pg_temp.m('e0980000-0000-4000-8000-000000000002')).status::text,
  'awaiting_result', 'an elapsed match cannot remain live when written');
SELECT is((pg_temp.m('e0980000-0000-4000-8000-000000000002')).period_started_at,
  NULL::timestamptz, 'expiration freezes the clock');
SELECT throws_ok($$ SELECT pg_temp.clock('resume', '{}', '0',
  'e0980000-0000-4000-8000-000000000c01', 'e0980000-0000-4000-8000-000000000002') $$,
  '22023', NULL, 'a delayed action cannot resume an expired match');
SELECT is(public.expire_match_clocks(), 0, 'a repeat expiry is a no-op');
INSERT INTO public.matches (id, home_team_id, away_team_id, season_id, status, date) VALUES
  ('e0980000-0000-4000-8000-000000000003', (SELECT ta FROM _w), (SELECT tb FROM _w), (SELECT season_id FROM _w), 'scheduled', now() + interval '1 hour');
INSERT INTO public.scorer_assignments (user_id, match_id) VALUES
  ('e0980000-0000-4000-8000-000000000c01', 'e0980000-0000-4000-8000-000000000003');
SELECT pg_temp.clock('start', '{"half_minutes":20}', '0', 'e0980000-0000-4000-8000-000000000c01', 'e0980000-0000-4000-8000-000000000003');
SELECT pg_temp.clock('undo_kickoff',
  jsonb_build_object('expected_deadline', (pg_temp.m('e0980000-0000-4000-8000-000000000003')).live_deadline_at),
  '0', 'e0980000-0000-4000-8000-000000000c01', 'e0980000-0000-4000-8000-000000000003');
SELECT ok((SELECT status = 'scheduled' AND period = 'not_started' AND live_deadline_at IS NULL AND kickoff_undone_at IS NOT NULL
  FROM public.matches WHERE id = 'e0980000-0000-4000-8000-000000000003'), 'undo clears the live clock but retains the cutoff');
SELECT throws_ok($$ SELECT pg_temp.as_user('e0980000-0000-4000-8000-000000000c02', format(
  'SELECT public.save_match_lineup(%L, %L, %L, %L::jsonb)::text',
  'e0980000-0000-4000-8000-000000000003', (SELECT ea FROM _w), '1-4-3-3', '[null,null,null,null,null,null,null,null,null,null,null]')) $$,
  '42501', 'The lineup is locked: the match has started', 'the original kickoff still locks captain lineups');
SELECT * FROM finish();
ROLLBACK;
