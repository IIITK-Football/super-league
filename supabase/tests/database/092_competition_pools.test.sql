-- Group: database. Pools: a pools stage with rules, pools of teams, generated fixtures, matches kept inside a pool, the pool and
-- best-placed sources of a bracket, the dictator's hand orders, and who is refused.
BEGIN;
SELECT plan(26);

INSERT INTO auth.users (id, aud, role, email) VALUES
  ('c9200000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'pools-dictator@iiitkottayam.ac.in'),
  ('c9200000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'pools-captain@iiitkottayam.ac.in');
INSERT INTO public.user_roles (user_id, role) VALUES
  ('c9200000-0000-4000-8000-000000000001', 'dictator'), ('c9200000-0000-4000-8000-000000000002', 'captain');
INSERT INTO public.divisions (id, slug, name, visibility) VALUES ('c9200000-0000-4000-8000-0000000000d1', 'pools-test', 'Pools test', 'public');
INSERT INTO public.seasons (id, division_id, slug, name, visibility, format) VALUES
  ('c9200000-0000-4000-8000-0000000000a1', 'c9200000-0000-4000-8000-0000000000d1', 'cup', 'Cup', 'public', 'league');
INSERT INTO public.teams (id, name) VALUES
  ('c9200000-0000-4000-8000-0000000000f1', 'Pool One'), ('c9200000-0000-4000-8000-0000000000f2', 'Pool Two'),
  ('c9200000-0000-4000-8000-0000000000f3', 'Pool Three'), ('c9200000-0000-4000-8000-0000000000f4', 'Pool Four'),
  ('c9200000-0000-4000-8000-0000000000f5', 'Pool Five'), ('c9200000-0000-4000-8000-0000000000f6', 'Not entered');
INSERT INTO public.team_entries (team_id, season_id)
SELECT id, 'c9200000-0000-4000-8000-0000000000a1' FROM public.teams WHERE id::text LIKE 'c9200000-0000-4000-8000-0000000000f%' AND name <> 'Not entered';

SELECT set_config('request.jwt.claim.sub', 'c9200000-0000-4000-8000-000000000002', true);
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT public.save_competition_stages('c9200000-0000-4000-8000-0000000000a1', '[{"kind":"groups","name":"Pools"}]')$$,
  '42501', NULL, 'a captain cannot create a pools stage');
RESET ROLE;

SELECT set_config('request.jwt.claim.sub', 'c9200000-0000-4000-8000-000000000001', true);
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT public.save_competition_stages('c9200000-0000-4000-8000-0000000000a1',
  '[{"kind":"groups","name":"Pools","rules":{"tiebreakers":["points","coin"]}}]')$$, '22023', NULL, 'an unknown tie-breaker is refused');
SELECT throws_ok($$SELECT public.save_competition_stages('c9200000-0000-4000-8000-0000000000a1',
  '[{"kind":"league","name":"League","rules":{"uneven":"per_game"}}]')$$, '22023', NULL, 'rules belong to a pools stage');
SELECT lives_ok($$SELECT public.save_competition_stages('c9200000-0000-4000-8000-0000000000a1',
  '[{"kind":"groups","name":"Pools","rules":{"tiebreakers":["points","goal_diff","goals_for","h2h_points","lots"],"points":{"win":3,"draw":1,"loss":0},"advance_per_group":1},"best_placed":{"rank":2,"count":2}},{"kind":"knockout","name":"Knockout"}]')$$,
  'a dictator saves a pools stage and a knockout');
SELECT is((SELECT format FROM public.seasons WHERE id = 'c9200000-0000-4000-8000-0000000000a1'), 'league_knockout', 'pools then knockout is a combined format');

SELECT throws_ok($$SELECT public.save_stage_groups((SELECT id FROM competition_stages WHERE kind = 'groups' AND season_id = 'c9200000-0000-4000-8000-0000000000a1'),
  '[{"code":"A","name":"Pool A","team_ids":["c9200000-0000-4000-8000-0000000000f6"]}]')$$, '22023', NULL, 'a team that is not entered cannot be in a pool');
SELECT throws_ok($$SELECT public.save_stage_groups((SELECT id FROM competition_stages WHERE kind = 'groups' AND season_id = 'c9200000-0000-4000-8000-0000000000a1'),
  '[{"code":"A","name":"Pool A","team_ids":["c9200000-0000-4000-8000-0000000000f1"]},{"code":"B","name":"Pool B","team_ids":["c9200000-0000-4000-8000-0000000000f1"]}]')$$,
  '22023', NULL, 'a team is in one pool of a stage');
SELECT lives_ok($$SELECT public.save_stage_groups((SELECT id FROM competition_stages WHERE kind = 'groups' AND season_id = 'c9200000-0000-4000-8000-0000000000a1'),
  '[{"code":"A","name":"Pool A","team_ids":["c9200000-0000-4000-8000-0000000000f1","c9200000-0000-4000-8000-0000000000f2","c9200000-0000-4000-8000-0000000000f3"]},
    {"code":"B","name":"Pool B","team_ids":["c9200000-0000-4000-8000-0000000000f4","c9200000-0000-4000-8000-0000000000f5"]}]')$$, 'a dictator saves two pools');
SELECT is((SELECT count(*)::int FROM group_entries WHERE stage_id IN (SELECT id FROM competition_stages WHERE season_id = 'c9200000-0000-4000-8000-0000000000a1')), 5, 'every team of a pool is stored');

SELECT is(public.generate_group_fixtures((SELECT id FROM competition_stages WHERE kind = 'groups' AND season_id = 'c9200000-0000-4000-8000-0000000000a1'), 1), 4, 'a round robin is made: three pairs in A and one in B');
SELECT throws_ok($$SELECT public.generate_group_fixtures((SELECT id FROM competition_stages WHERE kind = 'groups' AND season_id = 'c9200000-0000-4000-8000-0000000000a1'), 1)$$,
  '23514', NULL, 'fixtures are not made twice');
SELECT is((SELECT count(*)::int FROM matches WHERE stage_id = (SELECT id FROM competition_stages WHERE kind = 'groups' AND season_id = 'c9200000-0000-4000-8000-0000000000a1') AND status = 'scheduled'), 4, 'they are scheduled and in the stage');
SELECT throws_ok($$INSERT INTO public.matches (season_id, stage_id, home_team_id, away_team_id, status)
  SELECT 'c9200000-0000-4000-8000-0000000000a1', id, 'c9200000-0000-4000-8000-0000000000f1', 'c9200000-0000-4000-8000-0000000000f4', 'scheduled'
  FROM competition_stages WHERE kind = 'groups' AND season_id = 'c9200000-0000-4000-8000-0000000000a1'$$, '23514', NULL, 'a pool match is between teams of the same pool');
SELECT throws_ok($$SELECT public.save_stage_groups((SELECT id FROM competition_stages WHERE kind = 'groups' AND season_id = 'c9200000-0000-4000-8000-0000000000a1'),
  '[{"code":"A","name":"Pool A","team_ids":["c9200000-0000-4000-8000-0000000000f1","c9200000-0000-4000-8000-0000000000f4"]}]')$$,
  '23514', NULL, 'pools cannot be rearranged away from their matches');

-- Sources of a knockout: the winner of a pool, and the best runner-up.
SELECT lives_ok($$SELECT public.save_bracket_slots((SELECT id FROM competition_stages WHERE kind = 'knockout' AND season_id = 'c9200000-0000-4000-8000-0000000000a1'), jsonb_build_array(
  jsonb_build_object('code','SF1','round_label','Semi-finals','round_order',1,'position',1,
    'home_source', jsonb_build_object('kind','group','stage',(SELECT id FROM competition_stages WHERE kind = 'groups' AND season_id = 'c9200000-0000-4000-8000-0000000000a1'),'group','A','rank',1),
    'away_source', jsonb_build_object('kind','best','stage',(SELECT id FROM competition_stages WHERE kind = 'groups' AND season_id = 'c9200000-0000-4000-8000-0000000000a1'),'rank',2,'place',1))))$$,
  'a bracket can take a pool winner against the best runner-up');
SELECT throws_ok($$SELECT public.save_bracket_slots((SELECT id FROM competition_stages WHERE kind = 'knockout' AND season_id = 'c9200000-0000-4000-8000-0000000000a1'), jsonb_build_array(
  jsonb_build_object('code','SF1','round_label','Semi-finals','round_order',1,'position',1,
    'home_source', jsonb_build_object('kind','group','stage',(SELECT id FROM competition_stages WHERE kind = 'groups' AND season_id = 'c9200000-0000-4000-8000-0000000000a1'),'group','Z','rank',1))))$$,
  '22023', NULL, 'a pool that does not exist is refused');
SELECT throws_ok($$SELECT public.save_bracket_slots((SELECT id FROM competition_stages WHERE kind = 'knockout' AND season_id = 'c9200000-0000-4000-8000-0000000000a1'), jsonb_build_array(
  jsonb_build_object('code','SF1','round_label','Semi-finals','round_order',1,'position',1,
    'away_source', jsonb_build_object('kind','best','stage',(SELECT id FROM competition_stages WHERE kind = 'groups' AND season_id = 'c9200000-0000-4000-8000-0000000000a1'),'rank',2,'place',3))))$$,
  '22023', NULL, 'a best-placed place beyond the number of pools is refused');

-- Hand orders.
SELECT lives_ok($$SELECT public.save_stage_overrides((SELECT id FROM competition_stages WHERE kind = 'groups' AND season_id = 'c9200000-0000-4000-8000-0000000000a1'), 'A',
  ARRAY['c9200000-0000-4000-8000-0000000000f3', 'c9200000-0000-4000-8000-0000000000f1', 'c9200000-0000-4000-8000-0000000000f2']::uuid[], 'drawn by lots')$$,
  'a pool can be ordered by hand');
SELECT throws_ok($$SELECT public.save_stage_overrides((SELECT id FROM competition_stages WHERE kind = 'groups' AND season_id = 'c9200000-0000-4000-8000-0000000000a1'), 'A',
  ARRAY['c9200000-0000-4000-8000-0000000000f4']::uuid[])$$, '22023', NULL, 'only teams of the pool can be ordered in it');
SELECT lives_ok($$SELECT public.pause_stage_override((SELECT id FROM competition_stages WHERE kind = 'groups' AND season_id = 'c9200000-0000-4000-8000-0000000000a1'), 'A')$$, 'the dictator can switch to automatic');
SELECT is((SELECT reason FROM stage_rank_overrides WHERE scope = 'A' AND NOT enabled AND stage_id IN (SELECT id FROM competition_stages WHERE season_id = 'c9200000-0000-4000-8000-0000000000a1')), 'drawn by lots', 'the paused reason is retained');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT is((SELECT count(*)::int FROM stage_rank_overrides WHERE scope = 'A' AND stage_id IN (SELECT id FROM competition_stages WHERE season_id = 'c9200000-0000-4000-8000-0000000000a1')), 0, 'visitors cannot read the paused order');
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT lives_ok($$SELECT public.save_stage_overrides(stage_id, scope, team_ids, reason) FROM stage_rank_overrides WHERE scope = 'A' AND NOT enabled
  AND stage_id IN (SELECT id FROM competition_stages WHERE season_id = 'c9200000-0000-4000-8000-0000000000a1')$$, 'saving the paused order reactivates it');
SELECT lives_ok($$SELECT public.save_stage_overrides((SELECT id FROM competition_stages WHERE kind = 'groups' AND season_id = 'c9200000-0000-4000-8000-0000000000a1'), 'A', ARRAY[]::uuid[])$$, 'an empty list clears it');
RESET ROLE;

SET LOCAL ROLE anon;
SELECT is((SELECT count(*)::int FROM competition_groups WHERE stage_id IN (SELECT id FROM competition_stages WHERE season_id = 'c9200000-0000-4000-8000-0000000000a1')), 2, 'visitors read the pools of a visible season');
SELECT throws_ok($$SELECT public.save_stage_groups((SELECT id FROM competition_stages WHERE kind = 'groups' AND season_id = 'c9200000-0000-4000-8000-0000000000a1'), '[]')$$, '42501', NULL, 'a visitor cannot change pools');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
