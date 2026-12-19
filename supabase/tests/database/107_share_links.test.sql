-- Group: database. One link-preview system (20261231003001): share_meta answers every public scope with the full image
-- set and nothing for a hidden season or a disabled section; a page is Automated or Custom, and switching back restores
-- the generated text; the cover precedence is fixture custom cover, poster, season, division, site; short links are for
-- public targets only, idempotent per target and version, and readable only through share_meta; team invites are
-- 16 base62 characters, stored as a hash, and the old 64-hex links still work. Rolled back.
BEGIN;
SELECT plan(46);

INSERT INTO auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
SELECT ('d1290000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 'sl129.' || n || '@iiitkottayam.ac.in', '', now(), now(), now()
FROM generate_series(1, 3) AS n;
-- 1 dictator; 2 captain of the team; 3 nobody in particular.
INSERT INTO public.user_roles (user_id, role) VALUES ('d1290000-0000-4000-8000-000000000001', 'dictator'), ('d1290000-0000-4000-8000-000000000002', 'captain');
INSERT INTO public.divisions (id, slug, name, visibility) VALUES
  ('d129a000-0000-4000-8000-000000000001', 'sl129-cup', 'Link Cup', 'public'),
  ('d129a000-0000-4000-8000-000000000002', 'sl129-hidden', 'Hidden Cup', 'hidden');
INSERT INTO public.seasons (id, division_id, slug, name, status, is_current, visibility) VALUES
  ('d129b000-0000-4000-8000-000000000001', 'd129a000-0000-4000-8000-000000000001', 'one', 'One', 'active', true, 'public'),
  ('d129b000-0000-4000-8000-000000000002', 'd129a000-0000-4000-8000-000000000002', 'one', 'One', 'active', false, 'hidden');
INSERT INTO public.season_sections (season_id, section_key, enabled) VALUES ('d129b000-0000-4000-8000-000000000001', 'fantasy', false),
  ('d129b000-0000-4000-8000-000000000001', 'bracket', true);
INSERT INTO public.season_registration_settings (season_id, opens_at, closes_at, teaming_closes_at, squad_min, squad_max)
VALUES ('d129b000-0000-4000-8000-000000000001', now() - interval '3 days', now() - interval '1 day', now() + interval '1 day', 2, 5);
INSERT INTO public.teams (id, name, short_name) VALUES
  ('d129c000-0000-4000-8000-000000000001', 'North', 'NOR'), ('d129c000-0000-4000-8000-000000000002', 'South', 'SOU');
INSERT INTO public.team_entries (id, team_id, season_id) VALUES
  ('d129d000-0000-4000-8000-000000000001', 'd129c000-0000-4000-8000-000000000001', 'd129b000-0000-4000-8000-000000000001'),
  ('d129d000-0000-4000-8000-000000000002', 'd129c000-0000-4000-8000-000000000002', 'd129b000-0000-4000-8000-000000000001');
INSERT INTO public.captain_assignments (team_entry_id, user_id) VALUES ('d129d000-0000-4000-8000-000000000001', 'd1290000-0000-4000-8000-000000000002');
INSERT INTO public.matches (id, home_team_id, away_team_id, season_id, status, date) VALUES
  ('d129e000-0000-4000-8000-000000000001', 'd129c000-0000-4000-8000-000000000001', 'd129c000-0000-4000-8000-000000000002', 'd129b000-0000-4000-8000-000000000001', 'scheduled', now() + interval '2 days'),
  ('d129e000-0000-4000-8000-000000000002', 'd129c000-0000-4000-8000-000000000001', 'd129c000-0000-4000-8000-000000000002', 'd129b000-0000-4000-8000-000000000002', 'scheduled', now() + interval '2 days');
INSERT INTO public.newsletter (id, title, summary, image_url) VALUES
  ('d129f000-0000-4000-8000-000000000001', 'Derby report', E'North edge it.\nSouth regroup.', 'data:image/svg+xml;base64,AAAA');

CREATE FUNCTION pg_temp.as_user(p_n integer, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', ('d1290000-0000-4000-8000-00000000000' || p_n)::uuid, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  EXECUTE p_sql INTO v;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  RAISE;
END;
$$;
CREATE FUNCTION pg_temp.as_anon(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role": "anon"}', true);
  EXECUTE 'SET LOCAL ROLE anon';
  EXECUTE p_sql INTO v;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  RAISE;
END;
$$;
CREATE FUNCTION pg_temp.meta(p_scope text, p_params jsonb) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.as_anon(format('SELECT public.share_meta(%L, %L)::text', p_scope, p_params))::jsonb;
$$;
CREATE FUNCTION pg_temp.page(p_scope text, p_fields jsonb, p_season uuid DEFAULT NULL, p_division uuid DEFAULT NULL) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.as_user(1, format('SELECT public.save_share_page(%L, %L, %L, %L)::text', p_scope, p_season, p_division, p_fields));
$$;
CREATE FUNCTION pg_temp.fixture() RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.meta('match', '{"id": "d129e000-0000-4000-8000-000000000001"}');
$$;
CREATE FUNCTION pg_temp.short(p_scope text, p_params jsonb, p_version text DEFAULT '') RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.as_anon(format('SELECT public.create_short_link(%L, %L, %L)::text', p_scope, p_params, p_version))::jsonb;
$$;

-- The site and home page
SELECT is(pg_temp.meta('home', '{}') ->> 'title', 'Super League', 'home, automated: the site name');
SELECT is(pg_temp.meta('home', '{}') -> 'image', '{"url": "/share/floodlight-1200x630.jpg", "width": 1200, "height": 630, "type": "image/jpeg", "alt": "Super League under floodlights"}'::jsonb,
  'the site cover carries its size, type and alt text');
SELECT is(pg_temp.meta('home', '{}') ->> 'url', '/', 'the canonical address is the real path');
SELECT throws_ok($$SELECT pg_temp.as_user(3, $q$SELECT public.save_share_page('home', NULL, NULL, '{"custom": true, "title": "x", "description": "y"}')::text$q$)$$,
  '42501', NULL, 'only a dictator changes share settings');
SELECT throws_ok($$SELECT pg_temp.as_anon($q$SELECT public.save_share_page('home', NULL, NULL, '{}')::text$q$)$$, '42501', NULL, 'a visitor cannot call the save');
SELECT throws_ok($$SELECT pg_temp.page('home', '{"custom": true, "title": "Matchday"}')$$, '22023', 'A custom preview needs a title and a description.',
  'a custom preview needs a title and a description');
SELECT lives_ok($$SELECT pg_temp.page('home', '{"custom": true, "title": "Matchday is here", "description": "Every game, live.", "image_url": "/api/media/share/home-1200x630.jpg"}')$$,
  'the dictator sets the home page to Custom');
SELECT is(pg_temp.meta('home', '{}') ->> 'title', 'Matchday is here', 'custom: the dictator''s title');
SELECT is(pg_temp.meta('home', '{}') #>> '{image,url}', '/api/media/share/home-1200x630.jpg', 'custom: the uploaded cover');
SELECT lives_ok($$SELECT pg_temp.page('home', '{"custom": false}')$$, 'and back to Automated');
SELECT is(pg_temp.meta('home', '{}') ->> 'title', 'Super League', 'automated again: the generated title returns');
SELECT is((SELECT title FROM public.share_content WHERE kind = 'page' AND scope = 'home'), 'Matchday is here', 'the custom text is kept for next time');

-- Season, sections and registration
SELECT is(pg_temp.meta('division', '{"division": "sl129-cup"}') ->> 'title', 'Link Cup One', 'a division address previews its current season');
SELECT is(pg_temp.meta('division', '{"division": "sl129-cup"}') ->> 'url', '/sl129-cup', 'with its own address');
SELECT is(pg_temp.meta('section', '{"division": "sl129-cup", "season": "one", "section": "standings"}') ->> 'title', 'Standings · Link Cup One', 'a section, automated');
SELECT is(pg_temp.meta('section', '{"division": "sl129-cup", "season": "one", "section": "bracket"}') ->> 'path',
  '/sl129-cup/one/bracket', 'bracket shares its own section path');
SELECT is(pg_temp.meta('section', '{"division": "sl129-cup", "season": "one", "section": "fantasy"}'), NULL, 'a disabled section answers nothing');
SELECT is(pg_temp.meta('season', '{"division": "sl129-hidden", "season": "one"}'), NULL, 'a hidden season answers nothing');
SELECT lives_ok($$SELECT pg_temp.page('standings', '{"custom": true, "title": "The table", "description": "Who is top?"}', 'd129b000-0000-4000-8000-000000000001')$$,
  'one section set to Custom');
SELECT is(pg_temp.meta('section', '{"division": "sl129-cup", "season": "one", "section": "standings"}') ->> 'title', 'The table', 'the custom section text');
SELECT is(pg_temp.meta('section', '{"division": "sl129-cup", "season": "one", "section": "fixtures"}') ->> 'title', 'Fixtures · Link Cup One', 'the other sections stay automated');
SELECT is(pg_temp.meta('registration', '{"division": "sl129-cup", "season": "one"}') ->> 'title', 'Registration · Link Cup One', 'registration, automated');

-- Cover precedence for a fixture: site, division, season, poster, fixture custom cover
SELECT is(pg_temp.fixture() #>> '{image,url}', '/share/floodlight-1200x630.jpg', 'a fixture with nothing set falls back to the site cover');
SELECT is(pg_temp.fixture() ->> 'title', 'North vs South', 'and an automated title');
SELECT pg_temp.page('division', '{"custom": true, "title": "Link Cup", "description": "The cup.", "image_url": "/api/media/share/div-1200x630.jpg"}', NULL, 'd129a000-0000-4000-8000-000000000001');
SELECT is(pg_temp.fixture() #>> '{image,url}', '/api/media/share/div-1200x630.jpg', 'the division cover beats the site cover');
SELECT pg_temp.page('season', '{"custom": true, "title": "Season One", "description": "Season one.", "image_url": "/api/media/share/season-1200x630.jpg"}', 'd129b000-0000-4000-8000-000000000001');
SELECT is(pg_temp.fixture() #>> '{image,url}', '/api/media/share/season-1200x630.jpg', 'the season cover beats the division cover');
UPDATE public.matches SET share_image_url = 'https://media.example.test/posters/d129/abc.jpg' WHERE id = 'd129e000-0000-4000-8000-000000000001';
SELECT is(pg_temp.fixture() #>> '{image,url}', 'https://media.example.test/posters/d129/abc.jpg', 'the fixture poster beats the season cover');
SELECT is(pg_temp.fixture() #>> '{image,width}', '1200', 'and is declared 1200 wide');
SELECT pg_temp.as_user(1, $q$SELECT public.save_share_content('d129b000-0000-4000-8000-000000000001', 'match', 'd129e000-0000-4000-8000-000000000001',
  '{"title": "The derby", "image_url": "/api/media/share/derby-1200x630.png"}')::text$q$);
SELECT is(pg_temp.fixture() #>> '{image,url}', '/api/media/share/derby-1200x630.png', 'the fixture''s custom cover beats its poster');
SELECT is(pg_temp.fixture() ->> 'title', 'The derby', 'and its custom title wins');
SELECT is(pg_temp.meta('match', '{"id": "d129e000-0000-4000-8000-000000000002"}'), NULL, 'a fixture of a hidden season answers nothing');

-- Articles: the article's own text; an inline picture gives way to the next cover
SELECT is(pg_temp.meta('article', '{"id": "d129f000-0000-4000-8000-000000000001"}') ->> 'description', 'North edge it. South regroup.', 'the summary on one line');
SELECT is(pg_temp.meta('article', '{"id": "d129f000-0000-4000-8000-000000000001"}') #>> '{image,url}', '/share/floodlight-1200x630.jpg', 'an inline picture is never a preview image');

-- Short links
CREATE TEMP TABLE _link AS SELECT pg_temp.short('match', '{"id": "d129e000-0000-4000-8000-000000000001"}') AS v;
SELECT ok((SELECT v ->> 'code' FROM _link) ~ '^[0-9A-Za-z]{7}$', 'a visitor gets a 7-character base62 code for a public fixture');
SELECT is(pg_temp.short('match', '{"id": "d129e000-0000-4000-8000-000000000001"}') ->> 'code', (SELECT v ->> 'code' FROM _link), 'the same target gets the same code');
SELECT isnt(pg_temp.short('match', '{"id": "d129e000-0000-4000-8000-000000000001"}', 'poster2') ->> 'code', (SELECT v ->> 'code' FROM _link), 'a new version gets a new code');
SELECT throws_ok($$SELECT pg_temp.short('match', '{"id": "d129e000-0000-4000-8000-000000000002"}')$$, 'P0002', NULL, 'never for a hidden season''s fixture');
SELECT throws_ok($$SELECT pg_temp.short('join', '{"token": "abc"}')$$, '22023', NULL, 'never for a team invite');
SELECT is(pg_temp.meta('short', jsonb_build_object('code', (SELECT v ->> 'code' FROM _link))) - 'image' - 'description' - 'site_name',
  jsonb_build_object('title', 'The derby', 'url', '/s/' || (SELECT v ->> 'code' FROM _link),
    'path', '/matches/d129e000-0000-4000-8000-000000000001',
    'fallback_image', '{"url":"/share/floodlight-1200x630.jpg","width":1200,"height":630,"type":"image/jpeg","alt":"Super League under floodlights"}'::jsonb),
  'a short link previews its target, shows its short address and opens the full path');
SELECT throws_ok($$SELECT pg_temp.as_anon('SELECT count(*)::text FROM public.short_links')$$, '42501', NULL, 'nobody reads the short-link table directly');

-- Team invites: the new 16-character tokens and the old 64-hex ones
CREATE TEMP TABLE _invite AS SELECT pg_temp.as_user(2, $q$SELECT public.create_join_link('d129d000-0000-4000-8000-000000000001')::text$q$)::jsonb AS v;
INSERT INTO public.team_join_links (season_id, team_entry_id, token_hash, expires_at)
VALUES ('d129b000-0000-4000-8000-000000000001', 'd129d000-0000-4000-8000-000000000001', public.join_token_hash(repeat('ab', 32)), now() + interval '1 day');
SELECT ok((SELECT v ->> 'token' FROM _invite) ~ '^[0-9A-Za-z]{16}$', 'a new invite token is 16 base62 characters');
SELECT is((SELECT token_hash FROM public.team_join_links WHERE id = (SELECT (v ->> 'id')::uuid FROM _invite)), encode(sha256(convert_to((SELECT v ->> 'token' FROM _invite), 'UTF8')), 'hex'),
  'only its hash is stored');
SELECT is(pg_temp.meta('join', jsonb_build_object('token', (SELECT v ->> 'token' FROM _invite))) ->> 'title', 'Join North · Link Cup One', 'the new token previews the team');
SELECT is(pg_temp.meta('join', jsonb_build_object('token', (SELECT v ->> 'token' FROM _invite))) ->> 'url', '/j/' || (SELECT v ->> 'token' FROM _invite), 'at its short address');
SELECT is(pg_temp.as_anon(format('SELECT public.join_link_preview(%L) ->> %L', repeat('ab', 32), 'state')), 'active', 'an old 64-hex link still works');
SELECT is(pg_temp.meta('join', '{"token": "not-a-token"}') ->> 'title', 'Team invite', 'a malformed token gets the neutral invite preview');

SELECT * FROM finish();
ROLLBACK;
