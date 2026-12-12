-- Setting "registration link only" turns the Registration section on; a division set to it with no season named
-- still names its link-mode season.
BEGIN;
SELECT plan(9);

INSERT INTO public.divisions (id, slug, name, visibility)
VALUES ('c9600000-0000-4000-8000-000000000001', 'link-mode-div', 'Link Mode', 'public');
INSERT INTO public.seasons (id, division_id, slug, name, status, visibility, is_current)
VALUES ('c9610000-0000-4000-8000-000000000001', 'c9600000-0000-4000-8000-000000000001', 'lm-2030', 'LM 2030', 'completed', 'public', false),
       ('c9610000-0000-4000-8000-000000000002', 'c9600000-0000-4000-8000-000000000001', 'lm-2031', 'LM 2031', 'planned', 'public', true),
       ('c9610000-0000-4000-8000-000000000003', 'c9600000-0000-4000-8000-000000000001', 'lm-2032', 'LM 2032', 'planned', 'hidden', false);
INSERT INTO public.season_sections (season_id, section_key, enabled) VALUES ('c9610000-0000-4000-8000-000000000002', 'registration', false);

CREATE OR REPLACE FUNCTION pg_temp.reg_on(p uuid) RETURNS boolean LANGUAGE sql AS
  $$ SELECT COALESCE((SELECT enabled FROM public.season_sections WHERE season_id = p AND section_key = 'registration'), false) $$;

SELECT ok(NOT pg_temp.reg_on('c9610000-0000-4000-8000-000000000002'), 'a public season keeps its Registration section off');
SELECT is(public.registration_scope('link-mode-div', NULL)->'season'->>'slug', 'lm-2031', 'with no season named the current one is used');

UPDATE public.seasons SET visibility = 'registration' WHERE id = 'c9610000-0000-4000-8000-000000000002';
SELECT ok(pg_temp.reg_on('c9610000-0000-4000-8000-000000000002'), 'setting a season to link mode turns its Registration section on');
SELECT ok(NOT (SELECT is_current FROM public.seasons WHERE id = 'c9610000-0000-4000-8000-000000000002'), 'and it is no longer current');
SELECT is(public.registration_scope('link-mode-div', NULL)->'season'->>'slug', 'lm-2031',
  'with no season named, the link-mode season is named');

INSERT INTO public.seasons (id, division_id, slug, name, status, visibility)
VALUES ('c9610000-0000-4000-8000-000000000004', 'c9600000-0000-4000-8000-000000000001', 'lm-2033', 'LM 2033', 'planned', 'registration');
SELECT ok(pg_temp.reg_on('c9610000-0000-4000-8000-000000000004'), 'a season created in link mode has the section on');

UPDATE public.seasons SET visibility = 'public' WHERE id = 'c9610000-0000-4000-8000-000000000004';
DELETE FROM public.season_sections WHERE season_id = 'c9610000-0000-4000-8000-000000000004';
UPDATE public.divisions SET visibility = 'registration' WHERE id = 'c9600000-0000-4000-8000-000000000001';
SELECT ok(pg_temp.reg_on('c9610000-0000-4000-8000-000000000004'), 'setting the division to link mode turns it on for its open seasons');
SELECT ok(NOT pg_temp.reg_on('c9610000-0000-4000-8000-000000000001') AND NOT pg_temp.reg_on('c9610000-0000-4000-8000-000000000003'),
  'but not for a completed or hidden season');

SET LOCAL ROLE anon;
SELECT is(public.registration_scope('no-such-division', NULL), NULL, 'a division that does not exist is not named');

SELECT * FROM finish();
ROLLBACK;
