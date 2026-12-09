-- Group: database. Stored media addresses move from a bucket's r2.dev host to its custom domain (SL-073), in every
-- text and JSON column, reversibly, and only through the private rewrite function. Rolled back.
BEGIN;
SELECT plan(7);

INSERT INTO public.teams (id, name, short_name, logo_url) VALUES
  ('e9000000-0000-4000-8000-000000000001', 'Media Host Test', 'MHT', 'https://pub-faaac762b0254fb88c3967f021ced499.r2.dev/crest.png');

CREATE TEMP TABLE _changed AS SELECT * FROM public.rewrite_media_host('pub-faaac762b0254fb88c3967f021ced499.r2.dev', 'logos.superleague.dpdns.org');
SELECT is((SELECT logo_url FROM public.teams WHERE id = 'e9000000-0000-4000-8000-000000000001'),
  'https://logos.superleague.dpdns.org/crest.png', 'a crest moves to the custom domain, keeping its path');
SELECT ok(EXISTS (SELECT 1 FROM _changed WHERE table_name = 'teams' AND column_name = 'logo_url' AND rows_changed >= 1),
  'the rewrite reports what it changed');

SELECT lives_ok($$SELECT * FROM public.rewrite_media_host('logos.superleague.dpdns.org', 'pub-faaac762b0254fb88c3967f021ced499.r2.dev')$$,
  'swapping the hosts reverses it');
SELECT is((SELECT logo_url FROM public.teams WHERE id = 'e9000000-0000-4000-8000-000000000001'),
  'https://pub-faaac762b0254fb88c3967f021ced499.r2.dev/crest.png', 'and the crest is back on its old address');

SELECT throws_ok($$SELECT * FROM public.rewrite_media_host('evil.example/x', 'logos.superleague.dpdns.org')$$, '22023', NULL,
  'anything but a bare host name is refused');

SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT * FROM public.rewrite_media_host('a.example', 'b.example')$$, '42501', NULL, 'a signed-in caller cannot run it');
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT throws_ok($$SELECT * FROM public.rewrite_media_host('a.example', 'b.example')$$, '42501', NULL, 'nor can the server key');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
