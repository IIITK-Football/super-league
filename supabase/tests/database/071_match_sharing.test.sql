-- Group: database (match-operations). Share target rule and content: pinned match, else the earliest-started live match,
-- else the next scheduled one (ties by match id), else the fixtures; the match's own text, else its stage's, else the
-- division's; hidden and archived seasons answer nothing; only a dictator saves. Rolled back.
BEGIN;
SELECT plan(17);

CREATE TEMP TABLE _w AS
SELECT s.id AS season_id, s.slug AS season_slug, e1.team_id AS ta, e2.team_id AS tb
FROM public.seasons s JOIN public.divisions d ON d.id = s.division_id AND d.slug = 'ridge-cup'
JOIN LATERAL (SELECT team_id FROM public.team_entries WHERE season_id = s.id ORDER BY id LIMIT 1) e1 ON true
JOIN LATERAL (SELECT team_id FROM public.team_entries WHERE season_id = s.id ORDER BY id OFFSET 1 LIMIT 1) e2 ON true
WHERE s.is_current;
GRANT SELECT ON _w TO authenticated;
INSERT INTO auth.users (id, aud, role, email, encrypted_password, created_at, updated_at)
SELECT ('e7100000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 'ms.user' || n || '@iiitkottayam.ac.in', '', now(), now() FROM generate_series(1, 2) n;
INSERT INTO public.user_roles (user_id, role) VALUES ('e7100000-0000-4000-8000-000000000002', 'dictator');
-- A clean slate for the season's matches
DELETE FROM public.matches WHERE season_id = (SELECT season_id FROM _w);

CREATE FUNCTION pg_temp.as_user(p_n integer, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', ('e7100000-0000-4000-8000-00000000000' || p_n)::uuid, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', ('e7100000-0000-4000-8000-00000000000' || p_n), true);
  SET LOCAL ROLE authenticated;
  EXECUTE p_sql INTO v;
  RESET ROLE;
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RAISE;
END;
$$;
CREATE FUNCTION pg_temp.target() RETURNS jsonb LANGUAGE sql AS $$ SELECT public.share_target('ridge-cup', (SELECT season_slug FROM _w)) $$;

SELECT is(pg_temp.target()->>'destination', '/ridge-cup/' || (SELECT season_slug FROM _w) || '/fixtures', 'no match: the link opens the fixtures');
SELECT ok(pg_temp.target()->'match' = 'null'::jsonb, 'and names no match');

INSERT INTO public.matches (id, home_team_id, away_team_id, season_id, status, date) VALUES
 ('e7110000-0000-4000-8000-000000000002', (SELECT ta FROM _w), (SELECT tb FROM _w), (SELECT season_id FROM _w), 'scheduled', now() + interval '2 days'),
 ('e7110000-0000-4000-8000-000000000001', (SELECT ta FROM _w), (SELECT tb FROM _w), (SELECT season_id FROM _w), 'scheduled', now() + interval '1 day');
SELECT is(pg_temp.target()#>>'{match,id}', 'e7110000-0000-4000-8000-000000000001', 'upcoming: the next scheduled match');

INSERT INTO public.matches (id, home_team_id, away_team_id, season_id, status, date) VALUES
 ('e7110000-0000-4000-8000-000000000004', (SELECT ta FROM _w), (SELECT tb FROM _w), (SELECT season_id FROM _w), 'live', now() - interval '10 minutes'),
 ('e7110000-0000-4000-8000-000000000003', (SELECT ta FROM _w), (SELECT tb FROM _w), (SELECT season_id FROM _w), 'live', now() - interval '10 minutes');
UPDATE public.matches SET date = (SELECT date FROM public.matches WHERE id = 'e7110000-0000-4000-8000-000000000004') WHERE id = 'e7110000-0000-4000-8000-000000000003';
SELECT is(pg_temp.target()#>>'{match,id}', 'e7110000-0000-4000-8000-000000000003', 'several live and equal: the lowest match id, every time');
UPDATE public.matches SET date = now() - interval '30 minutes' WHERE id = 'e7110000-0000-4000-8000-000000000004';
SELECT is(pg_temp.target()#>>'{match,id}', 'e7110000-0000-4000-8000-000000000004', 'several live: the earliest started');

-- Dictator pins a match
SELECT throws_ok($$SELECT pg_temp.as_user(1, 'SELECT public.save_share_content((SELECT season_id FROM _w), ''division'', NULL, ''{"title":"x"}''::jsonb)::text')$$, '42501', NULL, 'a normal user cannot save share settings');
SELECT lives_ok($$SELECT pg_temp.as_user(2, 'SELECT public.save_share_content((SELECT season_id FROM _w), ''division'', NULL, jsonb_build_object(''pinned_match_id'', ''e7110000-0000-4000-8000-000000000002'', ''title'', ''Derby day'', ''message'', ''Come along''))::text')$$, 'a dictator pins a match and sets the division text');
SELECT is(pg_temp.target()#>>'{match,id}', 'e7110000-0000-4000-8000-000000000002', 'a valid pinned match wins over live and upcoming');
SELECT is(pg_temp.target()->>'title', 'Derby day', 'the division text is used');
SELECT throws_ok($$SELECT pg_temp.as_user(2, 'SELECT public.save_share_content((SELECT season_id FROM _w), ''division'', NULL, jsonb_build_object(''pinned_match_id'', gen_random_uuid()))::text')$$, '22023', NULL, 'a pinned match must belong to the season');

-- Stage and match content
INSERT INTO public.competition_stages (id, season_id, kind, name, sort_order) VALUES ('e7120000-0000-4000-8000-000000000001', (SELECT season_id FROM _w), 'knockout', 'Cup', 1);
UPDATE public.matches SET stage_id = 'e7120000-0000-4000-8000-000000000001' WHERE id = 'e7110000-0000-4000-8000-000000000002';
SELECT pg_temp.as_user(2, 'SELECT public.save_share_content((SELECT season_id FROM _w), ''stage'', ''e7120000-0000-4000-8000-000000000001'', ''{"title":"Cup night","description":"The big one"}''::jsonb)::text');
SELECT is(pg_temp.target()->>'title', 'Cup night', 'the stage variant beats the division text');
SELECT is(pg_temp.target()->>'message', 'Come along', 'fields the stage leaves empty fall back to the division');
SELECT pg_temp.as_user(2, 'SELECT public.save_share_content((SELECT season_id FROM _w), ''match'', ''e7110000-0000-4000-8000-000000000002'', ''{"title":"This match"}''::jsonb)::text');
SELECT is(pg_temp.target()->>'title', 'This match', 'the match''s own text beats its stage');
SELECT throws_ok($$SELECT pg_temp.as_user(2, 'SELECT public.save_share_content((SELECT season_id FROM _w), ''division'', NULL, ''{"image_url":"javascript:alert(1)"}''::jsonb)::text')$$, '22023', NULL, 'a picture must be a web address');

-- Hidden and archived seasons answer nothing
UPDATE public.seasons SET visibility = 'hidden' WHERE id = (SELECT season_id FROM _w);
SELECT is(pg_temp.target(), NULL, 'a hidden season answers nothing');
UPDATE public.seasons SET visibility = 'public', archived_at = now() WHERE id = (SELECT season_id FROM _w);
SELECT is(pg_temp.target(), NULL, 'an archived season answers nothing');
UPDATE public.seasons SET archived_at = NULL WHERE id = (SELECT season_id FROM _w);
SELECT ok(NOT has_table_privilege('anon', 'public.share_content', 'SELECT'), 'the content table is not readable by visitors');

SELECT * FROM finish();
ROLLBACK;
