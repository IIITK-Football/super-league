BEGIN;
SELECT plan(3);

INSERT INTO public.divisions (slug, name, visibility)
VALUES ('open-list-one', 'Open List One', 'public'),
       ('open-list-two', 'Open List Two', 'public'),
       ('open-list-hidden', 'Open List Hidden', 'registration');

INSERT INTO public.seasons (division_id, slug, name, visibility, archived_at)
SELECT d.id, fixture.slug, fixture.slug, fixture.visibility,
       CASE WHEN fixture.slug = 'archived' THEN now() END
FROM (VALUES
  ('open-list-one', 'first', 'public'),
  ('open-list-one', 'second', 'public'),
  ('open-list-two', 'third', 'public'),
  ('open-list-one', 'upcoming', 'public'),
  ('open-list-one', 'closed', 'public'),
  ('open-list-one', 'disabled', 'public'),
  ('open-list-one', 'not-in-nav', 'public'),
  ('open-list-one', 'link-only', 'registration'),
  ('open-list-one', 'archived', 'public'),
  ('open-list-hidden', 'private-division', 'public')
) AS fixture(division_slug, slug, visibility)
JOIN public.divisions d ON d.slug = fixture.division_slug;

INSERT INTO public.season_sections (season_id, section_key, enabled, nav_visible)
SELECT s.id, 'registration', s.slug <> 'disabled', s.slug <> 'not-in-nav'
FROM public.seasons s JOIN public.divisions d ON d.id = s.division_id
WHERE d.slug LIKE 'open-list-%'
ON CONFLICT (season_id, section_key) DO UPDATE SET enabled = excluded.enabled, nav_visible = excluded.nav_visible;

INSERT INTO public.season_registration_settings (season_id, opens_at, closes_at)
SELECT s.id,
       now() + CASE WHEN s.slug = 'upcoming' THEN interval '1 hour' ELSE interval '-1 hour' END,
       now() + CASE s.slug WHEN 'closed' THEN interval '0 seconds'
                           WHEN 'third' THEN interval '30 minutes'
                           ELSE interval '2 hours' END
FROM public.seasons s JOIN public.divisions d ON d.id = s.division_id
WHERE d.slug LIKE 'open-list-%'
ON CONFLICT (season_id) DO UPDATE SET opens_at = excluded.opens_at, closes_at = excluded.closes_at;

SELECT ok(NOT has_function_privilege('anon', 'public.open_registrations()', 'EXECUTE'), 'anonymous callers cannot use the profile listing');
SET LOCAL ROLE authenticated;
SELECT is(
  (SELECT array_agg(division_slug || '/' || season_slug ORDER BY closes_at, division_slug, season_slug)
   FROM public.open_registrations() WHERE division_slug LIKE 'open-list-%'),
  ARRAY['open-list-two/third', 'open-list-one/first', 'open-list-one/second'],
  'all discoverable open seasons are returned across divisions, excluding closed, unpublished and link-only windows'
);
SELECT is(
  (SELECT season_name FROM public.open_registrations() WHERE division_slug = 'open-list-two'),
  'third',
  'an open row includes its season display name'
);
SELECT * FROM finish();
ROLLBACK;
