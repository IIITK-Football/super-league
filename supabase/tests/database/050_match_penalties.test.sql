-- Group: database. Penalties are recorded with the canonical result: both or neither, unequal, only on a level score.
-- A correction that breaks the tie is refused until the penalties are cleared.
BEGIN;
SELECT plan(9);

INSERT INTO public.divisions (id, slug, name, visibility) VALUES ('c5000000-0000-4000-8000-0000000000d1', 'pens-test', 'Penalties test', 'public');
INSERT INTO public.seasons (id, division_id, slug, name, visibility) VALUES ('c5000000-0000-4000-8000-0000000000a1', 'c5000000-0000-4000-8000-0000000000d1', 'one', 'One', 'public');
INSERT INTO public.teams (id, name) VALUES ('c5000000-0000-4000-8000-0000000000f1', 'Pens A'), ('c5000000-0000-4000-8000-0000000000f2', 'Pens B');
INSERT INTO public.team_entries (team_id, season_id) VALUES
  ('c5000000-0000-4000-8000-0000000000f1', 'c5000000-0000-4000-8000-0000000000a1'), ('c5000000-0000-4000-8000-0000000000f2', 'c5000000-0000-4000-8000-0000000000a1');
INSERT INTO public.matches (id, home_team_id, away_team_id, season_id, status) VALUES
  ('c5000000-0000-4000-8000-0000000000e1', 'c5000000-0000-4000-8000-0000000000f1', 'c5000000-0000-4000-8000-0000000000f2', 'c5000000-0000-4000-8000-0000000000a1', 'live');
INSERT INTO public.match_events (match_id, team_id, kind, source) VALUES
  ('c5000000-0000-4000-8000-0000000000e1', 'c5000000-0000-4000-8000-0000000000f1', 'goal', 'migration'),
  ('c5000000-0000-4000-8000-0000000000e1', 'c5000000-0000-4000-8000-0000000000f2', 'goal', 'migration');

SELECT is((SELECT convalidated FROM pg_constraint WHERE conname = 'matches_penalties_valid'), true, 'the rule holds for every existing match');
SELECT throws_ok($$UPDATE matches SET home_penalties = 4 WHERE id = 'c5000000-0000-4000-8000-0000000000e1'$$, '23514', NULL, 'one side''s penalties alone are refused');
SELECT throws_ok($$UPDATE matches SET home_penalties = 3, away_penalties = 3 WHERE id = 'c5000000-0000-4000-8000-0000000000e1'$$, '23514', NULL, 'a level shoot-out is refused');
SELECT throws_ok($$UPDATE matches SET home_penalties = -1, away_penalties = 3 WHERE id = 'c5000000-0000-4000-8000-0000000000e1'$$, '23514', NULL, 'negative penalties are refused');
SELECT lives_ok($$UPDATE matches SET status = 'completed', home_penalties = 5, away_penalties = 4 WHERE id = 'c5000000-0000-4000-8000-0000000000e1'$$, 'a 1-1 decided 5-4 on penalties is stored');
SELECT throws_ok($$INSERT INTO match_events (match_id, team_id, kind, source) VALUES ('c5000000-0000-4000-8000-0000000000e1', 'c5000000-0000-4000-8000-0000000000f1', 'goal', 'migration')$$,
  '23514', NULL, 'a goal that breaks the tie is refused while penalties are recorded');
SELECT is((SELECT home_score || '-' || away_score || ' (' || home_penalties || '-' || away_penalties || ')' FROM matches WHERE id = 'c5000000-0000-4000-8000-0000000000e1'),
  '1-1 (5-4)', 'the result is unchanged');
UPDATE matches SET home_penalties = NULL, away_penalties = NULL WHERE id = 'c5000000-0000-4000-8000-0000000000e1';
SELECT lives_ok($$INSERT INTO match_events (match_id, team_id, kind, source) VALUES ('c5000000-0000-4000-8000-0000000000e1', 'c5000000-0000-4000-8000-0000000000f1', 'goal', 'migration')$$,
  'once the penalties are cleared the correction is recorded');
SELECT throws_ok($$UPDATE matches SET home_penalties = 5, away_penalties = 4 WHERE id = 'c5000000-0000-4000-8000-0000000000e1'$$, '23514', NULL, 'penalties on a 2-1 are refused');

SELECT * FROM finish();
ROLLBACK;
