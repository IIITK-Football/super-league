-- Group: database. Advancement writes are explicit: filling a slot sets an unplayed fixture's teams (or creates the
-- fixture) and never touches a played one or a pinned slot; a conflict with a played tie is kept (pinned) or replaced
-- by a new fixture, the played match keeping its result, history and stage; every decision is recorded and audited.
-- The legacy layouts of the original divisions become slots mapped as the site showed them, once.
BEGIN;
SELECT plan(21);

INSERT INTO auth.users (id, aud, role, email) VALUES
  ('c5200000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'conflict-dictator@iiitkottayam.ac.in');
INSERT INTO public.user_roles (user_id, role) VALUES ('c5200000-0000-4000-8000-000000000001', 'dictator');
INSERT INTO public.divisions (id, slug, name, visibility) VALUES ('c5200000-0000-4000-8000-0000000000d1', 'conflict-test', 'Conflict test', 'public');
INSERT INTO public.seasons (id, division_id, slug, name, visibility) VALUES ('c5200000-0000-4000-8000-0000000000a1', 'c5200000-0000-4000-8000-0000000000d1', 'one', 'One', 'public');
INSERT INTO public.teams (id, name) SELECT ('c5200000-0000-4000-8000-0000000000f' || n)::uuid, 'Conflict ' || n FROM generate_series(1, 5) n;
INSERT INTO public.team_entries (team_id, season_id)
  SELECT ('c5200000-0000-4000-8000-0000000000f' || n)::uuid, 'c5200000-0000-4000-8000-0000000000a1' FROM generate_series(1, 4) n;
-- e1: a played semi-final (team 1 v team 3), e2: an unplayed one (team 2 v team 4)
INSERT INTO public.matches (id, home_team_id, away_team_id, season_id, status) VALUES
  ('c5200000-0000-4000-8000-0000000000e1', 'c5200000-0000-4000-8000-0000000000f1', 'c5200000-0000-4000-8000-0000000000f3', 'c5200000-0000-4000-8000-0000000000a1', 'completed'),
  ('c5200000-0000-4000-8000-0000000000e2', 'c5200000-0000-4000-8000-0000000000f2', 'c5200000-0000-4000-8000-0000000000f4', 'c5200000-0000-4000-8000-0000000000a1', 'scheduled');
INSERT INTO public.match_events (match_id, team_id, kind, source) VALUES
  ('c5200000-0000-4000-8000-0000000000e1', 'c5200000-0000-4000-8000-0000000000f1', 'goal', 'migration');

SELECT set_config('request.jwt.claim.sub', 'c5200000-0000-4000-8000-000000000001', true);
SET LOCAL ROLE authenticated;
SELECT public.save_competition_stages('c5200000-0000-4000-8000-0000000000a1', '[{"kind":"knockout","name":"Cup"}]');
CREATE TEMP TABLE _s AS SELECT id AS ko FROM public.competition_stages WHERE season_id = 'c5200000-0000-4000-8000-0000000000a1';
SELECT public.save_bracket_slots((SELECT ko FROM _s), '[
  {"code":"SF1","round_label":"Semi-finals","round_order":1,"position":1},
  {"code":"SF2","round_label":"Semi-finals","round_order":1,"position":2},
  {"code":"F","round_label":"Final","round_order":2,"position":1,"home_source":{"kind":"winner","slot":"SF1"},"away_source":{"kind":"winner","slot":"SF2"}}]');
CREATE FUNCTION pg_temp.slot(p_code text) RETURNS uuid LANGUAGE sql AS $$ SELECT id FROM public.bracket_slots WHERE stage_id = (SELECT ko FROM _s) AND code = p_code $$;
SELECT public.map_bracket_slot(pg_temp.slot('SF1'), 'c5200000-0000-4000-8000-0000000000e1');
SELECT public.map_bracket_slot(pg_temp.slot('SF2'), 'c5200000-0000-4000-8000-0000000000e2');

-- Filling
SELECT throws_ok($$SELECT public.fill_bracket_slot(pg_temp.slot('SF1'), 'c5200000-0000-4000-8000-0000000000f2', 'c5200000-0000-4000-8000-0000000000f3')$$,
  '23514', 'This tie has been played; review the conflict instead', 'a played tie is never refilled');
SELECT is(public.fill_bracket_slot(pg_temp.slot('SF2'), 'c5200000-0000-4000-8000-0000000000f4', 'c5200000-0000-4000-8000-0000000000f2'),
  'c5200000-0000-4000-8000-0000000000e2'::uuid, 'an unplayed fixture is filled in place');
SELECT is((SELECT home_team_id FROM matches WHERE id = 'c5200000-0000-4000-8000-0000000000e2'), 'c5200000-0000-4000-8000-0000000000f4'::uuid, 'with the expected teams');
SELECT throws_ok($$SELECT public.fill_bracket_slot(pg_temp.slot('F'), 'c5200000-0000-4000-8000-0000000000f5', 'c5200000-0000-4000-8000-0000000000f1')$$,
  '22023', NULL, 'a team outside the season is refused');
SELECT throws_ok($$SELECT public.fill_bracket_slot(pg_temp.slot('F'), 'c5200000-0000-4000-8000-0000000000f1', 'c5200000-0000-4000-8000-0000000000f1')$$,
  '22023', NULL, 'a team cannot play itself');
SELECT lives_ok($$SELECT public.fill_bracket_slot(pg_temp.slot('F'), 'c5200000-0000-4000-8000-0000000000f1', NULL)$$,
  'a slot without a fixture gets a new one, its other side still open');
SELECT results_eq($$SELECT m.status::text, m.home_team_id, m.away_team_id, m.stage_id FROM bracket_slots b JOIN matches m ON m.id = b.match_id WHERE b.id = pg_temp.slot('F')$$,
  $$VALUES ('scheduled'::text, 'c5200000-0000-4000-8000-0000000000f1'::uuid, NULL::uuid, (SELECT ko FROM _s))$$, 'the new fixture is scheduled in the stage');

-- Conflicts
SELECT throws_ok($$SELECT public.decide_bracket_conflict(pg_temp.slot('SF2'), 'keep', NULL, NULL)$$,
  '23514', NULL, 'an unplayed tie has no conflict to decide');
SELECT throws_ok($$SELECT public.decide_bracket_conflict(pg_temp.slot('SF1'), 'swap', NULL, NULL)$$, '22023', NULL, 'a decision is keep or replace');
SELECT is(public.decide_bracket_conflict(pg_temp.slot('SF1'), 'keep', NULL, NULL), 'c5200000-0000-4000-8000-0000000000e1'::uuid, 'keep leaves the played tie in the slot');
SELECT results_eq($$SELECT manual, decision FROM bracket_slots WHERE id = pg_temp.slot('SF1')$$, $$VALUES (true, 'keep'::text)$$, 'and pins it, recording the decision');
SELECT throws_ok($$SELECT public.fill_bracket_slot(pg_temp.slot('SF1'), 'c5200000-0000-4000-8000-0000000000f2', 'c5200000-0000-4000-8000-0000000000f3')$$,
  '23514', 'This slot is pinned to its fixture', 'a pinned slot is not filled');

CREATE TEMP TABLE _new AS SELECT public.decide_bracket_conflict(pg_temp.slot('SF1'), 'replace',
  'c5200000-0000-4000-8000-0000000000f2', 'c5200000-0000-4000-8000-0000000000f3') AS id;
SELECT isnt((SELECT id FROM _new), 'c5200000-0000-4000-8000-0000000000e1'::uuid, 'replace maps a new fixture');
SELECT results_eq($$SELECT match_id, manual, decision FROM bracket_slots WHERE id = pg_temp.slot('SF1')$$,
  $$VALUES ((SELECT id FROM _new), false, 'replace'::text)$$, 'the slot holds the new fixture and the decision');
SELECT results_eq($$SELECT home_team_id, away_team_id, status::text FROM matches WHERE id = (SELECT id FROM _new)$$,
  $$VALUES ('c5200000-0000-4000-8000-0000000000f2'::uuid, 'c5200000-0000-4000-8000-0000000000f3'::uuid, 'scheduled'::text)$$, 'for the expected teams');
SELECT results_eq($$SELECT home_score, away_score, status::text, stage_id, (SELECT count(*)::int FROM match_events WHERE match_id = m.id) FROM matches m WHERE id = 'c5200000-0000-4000-8000-0000000000e1'$$,
  $$VALUES (1, 0, 'completed'::text, (SELECT ko FROM _s), 1)$$, 'the played match keeps its result, events and stage');
RESET ROLE;
SELECT ok((SELECT count(*) FROM audit_log WHERE table_name = 'bracket_slots' AND record_id = pg_temp.slot('SF1')::text
  AND actor_id = 'c5200000-0000-4000-8000-000000000001' AND changes ? 'decision') >= 2, 'both decisions are audited');

-- Legacy layouts: a season of an original division gets the layout the site drew, mapped in the order it was drawn.
INSERT INTO public.divisions (id, slug, name, visibility) VALUES ('c5200000-0000-4000-8000-0000000000d2', 'freshers', 'Original slug fixture', 'public')
  ON CONFLICT (slug) DO NOTHING;
INSERT INTO public.seasons (id, division_id, slug, name, visibility)
  SELECT 'c5200000-0000-4000-8000-0000000000a2', id, 'legacy-layout', 'Legacy', 'public' FROM public.divisions WHERE slug = 'freshers';
INSERT INTO public.team_entries (team_id, season_id)
  SELECT ('c5200000-0000-4000-8000-0000000000f' || n)::uuid, 'c5200000-0000-4000-8000-0000000000a2' FROM generate_series(1, 2) n;
INSERT INTO public.matches (id, home_team_id, away_team_id, season_id, status, date)
  SELECT ('c5200000-0000-4000-8000-00000000009' || n)::uuid, 'c5200000-0000-4000-8000-0000000000f1', 'c5200000-0000-4000-8000-0000000000f2',
         'c5200000-0000-4000-8000-0000000000a2', 'scheduled', CASE WHEN n = 1 THEN NULL ELSE '2026-01-01'::timestamptz + (10 - n) * interval '1 day' END
  FROM generate_series(1, 3) n;
SELECT ok(public.backfill_legacy_brackets() >= 1, 'a season of an original division is converted');
SELECT is(public.backfill_legacy_brackets(), 0, 'the conversion is repeatable');
SELECT results_eq($$SELECT b.code, b.match_id FROM bracket_slots b JOIN competition_stages st ON st.id = b.stage_id
    WHERE st.season_id = 'c5200000-0000-4000-8000-0000000000a2' AND b.match_id IS NOT NULL ORDER BY b.round_order, b.position$$,
  $$VALUES ('QF1'::text, 'c5200000-0000-4000-8000-000000000093'::uuid), ('QF2', 'c5200000-0000-4000-8000-000000000092'::uuid), ('QF3', 'c5200000-0000-4000-8000-000000000091'::uuid)$$,
  'matches fill the layout by date, undated last, as the page drew them');
SELECT results_eq($$SELECT count(*)::int, (SELECT format FROM seasons WHERE id = 'c5200000-0000-4000-8000-0000000000a2'),
    (SELECT away_source FROM bracket_slots b2 WHERE b2.stage_id = min(b.stage_id::text)::uuid AND b2.code = 'SF2')
    FROM bracket_slots b JOIN competition_stages st ON st.id = b.stage_id WHERE st.season_id = 'c5200000-0000-4000-8000-0000000000a2'$$,
  $$VALUES (7, 'knockout'::text, '{"kind":"winner","slot":"QF3"}'::jsonb)$$, 'seven slots with their sources, and the season is a knockout');

SELECT * FROM finish();
ROLLBACK;
