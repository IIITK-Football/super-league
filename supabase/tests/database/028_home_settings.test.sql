BEGIN;
SELECT plan(15);

INSERT INTO auth.users (id, aud, role, email) VALUES
  ('c2800000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'home-dictator@iiitkottayam.ac.in'),
  ('c2800000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'home-editor@iiitkottayam.ac.in');
INSERT INTO public.user_roles (user_id, role) VALUES
  ('c2800000-0000-4000-8000-000000000001', 'dictator'),
  ('c2800000-0000-4000-8000-000000000002', 'editor');
INSERT INTO public.divisions (id, slug, name, visibility) VALUES
  ('c2800000-0000-4000-8000-00000000000d', 'home-hidden', 'Home hidden', 'hidden');
INSERT INTO public.newsletter (id, title, summary) VALUES
  ('c2800000-0000-4000-8000-0000000000a1', 'One', 'One'),
  ('c2800000-0000-4000-8000-0000000000a2', 'Two', 'Two');

SELECT is((SELECT count(*) FROM public.home_settings), 1::bigint, 'there is one settings row');
-- The synthetic seed points the home page at its fixture video, so the tests compare with the starting value.
CREATE TEMP TABLE _home_before AS SELECT video_version FROM public.home_settings;
GRANT SELECT ON _home_before TO authenticated;

SET LOCAL ROLE anon;
SELECT lives_ok('SELECT * FROM public.home_settings', 'everyone reads the settings');
SELECT throws_ok($$UPDATE public.home_settings SET video_version = 2$$, '42501', NULL, 'a visitor cannot write them');
SELECT throws_ok($$SELECT public.save_home_settings(NULL, NULL, '{}', '{}')$$, '42501', NULL, 'a visitor cannot call the function');
RESET ROLE;

SELECT set_config('request.jwt.claim.sub', 'c2800000-0000-4000-8000-000000000002', true);
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT public.save_home_settings(NULL, 1, '{0}', '{}')$$, '42501', NULL, 'an editor cannot change the home page');
UPDATE public.home_settings SET video_version = 7;
SELECT is((SELECT video_version FROM public.home_settings), (SELECT video_version FROM _home_before), 'a direct write by an editor changes nothing');
SELECT throws_ok($$INSERT INTO public.home_carousel_items VALUES ('c2800000-0000-4000-8000-0000000000a1', 1)$$, '42501', NULL,
  'an editor cannot add carousel items');
RESET ROLE;

SELECT set_config('request.jwt.claim.sub', 'c2800000-0000-4000-8000-000000000001', true);
SET LOCAL ROLE authenticated;
SELECT public.save_home_settings((SELECT id FROM public.divisions WHERE slug = 'ridge-cup'), 2, '{20,0,40}',
  ARRAY['c2800000-0000-4000-8000-0000000000a2', 'c2800000-0000-4000-8000-0000000000a1']::uuid[]);
SELECT is((SELECT video_starts FROM public.home_settings), '{20,0,40}'::numeric[], 'the dictator saves the start times in order');
SELECT is((SELECT array_agg(newsletter_id ORDER BY position)::text FROM public.home_carousel_items),
  '{c2800000-0000-4000-8000-0000000000a2,c2800000-0000-4000-8000-0000000000a1}', 'and the news in the chosen order');
SELECT throws_ok($$SELECT public.save_home_settings('c2800000-0000-4000-8000-00000000000d', 2, '{0}', '{}')$$, '22023', NULL,
  'a hidden division cannot be current');
SELECT throws_ok($$SELECT public.save_home_settings(NULL, 2, '{-1}', '{}')$$, '23514', NULL, 'a negative start time is refused');
SELECT throws_ok($$SELECT public.save_home_settings(NULL, 2, '{0}', ARRAY['c2800000-0000-4000-8000-0000000000a1','c2800000-0000-4000-8000-0000000000a1']::uuid[])$$,
  '22023', NULL, 'an article cannot appear twice');
SELECT is((SELECT video_version FROM public.home_settings), 2, 'a refused save leaves the settings as they were');
SELECT public.save_home_settings(NULL, NULL, '{}', '{}');
SELECT is((SELECT count(*) FROM public.home_carousel_items), 0::bigint, 'the choice can be undone');
RESET ROLE;
SELECT ok(EXISTS (SELECT 1 FROM public.audit_log WHERE table_name = 'home_settings'
  AND actor_id = 'c2800000-0000-4000-8000-000000000001'), 'changes are recorded with the dictator');

SELECT * FROM finish();
ROLLBACK;
