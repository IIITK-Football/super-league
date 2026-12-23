-- Group: database (match-operations). Fixture share posters (SL-128): record_match_poster is the only writer of the
-- poster columns, allowed for a dictator and a scorer assigned to the match and refused for everyone else; it accepts
-- only the match's own poster files, keeps the current and previous versions and releases the rest; every change is
-- audited. The database marks a stored poster stale when what it shows changes. Rolled back.
BEGIN;
SELECT plan(47);

-- Fixture: one match of the current Ridge Cup season, a pictured player per side, and one account per role --------
CREATE TEMP TABLE _w AS
SELECT s.id AS season_id, e1.team_id AS ta, e2.team_id AS tb, e1.id AS ea,
  (SELECT player_id FROM public.roster_memberships WHERE team_entry_id = e1.id ORDER BY player_id LIMIT 1) AS pa,
  (SELECT player_id FROM public.roster_memberships WHERE team_entry_id = e1.id ORDER BY player_id OFFSET 1 LIMIT 1) AS pa2,
  'f1000000-0000-4000-8000-0000000000b1'::uuid AS pb, e2.id AS eb
FROM public.seasons s JOIN public.divisions d ON d.id = s.division_id AND d.slug = 'ridge-cup'
JOIN LATERAL (SELECT id, team_id FROM public.team_entries WHERE season_id = s.id ORDER BY id LIMIT 1) e1 ON true
JOIN LATERAL (SELECT id, team_id FROM public.team_entries WHERE season_id = s.id ORDER BY id OFFSET 1 LIMIT 1) e2 ON true
WHERE s.is_current;
GRANT SELECT ON _w TO authenticated, anon;
-- A fresh away player with no goals, so their roster place can be removed.
INSERT INTO public.players (id, first_name, last_name, image_url) VALUES ('f1000000-0000-4000-8000-0000000000b1', 'Poster', 'Player', 'data:image/svg+xml;base64,AA==');
INSERT INTO public.roster_memberships (player_id, team_entry_id, season_id) SELECT pb, eb, season_id FROM _w;
INSERT INTO public.matches (id, home_team_id, away_team_id, season_id, status, date) VALUES
  ('f1000000-0000-4000-8000-000000000001', (SELECT ta FROM _w), (SELECT tb FROM _w), (SELECT season_id FROM _w), 'scheduled', now() + interval '2 days'),
  ('f1000000-0000-4000-8000-000000000002', (SELECT ta FROM _w), NULL, (SELECT season_id FROM _w), 'scheduled', now() + interval '3 days');
INSERT INTO auth.users (id, aud, role, email, encrypted_password, created_at, updated_at) VALUES
  ('f1000000-0000-4000-8000-000000000a01', 'authenticated', 'authenticated', 'poster.boss@iiitkottayam.ac.in', '', now(), now()),
  ('f1000000-0000-4000-8000-000000000a02', 'authenticated', 'authenticated', 'poster.scorer@iiitkottayam.ac.in', '', now(), now()),
  ('f1000000-0000-4000-8000-000000000a03', 'authenticated', 'authenticated', 'poster.other@iiitkottayam.ac.in', '', now(), now()),
  ('f1000000-0000-4000-8000-000000000a04', 'authenticated', 'authenticated', 'poster.captain@iiitkottayam.ac.in', '', now(), now()),
  ('f1000000-0000-4000-8000-000000000a05', 'authenticated', 'authenticated', 'poster.fan@iiitkottayam.ac.in', '', now(), now());
INSERT INTO public.user_roles (user_id, role) VALUES
  ('f1000000-0000-4000-8000-000000000a01', 'dictator'),
  ('f1000000-0000-4000-8000-000000000a02', 'scorer'),
  ('f1000000-0000-4000-8000-000000000a03', 'scorer'),
  ('f1000000-0000-4000-8000-000000000a04', 'captain');
INSERT INTO public.scorer_assignments (user_id, match_id) VALUES ('f1000000-0000-4000-8000-000000000a02', 'f1000000-0000-4000-8000-000000000001');
INSERT INTO public.scorer_assignments (user_id, match_id) VALUES ('f1000000-0000-4000-8000-000000000a03', 'f1000000-0000-4000-8000-000000000002');

CREATE FUNCTION pg_temp.as_user(p_user text, p_sql text)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  IF p_user IS NULL THEN
    PERFORM set_config('request.jwt.claims', '{"role": "anon"}', true);
    PERFORM set_config('request.jwt.claim.sub', '', true);
    SET LOCAL ROLE anon;
  ELSE
    PERFORM set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
    PERFORM set_config('request.jwt.claim.sub', p_user, true);
    SET LOCAL ROLE authenticated;
  END IF;
  EXECUTE p_sql INTO v;
  RESET ROLE;
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RAISE;
END;
$$;
-- record(user, hash, layout, home, away) as that user; returns the RPC's answer as text.
CREATE FUNCTION pg_temp.record(p_user text, p_hash text, p_layout text DEFAULT 'players', p_home uuid DEFAULT NULL, p_away uuid DEFAULT NULL,
  p_match text DEFAULT 'f1000000-0000-4000-8000-000000000001')
RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.as_user(p_user, format(
    'SELECT public.record_match_poster(%L, %L, %L, %L, %L, %L)::text', p_match,
    'http://127.0.0.1:5173/api/local-media/logos/posters/' || p_match || '/' || p_hash || '.jpg',
    'http://127.0.0.1:5173/api/local-media/logos/posters/' || p_match || '/' || p_hash || '.png',
    p_layout, p_home, p_away))
$$;
CREATE FUNCTION pg_temp.m() RETURNS public.matches LANGUAGE sql AS $$ SELECT * FROM public.matches WHERE id = 'f1000000-0000-4000-8000-000000000001' $$;
CREATE FUNCTION pg_temp.clear_stale() RETURNS void LANGUAGE sql AS $$ UPDATE public.matches SET poster_stale = false WHERE id = 'f1000000-0000-4000-8000-000000000001' $$;

-- Due before any poster ----------------------------------------------------------------------------------------------
SELECT ok((pg_temp.m()).poster_needed, 'a scheduled fixture with both teams and no poster needs one');
SELECT ok(NOT (SELECT poster_needed FROM public.matches WHERE id = 'f1000000-0000-4000-8000-000000000002'),
  'a fixture without both teams is not due a poster');

-- Who may record -----------------------------------------------------------------------------------------------------
SELECT throws_ok($$ SELECT pg_temp.record(NULL, 'aaaaaaaaaaaaaaaa', 'logos') $$, '42501', NULL, 'a visitor cannot record a poster');
SELECT throws_ok($$ SELECT pg_temp.record('f1000000-0000-4000-8000-000000000a05', 'aaaaaaaaaaaaaaaa', 'logos') $$, '42501', NULL, 'a normal user cannot');
SELECT throws_ok($$ SELECT pg_temp.record('f1000000-0000-4000-8000-000000000a04', 'aaaaaaaaaaaaaaaa', 'logos') $$, '42501', NULL, 'a captain cannot');
SELECT throws_ok($$ SELECT pg_temp.record('f1000000-0000-4000-8000-000000000a03', 'aaaaaaaaaaaaaaaa', 'logos') $$, '42501', NULL, 'a scorer of another match cannot');
SELECT throws_ok($$ SELECT pg_temp.as_user('f1000000-0000-4000-8000-000000000a02',
  'UPDATE public.matches SET share_image_url = ''http://x/y.jpg'' WHERE id = ''f1000000-0000-4000-8000-000000000001'' RETURNING id::text') $$,
  '42501', NULL, 'the poster columns cannot be written directly, even by the assigned scorer');

-- The files and players it accepts -----------------------------------------------------------------------------------
SELECT throws_ok($$ SELECT pg_temp.as_user('f1000000-0000-4000-8000-000000000a01', format(
  'SELECT public.record_match_poster(%L, ''https://elsewhere.example/a.jpg'', ''https://elsewhere.example/a.png'', ''logos'')::text', 'f1000000-0000-4000-8000-000000000001')) $$,
  '22023', NULL, 'a file that is not this match''s poster is refused');
SELECT throws_ok($$ SELECT pg_temp.as_user('f1000000-0000-4000-8000-000000000a01', format(
  'SELECT public.record_match_poster(%L, %L, %L, ''logos'')::text', 'f1000000-0000-4000-8000-000000000001',
  'http://h/posters/f1000000-0000-4000-8000-000000000001/aaaaaaaaaaaaaaaa.jpg', 'http://h/posters/f1000000-0000-4000-8000-000000000001/bbbbbbbbbbbbbbbb.png')) $$,
  '22023', NULL, 'the master must share the preview''s hash');
SELECT throws_ok($$ SELECT pg_temp.record('f1000000-0000-4000-8000-000000000a01', 'aaaaaaaaaaaaaaaa', 'players', (SELECT pb FROM _w), (SELECT pa FROM _w)) $$,
  '22023', NULL, 'players must come from their own team''s roster');
SELECT throws_ok($$ SELECT pg_temp.record('f1000000-0000-4000-8000-000000000a01', 'aaaaaaaaaaaaaaaa', 'logos', (SELECT pa FROM _w), NULL) $$,
  '22023', NULL, 'a logos-only poster pictures nobody');
SELECT throws_ok($$ SELECT pg_temp.record('f1000000-0000-4000-8000-000000000a01', 'aaaaaaaaaaaaaaaa', 'logos', NULL, NULL, 'f1000000-0000-4000-8000-000000000002') $$,
  '23514', NULL, 'a fixture without both teams cannot have a poster');

-- Recording, versions and released files ----------------------------------------------------------------------------
SELECT is((pg_temp.record('f1000000-0000-4000-8000-000000000a02', '1111111111111111', 'players', (SELECT pa FROM _w), (SELECT pb FROM _w)))::jsonb -> 'version', '1',
  'the assigned scorer records the first poster');
SELECT ok((pg_temp.m()).share_image_url LIKE '%/posters/f1000000-0000-4000-8000-000000000001/1111111111111111.jpg'
  AND (pg_temp.m()).poster_home_player = (SELECT pa FROM _w) AND (pg_temp.m()).poster_layout = 'players', 'the poster, its players and layout are stored');
SELECT ok(NOT (pg_temp.m()).poster_needed, 'a fresh poster is no longer needed');
SELECT ok(EXISTS (SELECT 1 FROM public.audit_log WHERE table_name = 'matches' AND record_id = 'f1000000-0000-4000-8000-000000000001'
  AND actor_id = 'f1000000-0000-4000-8000-000000000a02' AND changes ? 'share_image_url'), 'the upload is in the audit history with its author');
SELECT is((pg_temp.record('f1000000-0000-4000-8000-000000000a01', '2222222222222222', 'logos'))::jsonb -> 'released', '[]'::jsonb,
  'a dictator records a second version; nothing is released yet');
SELECT ok((pg_temp.m()).poster_previous_url LIKE '%1111111111111111.jpg' AND (pg_temp.m()).poster_home_player IS NULL, 'the first version is kept as the previous one');
SELECT is((pg_temp.record('f1000000-0000-4000-8000-000000000a01', '3333333333333333', 'logos'))::jsonb -> 'released',
  jsonb_build_array('http://127.0.0.1:5173/api/local-media/logos/posters/f1000000-0000-4000-8000-000000000001/1111111111111111.jpg',
                    'http://127.0.0.1:5173/api/local-media/logos/posters/f1000000-0000-4000-8000-000000000001/1111111111111111.png'),
  'the third version releases the first version''s files');
SELECT is((pg_temp.m()).poster_version, 3, 'the version counts every recording');
SELECT is((pg_temp.record('f1000000-0000-4000-8000-000000000a01', '3333333333333333', 'logos'))::jsonb -> 'released', '[]'::jsonb,
  'recording the same files again releases nothing');

-- Staleness ------------------------------------------------------------------------------------------------------------
SELECT ok(NOT (pg_temp.m()).poster_stale, 'a recorded poster starts fresh');
UPDATE public.matches SET date = date + interval '1 hour' WHERE id = 'f1000000-0000-4000-8000-000000000001';
SELECT ok((pg_temp.m()).poster_stale AND (pg_temp.m()).poster_needed, 'a new kick-off makes the poster stale and needed');
SELECT pg_temp.clear_stale();
UPDATE public.matches SET venue = 'Second turf' WHERE id = 'f1000000-0000-4000-8000-000000000001';
SELECT ok((pg_temp.m()).poster_stale, 'a new venue makes it stale');
SELECT pg_temp.clear_stale();
UPDATE public.matches SET minute = '12' WHERE id = 'f1000000-0000-4000-8000-000000000001';
SELECT ok(NOT (pg_temp.m()).poster_stale, 'a change the poster does not show leaves it fresh');
UPDATE public.teams SET logo_url = 'data:image/svg+xml;base64,AA==' WHERE id = (SELECT ta FROM _w);
SELECT ok((pg_temp.m()).poster_stale, 'a team''s new logo makes it stale');
SELECT pg_temp.clear_stale();
UPDATE public.teams SET name = name || ' FC' WHERE id = (SELECT tb FROM _w);
SELECT ok((pg_temp.m()).poster_stale, 'a team''s new name makes it stale');
SELECT pg_temp.clear_stale();
SELECT lives_ok($$ SELECT pg_temp.record('f1000000-0000-4000-8000-000000000a02', '4444444444444444', 'players', (SELECT pa FROM _w), (SELECT pb FROM _w)) $$,
  'the scorer redraws with players');
UPDATE public.players SET image_url = 'data:image/svg+xml;base64,BB==' WHERE id = (SELECT pa2 FROM _w);
SELECT ok(NOT (pg_temp.m()).poster_stale, 'a portrait of someone not pictured leaves it fresh');
UPDATE public.players SET image_url = 'data:image/svg+xml;base64,CC==' WHERE id = (SELECT pa FROM _w);
SELECT ok((pg_temp.m()).poster_stale, 'a pictured player''s new portrait makes it stale');
SELECT pg_temp.clear_stale();
DELETE FROM public.roster_memberships WHERE player_id = (SELECT pb FROM _w) AND season_id = (SELECT season_id FROM _w);
SELECT ok((pg_temp.m()).poster_stale, 'a pictured player leaving the roster makes it stale');
SELECT pg_temp.clear_stale();
INSERT INTO public.competition_stages (id, season_id, name, kind, sort_order)
  VALUES ('f1000000-0000-4000-8000-0000000000c1', (SELECT season_id FROM _w), 'Poster knockout', 'knockout', 8);
INSERT INTO public.bracket_slots (stage_id, code, round_label, round_order, position, match_id)
  VALUES ('f1000000-0000-4000-8000-0000000000c1', 'PF1', 'Final', 1, 1, NULL);
UPDATE public.matches SET poster_stale = false WHERE id = 'f1000000-0000-4000-8000-000000000001';
UPDATE public.bracket_slots SET match_id = 'f1000000-0000-4000-8000-000000000001' WHERE code = 'PF1' AND stage_id = 'f1000000-0000-4000-8000-0000000000c1';
SELECT ok((pg_temp.m()).poster_stale, 'mapping the fixture to a bracket slot makes it stale');
SELECT pg_temp.clear_stale();
UPDATE public.matches SET status = 'completed' WHERE id = 'f1000000-0000-4000-8000-000000000001';
SELECT ok((pg_temp.m()).poster_stale AND (pg_temp.m()).poster_needed, 'full time makes the poster stale and the result poster due');
SELECT isnt((public.share_meta('match', '{"id": "f1000000-0000-4000-8000-000000000001"}'::jsonb) #>> '{image,url}'), (pg_temp.m()).share_image_url,
  'a stale poster is never the preview');
SELECT pg_temp.clear_stale();
SELECT ok(NOT (pg_temp.m()).poster_needed, 'a drawn result poster is not due again');
SELECT is((public.share_meta('match', '{"id": "f1000000-0000-4000-8000-000000000001"}'::jsonb) #>> '{image,url}'), (pg_temp.m()).share_image_url,
  'a current poster is the preview');
SELECT public.create_short_link('match', '{"id": "f1000000-0000-4000-8000-000000000001"}'::jsonb);
SELECT ok(EXISTS (SELECT 1 FROM public.short_links WHERE target = '/matches/f1000000-0000-4000-8000-000000000001' AND version = 'p' || (pg_temp.m()).poster_version),
  'the short link carries the poster version');
UPDATE public.matches SET home_penalties = 4, away_penalties = 3 WHERE id = 'f1000000-0000-4000-8000-000000000001';
SELECT ok((pg_temp.m()).poster_stale, 'a corrected shoot-out makes the result poster stale');

-- The season's background plate ------------------------------------------------------------------------------------
SELECT throws_ok($$ SELECT pg_temp.as_user('f1000000-0000-4000-8000-000000000a02', format('SELECT public.set_season_poster_plate(%L, ''stadium'')::text', (SELECT season_id FROM _w))) $$,
  '42501', NULL, 'a scorer cannot change the season''s poster background');
SELECT throws_ok($$ SELECT pg_temp.as_user('f1000000-0000-4000-8000-000000000a01', format('SELECT public.set_season_poster_plate(%L, ''neon'')::text', (SELECT season_id FROM _w))) $$,
  '22023', NULL, 'only the template''s backgrounds are accepted');
SELECT lives_ok($$ SELECT pg_temp.as_user('f1000000-0000-4000-8000-000000000a01', format('SELECT public.set_season_poster_plate(%L, ''stadium'')::text', (SELECT season_id FROM _w))) $$,
  'an older dictator client can still send the retired value');
SELECT is((SELECT poster_plate FROM public.seasons WHERE id = (SELECT season_id FROM _w)), 'fog', 'the season keeps Floodlight');

-- A captain's logo change reaches matches they cannot write -------------------------------------------------------
UPDATE public.matches SET status = 'scheduled' WHERE id = 'f1000000-0000-4000-8000-000000000001';
SELECT ok(NOT has_function_privilege('authenticated', 'public.posters_stale_for_team()', 'EXECUTE'), 'the stale functions are not callable');
SELECT ok(has_function_privilege('authenticated', 'public.record_match_poster(uuid, text, text, text, uuid, uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.record_match_poster(uuid, text, text, text, uuid, uuid)', 'EXECUTE'), 'only signed-in callers reach the recorder');
SELECT ok((SELECT count(*) FROM public.audit_log WHERE table_name = 'matches' AND record_id = 'f1000000-0000-4000-8000-000000000001' AND changes ? 'poster_version') >= 4,
  'every recording is audited');

SELECT lives_ok($$ SELECT pg_temp.as_user('f1000000-0000-4000-8000-000000000a02', format(
  'SELECT public.record_match_poster_with_preference(%L,%L,%L,%L,NULL,NULL,%s,%L,%L,%L)::text',
  (pg_temp.m()).id, 'http://h/posters/f1000000-0000-4000-8000-000000000001/dddddddddddddddd.jpg',
  'http://h/posters/f1000000-0000-4000-8000-000000000001/dddddddddddddddd.png',
  'logos', (pg_temp.m()).poster_version, 'manual', (SELECT pa FROM _w), (SELECT player_id FROM public.roster_memberships WHERE team_entry_id = (SELECT eb FROM _w) ORDER BY player_id LIMIT 1))) $$,
  'the assigned scorer records a fallback with a manual pair');
SELECT ok(EXISTS (SELECT 1 FROM public.match_poster_preferences WHERE match_id = (pg_temp.m()).id
  AND mode = 'manual' AND home_player_id = (SELECT pa FROM _w) AND away_player_id = (SELECT player_id FROM public.roster_memberships WHERE team_entry_id = (SELECT eb FROM _w) ORDER BY player_id LIMIT 1))
  AND (pg_temp.m()).poster_home_player IS NULL, 'the selected players are separate from the published crests');
SELECT * FROM finish();
ROLLBACK;
