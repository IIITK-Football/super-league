BEGIN;
SELECT plan(6);

INSERT INTO public.divisions (id, slug, name, visibility)
VALUES ('c9900000-0000-4000-8000-000000000001', 'parallel-teaming', 'Parallel teaming', 'public');
INSERT INTO public.seasons (id, division_id, slug, name, visibility)
VALUES ('c9900000-0000-4000-8000-000000000002', 'c9900000-0000-4000-8000-000000000001', 'overlap', 'Overlap', 'public');
INSERT INTO public.season_sections (season_id, section_key, enabled)
VALUES ('c9900000-0000-4000-8000-000000000002', 'registration', true);
INSERT INTO public.season_registration_settings (season_id, opens_at, closes_at)
VALUES ('c9900000-0000-4000-8000-000000000002', now() - interval '1 day', now() + interval '1 day');

SELECT is(public.season_registration_window('c9900000-0000-4000-8000-000000000002') ->> 'teaming_open', 'false',
  'an unset teaming opening still waits for registration to close');
UPDATE public.season_registration_settings SET teaming_opens_at = now() + interval '1 hour'
WHERE season_id = 'c9900000-0000-4000-8000-000000000002';
SELECT throws_ok($$ SELECT public.teaming_require_open('c9900000-0000-4000-8000-000000000002') $$,
  '22023', 'Teaming has not opened yet', 'teaming writes wait for the scheduled start');

UPDATE public.season_registration_settings SET teaming_opens_at = now() - interval '2 hours',
  teaming_closes_at = now() + interval '2 hours'
WHERE season_id = 'c9900000-0000-4000-8000-000000000002';
SELECT ok(public.season_registration_window('c9900000-0000-4000-8000-000000000002')
  @> '{"phase":"open","teaming_open":true}', 'both public windows are open');
SELECT lives_ok($$ SELECT public.teaming_require_open('c9900000-0000-4000-8000-000000000002') $$,
  'teaming writes are accepted while registration is open');
SELECT throws_ok($$ UPDATE public.season_registration_settings SET teaming_closes_at = now() - interval '3 hours'
  WHERE season_id = 'c9900000-0000-4000-8000-000000000002' $$,
  '23514', NULL, 'the teaming deadline cannot precede its own opening');

UPDATE public.season_registration_settings SET teaming_closes_at = now() - interval '1 hour'
WHERE season_id = 'c9900000-0000-4000-8000-000000000002';
SELECT ok(public.season_registration_window('c9900000-0000-4000-8000-000000000002')
  @> '{"phase":"open","teaming_open":false}', 'teaming can close while registration stays open');

SELECT * FROM finish();
ROLLBACK;
