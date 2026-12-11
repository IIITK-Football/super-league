BEGIN;
SELECT plan(13);

INSERT INTO public.divisions (id, slug, name, visibility)
VALUES ('c9100000-0000-4000-8000-000000000001', 'reg-only-div', 'Registration Only', 'registration'),
       ('c9100000-0000-4000-8000-000000000002', 'reg-open-div', 'Open Division', 'public');
INSERT INTO public.seasons (id, division_id, slug, name, status, visibility)
VALUES ('c9110000-0000-4000-8000-000000000001', 'c9100000-0000-4000-8000-000000000001', 'reg-only-2027', 'Reg Only 2027', 'planned', 'registration'),
       ('c9110000-0000-4000-8000-000000000002', 'c9100000-0000-4000-8000-000000000002', 'reg-link-2027', 'Link Only 2027', 'planned', 'registration'),
       ('c9110000-0000-4000-8000-000000000003', 'c9100000-0000-4000-8000-000000000002', 'hidden-2027', 'Hidden 2027', 'planned', 'hidden');
INSERT INTO public.season_sections (season_id, section_key, enabled)
SELECT id, 'registration', true FROM public.seasons WHERE division_id IN ('c9100000-0000-4000-8000-000000000001', 'c9100000-0000-4000-8000-000000000002')
ON CONFLICT (season_id, section_key) DO UPDATE SET enabled = true;

SET LOCAL ROLE anon;
SELECT is(public.registration_scope('reg-only-div', 'reg-only-2027')->'season'->>'name', 'Reg Only 2027',
  'a registration-only division and season is named for the registration page');
SELECT is(public.registration_scope('reg-open-div', 'reg-link-2027')->'season'->>'name', 'Link Only 2027',
  'a registration-only season of a public division is named too');
SELECT is(public.registration_scope('reg-open-div', 'hidden-2027'), NULL, 'a hidden season is not named');
SELECT is(public.registration_scope('reg-only-div', 'no-such-season'), NULL, 'an unknown season is not named');
SELECT is((SELECT count(*)::int FROM public.divisions WHERE slug = 'reg-only-div'), 0, 'the division stays out of every other read');
SELECT is((SELECT count(*)::int FROM public.seasons WHERE slug IN ('reg-only-2027', 'reg-link-2027')), 0, 'the seasons stay out of every other read');
SELECT isnt(public.season_registration_window('c9110000-0000-4000-8000-000000000001'), NULL,
  'its registration window can be read');
SELECT is(public.season_registration_window('c9110000-0000-4000-8000-000000000003'), NULL, 'a hidden season has none');
SELECT ok(public.season_reachable('c9110000-0000-4000-8000-000000000001'), 'its team entries, rosters and sections can be read');
SELECT ok(NOT public.season_reachable('c9110000-0000-4000-8000-000000000003'), 'a hidden season has none readable');
SELECT is((SELECT array_agg(e->>'section_key' ORDER BY e->>'section_key') FROM jsonb_array_elements(
    public.registration_scope('reg-only-div', 'reg-only-2027')->'season'->'season_sections') e WHERE (e->>'enabled')::boolean),
  ARRAY['registration', 'rules', 'teams'], 'only the sections leading up to the tournament are on');
RESET ROLE;

SELECT throws_ok($$UPDATE public.seasons SET visibility = 'bogus' WHERE id = 'c9110000-0000-4000-8000-000000000002'$$,
  '23514', NULL, 'only public, registration and hidden are accepted');
UPDATE public.divisions SET visibility = 'public' WHERE id = 'c9100000-0000-4000-8000-000000000002';
UPDATE public.seasons SET visibility = 'public', is_current = true WHERE id = 'c9110000-0000-4000-8000-000000000003';
UPDATE public.seasons SET visibility = 'registration' WHERE id = 'c9110000-0000-4000-8000-000000000003';
SELECT is((SELECT is_current FROM public.seasons WHERE id = 'c9110000-0000-4000-8000-000000000003'), false,
  'changing a current season to registration only clears current');

SELECT * FROM finish();
ROLLBACK;
