BEGIN;
SELECT plan(24);

INSERT INTO auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
VALUES ('c1090000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'review.boss@iiitkottayam.ac.in', '', now(), now(), now()),
       ('c1090000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'review.player@iiitkottayam.ac.in', '', now(), now(), now());
INSERT INTO public.user_roles (user_id, role) VALUES ('c1090000-0000-4000-8000-000000000001', 'dictator');
INSERT INTO public.divisions (id, slug, name, visibility)
VALUES ('c109a000-0000-4000-8000-000000000001', 'portrait-reviews', 'Portrait reviews', 'public');
INSERT INTO public.seasons (id, division_id, slug, name, visibility, is_current) VALUES
  ('c109b000-0000-4000-8000-000000000001', 'c109a000-0000-4000-8000-000000000001', 'current', 'Current', 'public', true),
  ('c109b000-0000-4000-8000-000000000002', 'c109a000-0000-4000-8000-000000000001', 'prior', 'Prior', 'public', false);
INSERT INTO public.teams (id, name) VALUES ('c109c000-0000-4000-8000-000000000001', 'Ash'), ('c109c000-0000-4000-8000-000000000002', 'Birch');
INSERT INTO public.team_entries (id, team_id, season_id) VALUES
  ('c109d000-0000-4000-8000-000000000001', 'c109c000-0000-4000-8000-000000000001', 'c109b000-0000-4000-8000-000000000001'),
  ('c109d000-0000-4000-8000-000000000002', 'c109c000-0000-4000-8000-000000000002', 'c109b000-0000-4000-8000-000000000002');
INSERT INTO public.players (id, first_name, last_name, image_url, user_id)
VALUES ('c109e000-0000-4000-8000-000000000001', 'Ada', 'Review', 'https://media.example/players/c109e000-0000-4000-8000-000000000001.png', 'c1090000-0000-4000-8000-000000000002'),
       ('c109e000-0000-4000-8000-000000000002', 'Bea', 'Review', 'https://media.example/players/other.png', NULL),
       ('c109e000-0000-4000-8000-000000000003', 'Cam', 'Review', NULL, NULL);
INSERT INTO public.roster_memberships (player_id, team_entry_id, season_id) VALUES
  ('c109e000-0000-4000-8000-000000000001', 'c109d000-0000-4000-8000-000000000001', 'c109b000-0000-4000-8000-000000000001'),
  ('c109e000-0000-4000-8000-000000000001', 'c109d000-0000-4000-8000-000000000002', 'c109b000-0000-4000-8000-000000000002');

CREATE FUNCTION pg_temp.photo(p_kind text) RETURNS text LANGUAGE sql AS $$
  SELECT 'https://media.example/players/c109e000-0000-4000-8000-000000000001' || p_kind;
$$;
CREATE FUNCTION pg_temp.review(p_decision text) RETURNS boolean LANGUAGE sql AS $$
  SELECT public.record_portrait_review('c109e000-0000-4000-8000-000000000001', pg_temp.photo('.png'), 'v1', p_decision);
$$;
CREATE FUNCTION pg_temp.save(p_source text, p_version text) RETURNS boolean LANGUAGE sql AS $$
  SELECT public.save_reviewed_portrait('c109e000-0000-4000-8000-000000000001', pg_temp.photo(p_source), p_version,
    pg_temp.photo('/00000000-0000-4000-8000-000000000012-cutout.png'));
$$;
CREATE FUNCTION pg_temp.ada() RETURNS text LANGUAGE sql AS $$
  SELECT image_url FROM public.players WHERE id = 'c109e000-0000-4000-8000-000000000001';
$$;

SELECT ok(NOT has_function_privilege('anon', 'public.portrait_review_queue(uuid)', 'EXECUTE'), 'anonymous cannot list');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"c1090000-0000-4000-8000-000000000002","role":"authenticated"}', true);
SELECT throws_ok('SELECT public.portrait_review_queue(NULL)', '42501', 'Dictator access required', 'a player cannot see the queue');
SELECT throws_ok('SELECT pg_temp.review(''original'')', '42501', 'Dictator access required', 'a player cannot record a review');
SELECT throws_ok('SELECT pg_temp.save(''.png'', ''v1'')', '42501', 'Dictator access required', 'a player cannot publish a batch cutout');
SELECT set_config('request.jwt.claims', '{"sub":"c1090000-0000-4000-8000-000000000001","role":"authenticated"}', true);
SELECT is(public.portrait_review_queue('c109b000-0000-4000-8000-000000000001') -> 'players' -> 0 ->> 'teamId',
  'c109d000-0000-4000-8000-000000000001', 'a player is listed under their team in the selected season');
SELECT ok(EXISTS (SELECT 1 FROM jsonb_array_elements(public.portrait_review_queue(NULL) -> 'players') p
  WHERE p ->> 'name' = 'Bea Review') AND NOT EXISTS (
  SELECT 1 FROM jsonb_array_elements(public.portrait_review_queue(NULL) -> 'players') p WHERE p ->> 'name' IN ('Ada Review', 'Cam Review')),
  'unrostered lists only players with photos and without a roster in any available season');
SELECT ok(NOT pg_temp.save('.png', 'v1'), 'an older portrait requires individual approval');
SELECT ok(pg_temp.review('original'), 'a dictator can confirm an original');
SELECT is(public.portrait_review_queue('c109b000-0000-4000-8000-000000000002') -> 'players' -> 0 ->> 'decision',
  'original', 'the decision follows the photo into another season');
SELECT ok(NOT pg_temp.save('.png', 'different'), 'confirmation applies to the exact source version');
SELECT set_config('request.jwt.claims', '{"sub":"c1090000-0000-4000-8000-000000000002","role":"authenticated"}', true);
SELECT lives_ok($$SELECT public.update_my_player(pg_temp.photo('/00000000-0000-4000-8000-000000000011-cutout.png'), 'Ada', 70, '{}', 'Right', 'Rapid')$$,
  'a player can save their own versioned cutout');
SELECT lives_ok($$SELECT public.update_my_player('', 'Ada', 71, '{}', 'Right', 'Rapid')$$, 'saving card details keeps the portrait');
SELECT is(pg_temp.ada(), pg_temp.photo('/00000000-0000-4000-8000-000000000011-cutout.png'), 'the newer cutout remains on the card');
SELECT set_config('request.jwt.claims', '{"sub":"c1090000-0000-4000-8000-000000000001","role":"authenticated"}', true);
SELECT ok(NOT pg_temp.save('.png', 'v1'), 'the stale dashboard preview cannot replace it');
SELECT is(public.portrait_review_queue('c109b000-0000-4000-8000-000000000001') -> 'players' -> 0 ->> 'decision',
  'edited', 'a self-edited photo is protected across all roster views');
UPDATE public.players SET image_url = pg_temp.photo('.png') WHERE id = 'c109e000-0000-4000-8000-000000000001';
SELECT ok(pg_temp.save('.png', 'v1'), 'the confirmed original can be replaced exactly once');
SELECT ok(NOT pg_temp.save('.png', 'v1'), 'repeating a completed save cannot replace the new cutout');
UPDATE public.players SET image_url = pg_temp.photo('.png') WHERE id = 'c109e000-0000-4000-8000-000000000001';
SELECT ok(pg_temp.review('keep'), 'the dictator can leave the original in place');
SELECT ok(NOT pg_temp.review('original') AND NOT pg_temp.save('.png', 'v1'), 'a saved keep decision cannot be reopened by a stale review');

-- A wizard save publishes the selected version and records its source in one database operation.
CREATE FUNCTION pg_temp.wizard(p_current text, p_source text, p_action text) RETURNS boolean LANGUAGE sql AS $$
  SELECT public.commit_portrait_review('c109e000-0000-4000-8000-000000000001', pg_temp.photo(p_current),
    pg_temp.photo(p_source), 'v1', p_action, pg_temp.photo('/00000000-0000-4000-8000-000000000013-cutout.png'));
$$;
SELECT ok(pg_temp.wizard('.png', '.png', 'reopen'), 'the explicit wizard can reopen a mistaken decision');
SELECT ok(pg_temp.wizard('.png', '.png', 'save'), 'the wizard saves a preview with its provenance');
SELECT is(public.portrait_review_source('c109e000-0000-4000-8000-000000000001', pg_temp.ada()),
  pg_temp.photo('.png'), 'reviewing a saved cutout resolves the recorded original');
SELECT ok(NOT pg_temp.wizard('.png', '.png', 'save'), 'a stale preview cannot overwrite the current cutout');
SELECT ok(pg_temp.wizard('/00000000-0000-4000-8000-000000000013-cutout.png', '.png', 'restore'), 'the dictator can restore the saved original');

SELECT * FROM finish();
ROLLBACK;
