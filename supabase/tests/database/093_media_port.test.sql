-- Group: database. The media port: references found by address, a plan, copies that must be verified before any address
-- changes, an exact undo, and who is refused.
BEGIN;
SELECT plan(16);

INSERT INTO auth.users (id, aud, role, email) VALUES
  ('c9300000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'port-dictator@iiitkottayam.ac.in'),
  ('c9300000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'port-captain@iiitkottayam.ac.in');
INSERT INTO public.user_roles (user_id, role) VALUES
  ('c9300000-0000-4000-8000-000000000001', 'dictator'), ('c9300000-0000-4000-8000-000000000002', 'captain');
INSERT INTO public.teams (id, name, logo_url) VALUES
  ('c9300000-0000-4000-8000-0000000000f1', 'Port One', 'https://pub-old.r2.dev/crest%20one.png');
INSERT INTO public.players (id, first_name, last_name, image_url) VALUES
  ('c9300000-0000-4000-8000-0000000000b1', 'Port', 'Player', 'https://pub-old.r2.dev/p1.jpg');

SELECT set_config('request.jwt.claim.sub', 'c9300000-0000-4000-8000-000000000002', true);
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT * FROM public.media_references(ARRAY['https://pub-old.r2.dev'])$$, '42501', NULL, 'a captain cannot read references');
SELECT throws_ok($$SELECT public.media_save_plan_chunk('[]', true)$$, '42501', NULL, 'a captain cannot plan');
SELECT throws_ok($$SELECT public.apply_media_moves()$$, '42501', NULL, 'a captain cannot apply');
SELECT throws_ok($$SELECT public.undo_media_moves()$$, '42501', NULL, 'a captain cannot undo');
SELECT is((SELECT count(*)::int FROM public.media_moves), 0, 'a captain reads no moves');
RESET ROLE;

SELECT set_config('request.jwt.claim.sub', 'c9300000-0000-4000-8000-000000000001', true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*)::int FROM public.media_references(ARRAY['https://pub-old.r2.dev'])
  WHERE row_id IN ('c9300000-0000-4000-8000-0000000000b1', 'c9300000-0000-4000-8000-0000000000f1')), 2, 'a dictator finds the player and the team by address');
SELECT is((SELECT url FROM public.media_references(ARRAY['https://pub-old.r2.dev']) WHERE row_id = 'c9300000-0000-4000-8000-0000000000f1' AND column_name = 'logo_url'),
  'https://pub-old.r2.dev/crest%20one.png', 'an encoded address is read whole');

SELECT is(public.media_save_plan_chunk('[
  {"purpose":"players","old_bucket":"player-images","old_key":"p1.jpg","old_url":"https://pub-old.r2.dev/p1.jpg","new_key":"players/c9300000-0000-4000-8000-0000000000b1.jpg",
   "new_url":"https://media-players.example/players/c9300000-0000-4000-8000-0000000000b1.jpg","rewrite_table":"players","rewrite_column":"image_url","rewrite_row_id":"c9300000-0000-4000-8000-0000000000b1"},
  {"purpose":"logos","old_bucket":"team-logos","old_key":"crest%20one.png","old_url":"https://pub-old.r2.dev/crest%20one.png","new_key":"teams/c9300000-0000-4000-8000-0000000000f1/logo.png",
   "new_url":"https://media-logos.example/teams/c9300000-0000-4000-8000-0000000000f1/logo.png","rewrite_table":"teams","rewrite_column":"logo_url","rewrite_row_id":"c9300000-0000-4000-8000-0000000000f1"},
  {"purpose":"players","old_bucket":"fresher-images","old_key":"unused.png","new_key":"archive/fresher-images/unused.png"}]'::jsonb, true), 3, 'the plan holds the two references and an unreferenced file');
SELECT throws_ok($$SELECT public.apply_media_moves()$$, '55000', NULL, 'addresses do not change before every copy is verified');
SELECT throws_ok($$SELECT public.media_finish_move(1, 'verified', NULL, NULL, NULL, NULL)$$, '22023', NULL, 'a verified move needs its checksum');
SELECT lives_ok($$SELECT public.media_finish_move(id, 'verified', repeat('a', 64), 10, 'image/png', NULL) FROM public.media_moves$$, 'every copy is verified');
SELECT is(public.apply_media_moves(), 2, 'two cells are rewritten');
SELECT is((SELECT image_url FROM public.players WHERE id = 'c9300000-0000-4000-8000-0000000000b1'),
  'https://media-players.example/players/c9300000-0000-4000-8000-0000000000b1.jpg', 'the player points at the new bucket');
SELECT is(public.apply_media_moves(), 0, 'applying twice changes nothing');
SELECT is(public.undo_media_moves(), 2, 'undo puts both cells back');
SELECT results_eq($$SELECT image_url, (SELECT logo_url FROM public.teams WHERE id = 'c9300000-0000-4000-8000-0000000000f1') FROM public.players WHERE id = 'c9300000-0000-4000-8000-0000000000b1'$$,
  $$VALUES ('https://pub-old.r2.dev/p1.jpg'::text, 'https://pub-old.r2.dev/crest%20one.png'::text)$$, 'both are exactly as before');

SELECT * FROM finish();
ROLLBACK;
