-- Group: database. A season's stages: saved in order by a dictator, the format set from them (its one writer), a
-- season without stages left to its implicit stage, and removal refused once a stage's match has been played.
BEGIN;
SELECT plan(21);

INSERT INTO auth.users (id, aud, role, email) VALUES
  ('c4800000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'stages-dictator@iiitkottayam.ac.in');
INSERT INTO public.user_roles (user_id, role) VALUES ('c4800000-0000-4000-8000-000000000001', 'dictator');
INSERT INTO public.divisions (id, slug, name, visibility) VALUES ('c4800000-0000-4000-8000-0000000000d1', 'stages-test', 'Stages test', 'public');
INSERT INTO public.seasons (id, division_id, slug, name, visibility, format) VALUES
  ('c4800000-0000-4000-8000-0000000000a1', 'c4800000-0000-4000-8000-0000000000d1', 'one', 'One', 'public', 'league'),
  ('c4800000-0000-4000-8000-0000000000a2', 'c4800000-0000-4000-8000-0000000000d1', 'two', 'Two', 'public', 'league');
INSERT INTO public.teams (id, name) VALUES
  ('c4800000-0000-4000-8000-0000000000f1', 'Stages Alpha'), ('c4800000-0000-4000-8000-0000000000f2', 'Stages Beta');
INSERT INTO public.team_entries (team_id, season_id) VALUES
  ('c4800000-0000-4000-8000-0000000000f1', 'c4800000-0000-4000-8000-0000000000a1'),
  ('c4800000-0000-4000-8000-0000000000f2', 'c4800000-0000-4000-8000-0000000000a1');

SELECT has_table('public', 'competition_stages', 'stages are stored');
SELECT has_column('public', 'matches', 'stage_id', 'a match can belong to a stage');

SELECT set_config('request.jwt.claim.sub', 'c4800000-0000-4000-8000-000000000001', true);
SET LOCAL ROLE authenticated;
SELECT lives_ok($$SELECT public.save_competition_stages('c4800000-0000-4000-8000-0000000000a1',
  '[{"kind":"league","name":"League","advance_top_n":4},{"kind":"knockout","name":"Playoffs"}]')$$, 'a dictator saves two stages');
SELECT results_eq($$SELECT kind, name, sort_order, advance_top_n::int FROM competition_stages
  WHERE season_id = 'c4800000-0000-4000-8000-0000000000a1' ORDER BY sort_order$$,
  $$VALUES ('league'::text, 'League'::text, 1, 4), ('knockout', 'Playoffs', 2, NULL)$$, 'they are stored in order');
SELECT is((SELECT format FROM seasons WHERE id = 'c4800000-0000-4000-8000-0000000000a1'), 'league_knockout', 'the format follows the stages');
SELECT throws_ok($$SELECT public.update_season('c4800000-0000-4000-8000-0000000000a1', '{"format":"league"}')$$,
  '23514', NULL, 'the format cannot be changed apart from its stages');
SELECT lives_ok($$SELECT public.update_season('c4800000-0000-4000-8000-0000000000a2', '{"format":"knockout"}')$$,
  'a season without stages keeps its format as a label');

-- Reorder and rename keep identities.
SELECT public.save_competition_stages('c4800000-0000-4000-8000-0000000000a1', (
  SELECT jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'name', upper(name)) ORDER BY sort_order DESC)
  FROM competition_stages WHERE season_id = 'c4800000-0000-4000-8000-0000000000a1'));
SELECT results_eq($$SELECT name, sort_order FROM competition_stages WHERE season_id = 'c4800000-0000-4000-8000-0000000000a1' ORDER BY sort_order$$,
  $$VALUES ('PLAYOFFS'::text, 1), ('LEAGUE', 2)$$, 'stages are reordered in place');
SELECT is((SELECT advance_top_n FROM competition_stages WHERE name = 'LEAGUE'), NULL::smallint, 'an advancement left out is cleared');
SELECT is((SELECT format FROM seasons WHERE id = 'c4800000-0000-4000-8000-0000000000a1'), 'league_knockout', 'the mixed format stays');

SELECT throws_ok($$SELECT public.save_competition_stages('c4800000-0000-4000-8000-0000000000a1', '[{"kind":"group","name":"X"}]')$$,
  '22023', NULL, 'an unknown kind is refused');
SELECT throws_ok($$SELECT public.save_competition_stages('c4800000-0000-4000-8000-0000000000a1', '[{"kind":"knockout","name":"X","advance_top_n":2}]')$$,
  '22023', NULL, 'only a league stage sends teams on');
SELECT throws_ok($$SELECT public.save_competition_stages('c4800000-0000-4000-8000-0000000000a2',
  (SELECT jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'name', name)) FROM competition_stages WHERE season_id = 'c4800000-0000-4000-8000-0000000000a1'))$$,
  '22023', NULL, 'a stage of another season cannot be taken');
RESET ROLE;

-- A played match in the league stage blocks its removal; an unplayed one is only unassigned.
INSERT INTO public.matches (id, home_team_id, away_team_id, season_id, status, stage_id) VALUES
  ('c4800000-0000-4000-8000-0000000000e1', 'c4800000-0000-4000-8000-0000000000f1', 'c4800000-0000-4000-8000-0000000000f2',
   'c4800000-0000-4000-8000-0000000000a1', 'scheduled', (SELECT id FROM competition_stages WHERE name = 'LEAGUE')),
  ('c4800000-0000-4000-8000-0000000000e2', 'c4800000-0000-4000-8000-0000000000f2', 'c4800000-0000-4000-8000-0000000000f1',
   'c4800000-0000-4000-8000-0000000000a1', 'completed', (SELECT id FROM competition_stages WHERE name = 'LEAGUE'));
SELECT throws_ok($$INSERT INTO public.matches (home_team_id, away_team_id, season_id, status, stage_id)
  VALUES (NULL, NULL, 'c4800000-0000-4000-8000-0000000000a2', 'scheduled', (SELECT id FROM competition_stages WHERE name = 'LEAGUE'))$$,
  '23503', NULL, 'a match and its stage are in the same season');
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT public.save_competition_stages('c4800000-0000-4000-8000-0000000000a1',
  (SELECT jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'name', name)) FROM competition_stages WHERE name = 'PLAYOFFS'))$$,
  '23514', 'A stage with played matches cannot be removed', 'a stage with a played match stays');
SELECT throws_ok($$SELECT public.save_competition_stages('c4800000-0000-4000-8000-0000000000a1',
  (SELECT jsonb_agg(jsonb_build_object('id', id, 'kind', 'knockout', 'name', name) ORDER BY sort_order) FROM competition_stages WHERE season_id = 'c4800000-0000-4000-8000-0000000000a1'))$$,
  '23514', NULL, 'a stage with matches keeps its kind');
RESET ROLE;
DELETE FROM public.matches WHERE id = 'c4800000-0000-4000-8000-0000000000e2';
SET LOCAL ROLE authenticated;
SELECT lives_ok($$SELECT public.save_competition_stages('c4800000-0000-4000-8000-0000000000a1',
  (SELECT jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'name', name)) FROM competition_stages WHERE name = 'PLAYOFFS'))$$,
  'a stage whose matches are unplayed can be removed');
SELECT is((SELECT stage_id FROM matches WHERE id = 'c4800000-0000-4000-8000-0000000000e1'), NULL::uuid, 'its match stays in the season, unassigned');
SELECT is((SELECT format FROM seasons WHERE id = 'c4800000-0000-4000-8000-0000000000a1'), 'knockout', 'the format follows again');
SELECT public.save_competition_stages('c4800000-0000-4000-8000-0000000000a1', '[]');
SELECT is((SELECT count(*) FROM competition_stages WHERE season_id = 'c4800000-0000-4000-8000-0000000000a1'), 0::bigint,
  'an empty list returns the season to its implicit stage');
RESET ROLE;
SELECT ok((SELECT count(*) FROM audit_log WHERE table_name = 'competition_stages' AND actor_id = 'c4800000-0000-4000-8000-000000000001') >= 4,
  'stage changes are audited with the dictator as actor');

SELECT * FROM finish();
ROLLBACK;
