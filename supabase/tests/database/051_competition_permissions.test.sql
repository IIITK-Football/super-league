-- Group: database. Only a dictator configures stages and brackets: captains, scorers (even of the season), editors,
-- normal accounts and visitors are refused by every writer, nobody writes the tables directly, and visitors read the
-- stages and slots of public seasons only.
BEGIN;
SELECT plan(20);

INSERT INTO auth.users (id, aud, role, email)
SELECT ('c5100000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 'comp-perm' || n || '@iiitkottayam.ac.in' FROM generate_series(1, 5) n;
-- 1 dictator, 2 captain, 3 scorer, 4 editor, 5 normal
INSERT INTO public.user_roles (user_id, role) VALUES
  ('c5100000-0000-4000-8000-000000000001', 'dictator'), ('c5100000-0000-4000-8000-000000000002', 'captain'),
  ('c5100000-0000-4000-8000-000000000003', 'scorer'), ('c5100000-0000-4000-8000-000000000004', 'editor');
INSERT INTO public.divisions (id, slug, name, visibility) VALUES ('c5100000-0000-4000-8000-0000000000d1', 'comp-perm', 'Permissions test', 'public');
INSERT INTO public.seasons (id, division_id, slug, name, visibility) VALUES
  ('c5100000-0000-4000-8000-0000000000a1', 'c5100000-0000-4000-8000-0000000000d1', 'open', 'Open', 'public'),
  ('c5100000-0000-4000-8000-0000000000a2', 'c5100000-0000-4000-8000-0000000000d1', 'hidden', 'Hidden', 'hidden');
INSERT INTO public.teams (id, name) VALUES ('c5100000-0000-4000-8000-0000000000f1', 'Perm A'), ('c5100000-0000-4000-8000-0000000000f2', 'Perm B');
INSERT INTO public.team_entries (id, team_id, season_id) VALUES
  ('c5100000-0000-4000-8000-0000000000b1', 'c5100000-0000-4000-8000-0000000000f1', 'c5100000-0000-4000-8000-0000000000a1'),
  ('c5100000-0000-4000-8000-0000000000b2', 'c5100000-0000-4000-8000-0000000000f2', 'c5100000-0000-4000-8000-0000000000a1');
INSERT INTO public.captain_assignments (team_entry_id, user_id) VALUES ('c5100000-0000-4000-8000-0000000000b1', 'c5100000-0000-4000-8000-000000000002');
INSERT INTO public.scorer_assignments (user_id, season_id) VALUES ('c5100000-0000-4000-8000-000000000003', 'c5100000-0000-4000-8000-0000000000a1');
INSERT INTO public.matches (id, home_team_id, away_team_id, season_id, status) VALUES
  ('c5100000-0000-4000-8000-0000000000e1', 'c5100000-0000-4000-8000-0000000000f1', 'c5100000-0000-4000-8000-0000000000f2', 'c5100000-0000-4000-8000-0000000000a1', 'scheduled');
INSERT INTO public.competition_stages (id, season_id, kind, name, sort_order) VALUES
  ('c5100000-0000-4000-8000-0000000000c1', 'c5100000-0000-4000-8000-0000000000a1', 'knockout', 'Knockout', 1),
  ('c5100000-0000-4000-8000-0000000000c2', 'c5100000-0000-4000-8000-0000000000a2', 'knockout', 'Hidden knockout', 1);
INSERT INTO public.bracket_slots (id, stage_id, code, round_label, round_order, position) VALUES
  ('c5100000-0000-4000-8000-000000000051', 'c5100000-0000-4000-8000-0000000000c1', 'F', 'Final', 1, 1),
  ('c5100000-0000-4000-8000-000000000052', 'c5100000-0000-4000-8000-0000000000c2', 'F', 'Final', 1, 1);

-- Runs p_sql as account n (NULL: a visitor) and returns the error code, or 'ok'.
CREATE FUNCTION pg_temp.code_as(p_n integer, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  IF p_n IS NULL THEN
    PERFORM set_config('request.jwt.claim.sub', '', true);
    SET LOCAL ROLE anon;
  ELSE
    PERFORM set_config('request.jwt.claim.sub', 'c5100000-0000-4000-8000-00000000000' || p_n, true);
    SET LOCAL ROLE authenticated;
  END IF;
  EXECUTE p_sql;
  RESET ROLE;
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN SQLSTATE;
END;
$$;
GRANT EXECUTE ON FUNCTION pg_temp.code_as(integer, text) TO anon, authenticated;

CREATE TEMP TABLE _calls (label text, sql text);
INSERT INTO _calls VALUES
  ('save stages', $$SELECT public.save_competition_stages('c5100000-0000-4000-8000-0000000000a1', '[{"kind":"league","name":"L"}]')$$),
  ('save slots', $$SELECT public.save_bracket_slots('c5100000-0000-4000-8000-0000000000c1', '[]')$$),
  ('map a slot', $$SELECT public.map_bracket_slot('c5100000-0000-4000-8000-000000000051', 'c5100000-0000-4000-8000-0000000000e1')$$),
  ('fill a slot', $$SELECT public.fill_bracket_slot('c5100000-0000-4000-8000-000000000051', 'c5100000-0000-4000-8000-0000000000f1', 'c5100000-0000-4000-8000-0000000000f2')$$),
  ('decide a conflict', $$SELECT public.decide_bracket_conflict('c5100000-0000-4000-8000-000000000051', 'keep', NULL, NULL)$$);
GRANT SELECT ON _calls TO anon, authenticated;

-- Each writer: refused (42501) for the captain, scorer, editor and normal account; not callable by visitors.
SELECT is((SELECT string_agg(DISTINCT pg_temp.code_as(n, sql), ',') FROM _calls, unnest(ARRAY[2, 3, 4, 5]) n WHERE label = c.label), '42501',
  c.label || ': refused for captain, scorer, editor and normal accounts')
FROM (SELECT label FROM _calls) c;
SELECT is((SELECT string_agg(DISTINCT pg_temp.code_as(NULL, sql), ',') FROM _calls WHERE label = c.label), '42501', c.label || ': refused for visitors')
FROM (SELECT label FROM _calls) c;
SELECT is(pg_temp.code_as(3, $$SELECT public.set_match_stage('c5100000-0000-4000-8000-0000000000e1', 'c5100000-0000-4000-8000-0000000000c1')$$), '42501',
  'a scorer of the season cannot move a match between stages');
SELECT is(pg_temp.code_as(3, $$UPDATE public.matches SET stage_id = 'c5100000-0000-4000-8000-0000000000c1' WHERE id = 'c5100000-0000-4000-8000-0000000000e1'$$), '42501',
  'nor write the stage column directly');
SELECT is(pg_temp.code_as(1, $$INSERT INTO public.competition_stages (season_id, kind, name, sort_order) VALUES ('c5100000-0000-4000-8000-0000000000a1', 'league', 'Direct', 2)$$),
  '42501', 'even a dictator writes stages only through the functions');
SELECT is(pg_temp.code_as(1, $$UPDATE public.bracket_slots SET manual = true WHERE id = 'c5100000-0000-4000-8000-000000000051'$$),
  '42501', 'even a dictator writes slots only through the functions');
SELECT is(pg_temp.code_as(1, $$SELECT public.map_bracket_slot('c5100000-0000-4000-8000-000000000051', 'c5100000-0000-4000-8000-0000000000e1')$$), 'ok', 'a dictator maps a slot');

-- Reading
SELECT set_config('request.jwt.claim.sub', '', true);
SET LOCAL ROLE anon;
SELECT is((SELECT count(*) FROM public.competition_stages WHERE season_id IN ('c5100000-0000-4000-8000-0000000000a1', 'c5100000-0000-4000-8000-0000000000a2')), 1::bigint,
  'visitors read the stages of public seasons only');
SELECT is((SELECT count(*) FROM public.bracket_slots WHERE id IN ('c5100000-0000-4000-8000-000000000051', 'c5100000-0000-4000-8000-000000000052')), 1::bigint,
  'and their slots');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'c5100000-0000-4000-8000-000000000001', true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*) FROM public.bracket_slots WHERE id IN ('c5100000-0000-4000-8000-000000000051', 'c5100000-0000-4000-8000-000000000052')), 2::bigint,
  'a dictator reads hidden seasons'' brackets too');
RESET ROLE;

SELECT is((SELECT count(*)::int FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
    AND p.proname IN ('match_has_play', 'bracket_source_problem', 'season_bracket_problem', 'format_of_stages', 'slot_fixture', 'check_slot_teams', 'backfill_legacy_brackets')
    AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE'))), 0,
  'internal helpers cannot be called through the API');
SELECT is((SELECT count(*)::int FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
    AND p.proname IN ('save_competition_stages', 'save_bracket_slots', 'set_match_stage', 'map_bracket_slot', 'fill_bracket_slot', 'decide_bracket_conflict')
    AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR NOT p.prosecdef
         OR NOT EXISTS (SELECT 1 FROM unnest(p.proconfig) c WHERE c = 'search_path=""'))), 0,
  'the writers are definer functions with an empty search path that visitors cannot call');

SELECT * FROM finish();
ROLLBACK;
