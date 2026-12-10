-- Group: database. Bracket slots: their sources are checked (seeds from an earlier league stage within its
-- advancement, winners and losers of earlier rounds, the season's own teams), a slot keeps its identity and match by
-- code when its place changes, and a dictator maps and re-maps fixtures without the slot changing.
BEGIN;
SELECT plan(22);

INSERT INTO auth.users (id, aud, role, email) VALUES
  ('c4900000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'slots-dictator@iiitkottayam.ac.in');
INSERT INTO public.user_roles (user_id, role) VALUES ('c4900000-0000-4000-8000-000000000001', 'dictator');
INSERT INTO public.divisions (id, slug, name, visibility) VALUES ('c4900000-0000-4000-8000-0000000000d1', 'slots-test', 'Slots test', 'public');
INSERT INTO public.seasons (id, division_id, slug, name, visibility) VALUES
  ('c4900000-0000-4000-8000-0000000000a1', 'c4900000-0000-4000-8000-0000000000d1', 'one', 'One', 'public'),
  ('c4900000-0000-4000-8000-0000000000a2', 'c4900000-0000-4000-8000-0000000000d1', 'two', 'Two', 'public');
INSERT INTO public.teams (id, name) SELECT ('c4900000-0000-4000-8000-0000000000f' || n)::uuid, 'Slots ' || n FROM generate_series(1, 5) n;
INSERT INTO public.team_entries (team_id, season_id)
  SELECT ('c4900000-0000-4000-8000-0000000000f' || n)::uuid, 'c4900000-0000-4000-8000-0000000000a1' FROM generate_series(1, 4) n;
INSERT INTO public.team_entries (team_id, season_id) VALUES ('c4900000-0000-4000-8000-0000000000f5', 'c4900000-0000-4000-8000-0000000000a2');
INSERT INTO public.matches (id, home_team_id, away_team_id, season_id, status, date) VALUES
  ('c4900000-0000-4000-8000-0000000000e1', 'c4900000-0000-4000-8000-0000000000f1', 'c4900000-0000-4000-8000-0000000000f2', 'c4900000-0000-4000-8000-0000000000a1', 'scheduled', '2026-12-20'),
  ('c4900000-0000-4000-8000-0000000000e2', 'c4900000-0000-4000-8000-0000000000f3', 'c4900000-0000-4000-8000-0000000000f4', 'c4900000-0000-4000-8000-0000000000a1', 'scheduled', '2026-12-19'),
  ('c4900000-0000-4000-8000-0000000000e3', NULL, NULL, 'c4900000-0000-4000-8000-0000000000a2', 'scheduled', NULL);

SELECT set_config('request.jwt.claim.sub', 'c4900000-0000-4000-8000-000000000001', true);
SET LOCAL ROLE authenticated;
SELECT public.save_competition_stages('c4900000-0000-4000-8000-0000000000a1',
  '[{"kind":"league","name":"League","advance_top_n":4},{"kind":"knockout","name":"Knockout"}]');
CREATE TEMP TABLE _s AS SELECT
  (SELECT id FROM public.competition_stages WHERE season_id = 'c4900000-0000-4000-8000-0000000000a1' AND kind = 'league') AS lg,
  (SELECT id FROM public.competition_stages WHERE season_id = 'c4900000-0000-4000-8000-0000000000a1' AND kind = 'knockout') AS ko;
CREATE FUNCTION pg_temp.slots(p text) RETURNS jsonb LANGUAGE sql AS $$ SELECT replace(p, '@lg', (SELECT lg FROM _s)::text)::jsonb $$;
CREATE FUNCTION pg_temp.save(p text) RETURNS void LANGUAGE sql AS $$ SELECT public.save_bracket_slots((SELECT ko FROM _s), pg_temp.slots(p)) $$;

SELECT lives_ok($$SELECT pg_temp.save('[
  {"code":"SF1","round_label":"Semi-finals","round_order":1,"position":1,"home_source":{"kind":"seed","stage":"@lg","rank":1},"away_source":{"kind":"seed","stage":"@lg","rank":4}},
  {"code":"SF2","round_label":"Semi-finals","round_order":1,"position":2,"home_source":{"kind":"seed","stage":"@lg","rank":2},"away_source":{"kind":"seed","stage":"@lg","rank":3}},
  {"code":"F","round_label":"Final","round_order":2,"position":1,"home_source":{"kind":"winner","slot":"SF1"},"away_source":{"kind":"winner","slot":"SF2"}},
  {"code":"P3","round_label":"Final","round_order":2,"position":2,"home_source":{"kind":"loser","slot":"SF1"},"away_source":null}]')$$,
  'a dictator saves a bracket fed by the league');
SELECT is((SELECT count(*) FROM public.bracket_slots WHERE stage_id = (SELECT ko FROM _s)), 4::bigint, 'four slots');

SELECT throws_ok($$SELECT pg_temp.save('[{"code":"F","round_label":"Final","round_order":1,"position":1,"home_source":{"kind":"winner","slot":"F"},"away_source":null}]')$$,
  '22023', NULL, 'a slot cannot take its own winner (no cycles)');
SELECT throws_ok($$SELECT pg_temp.save('[{"code":"F","round_label":"Final","round_order":2,"position":1,"home_source":{"kind":"winner","slot":"QF9"},"away_source":null}]')$$,
  '22023', NULL, 'an unknown slot is refused');
SELECT throws_ok($$SELECT pg_temp.save('[{"code":"F","round_label":"Final","round_order":1,"position":1,"home_source":{"kind":"seed","stage":"@lg","rank":5},"away_source":null}]')$$,
  '22023', NULL, 'a seed beyond the league''s advancement is refused');
SELECT throws_ok($$SELECT pg_temp.save('[{"code":"F","round_label":"Final","round_order":1,"position":1,"home_source":{"kind":"team","team_id":"c4900000-0000-4000-8000-0000000000f5"},"away_source":null}]')$$,
  '22023', NULL, 'a team from another season is refused');
SELECT throws_ok($$SELECT pg_temp.save('[{"code":"F","round_label":"Final","round_order":1,"position":1,"home_source":{"kind":"seed","stage":"@lg","rank":1,"extra":1},"away_source":null}]')$$,
  '22023', NULL, 'unknown keys in a source are refused');
SELECT throws_ok($$SELECT pg_temp.save('[{"code":"f 1","round_label":"Final","round_order":1,"position":1}]')$$,
  '22023', NULL, 'a code is short capitals and digits');
SELECT throws_ok($$SELECT pg_temp.save('[{"code":"F","round_label":"Final","round_order":1,"position":1},{"code":"F","round_label":"Final","round_order":1,"position":2}]')$$,
  '22023', NULL, 'a code appears once');
SELECT throws_ok($$SELECT public.save_bracket_slots((SELECT lg FROM _s), '[]')$$, 'P0002', NULL, 'a league stage has no slots');

-- Mapping and remapping.
SELECT public.map_bracket_slot((SELECT id FROM bracket_slots WHERE stage_id = (SELECT ko FROM _s) AND code = 'SF1'), 'c4900000-0000-4000-8000-0000000000e1');
SELECT is((SELECT stage_id FROM matches WHERE id = 'c4900000-0000-4000-8000-0000000000e1'), (SELECT ko FROM _s), 'a mapped match moves into the slot''s stage');
CREATE TEMP TABLE _sf1 AS SELECT id FROM public.bracket_slots WHERE stage_id = (SELECT ko FROM _s) AND code = 'SF1';
SELECT public.map_bracket_slot((SELECT id FROM bracket_slots WHERE stage_id = (SELECT ko FROM _s) AND code = 'SF2'), 'c4900000-0000-4000-8000-0000000000e1');
SELECT is((SELECT match_id FROM bracket_slots WHERE stage_id = (SELECT ko FROM _s) AND code = 'SF1'), NULL::uuid, 're-mapping a match clears its old slot');
SELECT is((SELECT match_id FROM bracket_slots WHERE stage_id = (SELECT ko FROM _s) AND code = 'SF2'), 'c4900000-0000-4000-8000-0000000000e1'::uuid, 'and fills the new one');
SELECT public.map_bracket_slot((SELECT id FROM bracket_slots WHERE stage_id = (SELECT ko FROM _s) AND code = 'SF1'), 'c4900000-0000-4000-8000-0000000000e2');
SELECT throws_ok($$SELECT public.map_bracket_slot((SELECT id FROM bracket_slots WHERE stage_id = (SELECT ko FROM _s) AND code = 'F'), 'c4900000-0000-4000-8000-0000000000e3')$$,
  '22023', NULL, 'a match of another season cannot be mapped');
SELECT throws_ok($$SELECT public.set_match_stage('c4900000-0000-4000-8000-0000000000e1', (SELECT lg FROM _s))$$,
  '23514', NULL, 'a mapped match stays in its slot''s stage');

-- Reordering fixtures (their dates) and slots (their places) keeps every slot's identity and match.
RESET ROLE;
UPDATE public.matches SET date = date + interval '7 days' WHERE id = 'c4900000-0000-4000-8000-0000000000e2';
SET LOCAL ROLE authenticated;
SELECT pg_temp.save('[
  {"code":"SF2","round_label":"Semi-finals","round_order":1,"position":1,"home_source":{"kind":"seed","stage":"@lg","rank":2},"away_source":{"kind":"seed","stage":"@lg","rank":3}},
  {"code":"SF1","round_label":"Semi-finals","round_order":1,"position":2,"home_source":{"kind":"seed","stage":"@lg","rank":1},"away_source":{"kind":"seed","stage":"@lg","rank":4}},
  {"code":"F","round_label":"Final","round_order":2,"position":1,"home_source":{"kind":"winner","slot":"SF1"},"away_source":{"kind":"winner","slot":"SF2"}}]');
SELECT is((SELECT id FROM bracket_slots WHERE stage_id = (SELECT ko FROM _s) AND code = 'SF1'), (SELECT id FROM _sf1), 'a slot keeps its id when it moves');
SELECT results_eq($$SELECT code, position::int, match_id FROM bracket_slots WHERE round_order = 1 AND stage_id = (SELECT ko FROM _s) ORDER BY position$$,
  $$VALUES ('SF2'::text, 1, 'c4900000-0000-4000-8000-0000000000e1'::uuid), ('SF1', 2, 'c4900000-0000-4000-8000-0000000000e2'::uuid)$$,
  'swapping places and rescheduling keep each slot''s match');
SELECT is((SELECT count(*) FROM bracket_slots WHERE stage_id = (SELECT ko FROM _s) AND code = 'P3'), 0::bigint, 'an unlisted slot is removed');

SELECT lives_ok($$SELECT public.map_bracket_slot((SELECT id FROM bracket_slots WHERE stage_id = (SELECT ko FROM _s) AND code = 'SF1'), NULL)$$, 'a slot can be cleared');
SELECT is((SELECT stage_id FROM matches WHERE id = 'c4900000-0000-4000-8000-0000000000e2'), (SELECT ko FROM _s), 'the unmapped match keeps its stage');

-- A league stage that seeds the bracket cannot be removed while it does.
SELECT throws_ok($$SELECT public.save_competition_stages('c4900000-0000-4000-8000-0000000000a1',
  (SELECT jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'name', name)) FROM competition_stages WHERE id = (SELECT ko FROM _s)))$$,
  '22023', NULL, 'removing the league that seeds a bracket is refused');
RESET ROLE;
SELECT ok((SELECT count(*) FROM audit_log WHERE table_name = 'bracket_slots' AND actor_id = 'c4900000-0000-4000-8000-000000000001'
  AND changes ? 'match_id') >= 3, 'mapping changes are audited with the dictator as actor');

SELECT * FROM finish();
ROLLBACK;
