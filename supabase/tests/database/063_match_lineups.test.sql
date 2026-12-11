-- Group: database. Team lineups: the three formations count the goalkeeper first; duplicates, incomplete submissions and
-- players outside the squad are refused; a draft is private; submitting opens 30 minutes before kickoff and closes at
-- kickoff for a captain, while a dictator can override; both lineups publish together, at kickoff the submitted one
-- publishes and the other shows as missing; a reschedule keeps a public lineup and recalculates the window. Rolled back.
BEGIN;
SELECT plan(38);

INSERT INTO auth.users (id, aud, role, email) VALUES
  ('e6300000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'lu.dictator@iiitkottayam.ac.in'),
  ('e6300000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'lu.home@iiitkottayam.ac.in'),
  ('e6300000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'lu.away@iiitkottayam.ac.in'),
  ('e6300000-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'lu.scorer@iiitkottayam.ac.in'),
  ('e6300000-0000-4000-8000-000000000005', 'authenticated', 'authenticated', 'lu.normal@iiitkottayam.ac.in');
INSERT INTO public.user_roles (user_id, role) VALUES
  ('e6300000-0000-4000-8000-000000000001', 'dictator'), ('e6300000-0000-4000-8000-000000000002', 'captain'),
  ('e6300000-0000-4000-8000-000000000003', 'captain'), ('e6300000-0000-4000-8000-000000000004', 'scorer');
INSERT INTO public.divisions (id, slug, name, visibility) VALUES ('e6300000-0000-4000-8000-0000000000d1', 'lineup-test', 'Lineup test', 'public');
INSERT INTO public.seasons (id, division_id, slug, name, visibility, status, is_current) VALUES
  ('e6300000-0000-4000-8000-0000000000a1', 'e6300000-0000-4000-8000-0000000000d1', 'one', 'One', 'public', 'active', true);
INSERT INTO public.teams (id, name) VALUES
  ('e6300000-0000-4000-8000-0000000000f1', 'Lineup Home'), ('e6300000-0000-4000-8000-0000000000f2', 'Lineup Away'),
  ('e6300000-0000-4000-8000-0000000000f3', 'Lineup Other');
INSERT INTO public.team_entries (id, team_id, season_id) VALUES
  ('e6300000-0000-4000-8000-0000000000b1', 'e6300000-0000-4000-8000-0000000000f1', 'e6300000-0000-4000-8000-0000000000a1'),
  ('e6300000-0000-4000-8000-0000000000b2', 'e6300000-0000-4000-8000-0000000000f2', 'e6300000-0000-4000-8000-0000000000a1'),
  ('e6300000-0000-4000-8000-0000000000b3', 'e6300000-0000-4000-8000-0000000000f3', 'e6300000-0000-4000-8000-0000000000a1');
INSERT INTO public.captain_assignments (team_entry_id, user_id) VALUES
  ('e6300000-0000-4000-8000-0000000000b1', 'e6300000-0000-4000-8000-000000000002'),
  ('e6300000-0000-4000-8000-0000000000b2', 'e6300000-0000-4000-8000-000000000003');
-- 12 players for home (squad), 11 for away, 1 outside both.
INSERT INTO public.players (id, first_name, last_name)
  SELECT ('e6300000-0000-4000-8000-00000000' || lpad(n::text, 4, '0'))::uuid, 'Pl' || n, 'Sq' || n FROM generate_series(1, 24) n;
INSERT INTO public.roster_memberships (player_id, team_entry_id, season_id, jersey_number)
  SELECT ('e6300000-0000-4000-8000-00000000' || lpad(n::text, 4, '0'))::uuid, 'e6300000-0000-4000-8000-0000000000b1', 'e6300000-0000-4000-8000-0000000000a1', n
  FROM generate_series(1, 12) n;
INSERT INTO public.roster_memberships (player_id, team_entry_id, season_id, jersey_number)
  SELECT ('e6300000-0000-4000-8000-00000000' || lpad(n::text, 4, '0'))::uuid, 'e6300000-0000-4000-8000-0000000000b2', 'e6300000-0000-4000-8000-0000000000a1', n - 12
  FROM generate_series(13, 23) n;
INSERT INTO public.matches (id, home_team_id, away_team_id, season_id, status, date) VALUES
  ('e6300000-0000-4000-8000-0000000000e1', 'e6300000-0000-4000-8000-0000000000f1', 'e6300000-0000-4000-8000-0000000000f2',
   'e6300000-0000-4000-8000-0000000000a1', 'scheduled', now() + interval '2 days');

CREATE FUNCTION pg_temp.ids(p_from integer, p_to integer) RETURNS jsonb LANGUAGE sql AS $$
  SELECT coalesce(jsonb_agg(('e6300000-0000-4000-8000-00000000' || lpad(n::text, 4, '0'))), '[]') FROM generate_series(p_from, p_to) n
$$;
CREATE FUNCTION pg_temp.as_user(p_n integer, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  IF p_n IS NULL THEN
    PERFORM set_config('request.jwt.claims', '', true);
    PERFORM set_config('request.jwt.claim.sub', '', true);
    SET LOCAL ROLE anon;
  ELSE
    PERFORM set_config('request.jwt.claim.sub', 'e6300000-0000-4000-8000-00000000000' || p_n, true);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', 'e6300000-0000-4000-8000-00000000000' || p_n, 'role', 'authenticated')::text, true);
    SET LOCAL ROLE authenticated;
  END IF;
  BEGIN EXECUTE p_sql; v := 'ok'; EXCEPTION WHEN OTHERS THEN v := SQLSTATE; END;
  RESET ROLE;
  RETURN v;
END;
$$;
-- The view as a caller; the answer is kept in a temp table so it can be read as the superuser.
CREATE TEMP TABLE _view (v jsonb);
GRANT ALL ON _view TO anon, authenticated;
CREATE FUNCTION pg_temp.view_as(p_n integer) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE r jsonb;
BEGIN
  DELETE FROM _view;
  PERFORM pg_temp.as_user(p_n, $q$INSERT INTO _view SELECT public.match_lineups_view('e6300000-0000-4000-8000-0000000000e1')$q$);
  SELECT v INTO r FROM _view;
  RETURN r;
END;
$$;
CREATE FUNCTION pg_temp.team(p_view jsonb, p_side text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT t FROM jsonb_array_elements(p_view -> 'teams') t WHERE t ->> 'side' = p_side
$$;
CREATE FUNCTION pg_temp.save(p_n integer, p_entry text, p_form text, p_slots jsonb, p_submit boolean) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.as_user(p_n, format('SELECT public.save_match_lineup(%L, %L, %L, %L::jsonb, %s)',
    'e6300000-0000-4000-8000-0000000000e1', 'e6300000-0000-4000-8000-0000000000' || p_entry, p_form, p_slots::text, p_submit::text))
$$;

-- Formations and drafts (before the window).
SELECT is((SELECT array_agg(key || ':' || size ORDER BY sort_order) FROM public.lineup_formations), ARRAY['1-2-2:5', '1-3-3-2:9', '1-4-3-3:11'], 'the three formations count the goalkeeper first');
SELECT is(pg_temp.save(2, 'b1', '1-2-2', pg_temp.ids(1, 5), false), 'ok', 'a captain saves a 5-a-side draft');
SELECT is(pg_temp.save(2, 'b1', '1-3-3-2', pg_temp.ids(1, 9), false), 'ok', 'and a 9-a-side draft');
SELECT is(pg_temp.save(2, 'b1', '1-4-3-3', pg_temp.ids(1, 11), false), 'ok', 'and an 11-a-side draft');
SELECT is((SELECT count(*) FROM public.match_lineup_slots), 11::bigint, 'one lineup per team and match: slots were replaced');
SELECT is(pg_temp.save(2, 'b1', '1-2-2', pg_temp.ids(1, 4), false), '22023', 'a lineup with the wrong number of positions is refused');
SELECT is(pg_temp.save(2, 'b1', '1-2-2', '["e6300000-0000-4000-8000-000000000001","e6300000-0000-4000-8000-000000000001","e6300000-0000-4000-8000-000000000002","e6300000-0000-4000-8000-000000000003","e6300000-0000-4000-8000-000000000004"]'::jsonb, false), '22023', 'a duplicate is refused');
SELECT is(pg_temp.save(2, 'b1', '1-2-2', '["e6300000-0000-4000-8000-000000000001","e6300000-0000-4000-8000-000000000002","e6300000-0000-4000-8000-000000000003","e6300000-0000-4000-8000-000000000004","e6300000-0000-4000-8000-000000000013"]'::jsonb, false), '22023', 'a player from another team is refused');
SELECT is((SELECT count(*) FROM public.roster_memberships WHERE team_entry_id = 'e6300000-0000-4000-8000-0000000000b1'), 12::bigint, 'the roster is unchanged');
SELECT is(pg_temp.save(2, 'b1', '1-9-9', pg_temp.ids(1, 5), false), '22023', 'an unknown formation is refused');
SELECT is(pg_temp.save(2, 'b1', '1-2-2', pg_temp.ids(1, 5), true), '42501', 'submitting before the window is refused');
SELECT is(pg_temp.save(2, 'b2', '1-2-2', pg_temp.ids(13, 17), false), '42501', 'a captain cannot save another team''s lineup');
SELECT is(pg_temp.save(3, 'b1', '1-2-2', pg_temp.ids(1, 5), false), '42501', 'nor can the other captain');
SELECT is(pg_temp.save(4, 'b1', '1-2-2', pg_temp.ids(1, 5), false), '42501', 'a scorer cannot write');
SELECT is(pg_temp.save(5, 'b1', '1-2-2', pg_temp.ids(1, 5), false), '42501', 'a normal account cannot write');
SELECT is(pg_temp.save(NULL, 'b1', '1-2-2', pg_temp.ids(1, 5), false), '42501', 'a signed-out visitor cannot write');
SELECT is(pg_temp.as_user(NULL, $$SELECT * FROM public.match_lineups$$), '42501', 'the tables are closed to visitors');

-- A draft is private.
SELECT is(jsonb_array_length(pg_temp.team(pg_temp.view_as(NULL), 'home') -> 'slots'), 0, 'a visitor sees no slots of a draft');
SELECT is(pg_temp.team(pg_temp.view_as(NULL), 'home') ->> 'state', 'waiting', 'and the team waits');
SELECT is(pg_temp.team(pg_temp.view_as(3), 'home') ->> 'formation', NULL, 'the other captain sees no draft either');
SELECT is(jsonb_array_length(pg_temp.team(pg_temp.view_as(2), 'home') -> 'slots'), 11, 'the captain sees their own draft');

-- Inside the window: incomplete is refused, a complete submission is accepted, and stays private until both are in.
UPDATE public.matches SET date = now() + interval '20 minutes' WHERE id = 'e6300000-0000-4000-8000-0000000000e1';
SELECT is(pg_temp.save(2, 'b1', '1-2-2', pg_temp.ids(1, 4) || 'null'::jsonb, true), '22023', 'an incomplete submission is refused');
SELECT is(pg_temp.save(2, 'b1', '1-2-2', pg_temp.ids(1, 5), true), 'ok', 'a complete submission in the window is accepted');
SELECT is(pg_temp.team(pg_temp.view_as(NULL), 'home') ->> 'state', 'waiting', 'one submission stays private before kickoff');
SELECT is(pg_temp.save(3, 'b2', '1-2-2', pg_temp.ids(13, 17), true), 'ok', 'the other captain submits');
SELECT is(pg_temp.team(pg_temp.view_as(NULL), 'home') ->> 'state', 'published', 'both are published together');
SELECT is(jsonb_array_length(pg_temp.team(pg_temp.view_as(NULL), 'away') -> 'slots'), 5, 'a visitor sees the starting positions');
SELECT is(pg_temp.team(pg_temp.view_as(NULL), 'away') -> 'roster', NULL, 'and no squad list');

-- A change to a submitted lineup inside the window stays submitted.
SELECT is(pg_temp.save(2, 'b1', '1-2-2', pg_temp.ids(2, 6), false), 'ok', 'a change inside the window is allowed');
SELECT is((SELECT status FROM public.match_lineups WHERE team_entry_id = 'e6300000-0000-4000-8000-0000000000b1'), 'submitted', 'and it stays submitted');

-- Reschedule: the public lineup stays visible; the window moves, so an edit outside it is refused.
UPDATE public.matches SET date = now() + interval '3 hours' WHERE id = 'e6300000-0000-4000-8000-0000000000e1';
SELECT is(pg_temp.team(pg_temp.view_as(NULL), 'home') ->> 'state', 'published', 'a rescheduled match keeps its public lineup');
SELECT is(pg_temp.save(2, 'b1', '1-2-2', pg_temp.ids(3, 7), false), '42501', 'an edit outside the recalculated window is refused');
SELECT is((SELECT array_agg(player_id::text ORDER BY slot) FROM public.match_lineup_slots s JOIN public.match_lineups l ON l.id = s.lineup_id
  WHERE l.team_entry_id = 'e6300000-0000-4000-8000-0000000000b1')::text[], (SELECT array_agg(x ORDER BY ord) FROM jsonb_array_elements_text(pg_temp.ids(2, 6)) WITH ORDINALITY t(x, ord)), 'the previous lineup survives');

-- Kickoff: captains are locked out, a dictator may override, a missing lineup shows as missing.
UPDATE public.matches SET date = now() - interval '1 minute' WHERE id = 'e6300000-0000-4000-8000-0000000000e1';
SELECT is(pg_temp.save(2, 'b1', '1-2-2', pg_temp.ids(1, 5), false), '42501', 'a captain cannot edit at or after kickoff');
SELECT is(pg_temp.save(1, 'b1', '1-2-2', pg_temp.ids(1, 5), false), 'ok', 'a dictator can override the lock');

DELETE FROM public.match_lineups WHERE team_entry_id = 'e6300000-0000-4000-8000-0000000000b2';
SELECT is(pg_temp.team(pg_temp.view_as(NULL), 'away') ->> 'state', 'missing', 'after kickoff a team without a lineup shows as missing');
SELECT is(pg_temp.team(pg_temp.view_as(NULL), 'home') ->> 'state', 'published', 'while the submitted one is public');
SELECT is((pg_temp.team(pg_temp.view_as(1), 'away') ->> 'can_edit')::boolean, true, 'a dictator may edit either team');

SELECT * FROM finish();
ROLLBACK;
