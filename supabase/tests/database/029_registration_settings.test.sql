BEGIN;
SELECT plan(61);

INSERT INTO auth.users (id, aud, role, email) VALUES
  ('c2900000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'reg-dictator@iiitkottayam.ac.in'),
  ('c2900000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'reg-captain@iiitkottayam.ac.in'),
  ('c2900000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'reg-player@iiitkottayam.ac.in');
INSERT INTO public.user_roles (user_id, role) VALUES
  ('c2900000-0000-4000-8000-000000000001', 'dictator'),
  ('c2900000-0000-4000-8000-000000000002', 'captain');

INSERT INTO public.divisions (id, slug, name, visibility) VALUES
  ('c2900000-0000-4000-8000-00000000000d', 'reg-test', 'Registration test', 'public');
INSERT INTO public.seasons (id, division_id, slug, name, visibility) VALUES
  ('c2900000-0000-4000-8000-0000000000a1', 'c2900000-0000-4000-8000-00000000000d', 'reg-a', 'A', 'public'),
  ('c2900000-0000-4000-8000-0000000000a2', 'c2900000-0000-4000-8000-00000000000d', 'reg-b', 'B', 'public');

-- Patterns --------------------------------------------------------------------------------------------------------
SELECT ok(public.registration_pattern_valid('[6-9][0-9]{9}'), 'a plain pattern is accepted');
SELECT ok(public.registration_pattern_valid('(?:\+91[ -]?)?[6-9][0-9]{9}'), 'a non-capturing group is accepted');
SELECT ok(NOT public.registration_pattern_valid(repeat('a', 201)), 'a pattern over 200 characters is refused');
SELECT ok(NOT public.registration_pattern_valid('([a-z'), 'a pattern that does not compile is refused');
SELECT ok(NOT public.registration_pattern_valid('(a)\1'), 'a backreference is refused');
SELECT ok(NOT public.registration_pattern_valid('(?<=a)b'), 'a lookbehind is refused');
SELECT ok(NOT public.registration_pattern_valid('(?i)abc'), 'an inline flag is refused');
SELECT ok(NOT public.registration_pattern_valid('[[:alpha:]]+'), 'a POSIX class is refused');
SELECT ok(NOT public.registration_pattern_valid('\mword'), 'a PostgreSQL-only escape is refused');
SELECT ok(NOT public.registration_pattern_valid(''), 'an empty pattern is refused');
SELECT ok(public.registration_pattern_matches('[6-9][0-9]{9}', '9876543210'), 'a pattern matches the whole value');
SELECT ok(NOT public.registration_pattern_matches('[6-9][0-9]{9}', 'x9876543210'), 'a pattern never matches part of a value');
SELECT ok(NOT public.registration_pattern_matches('[0-9]{3}', '1234'), 'a longer value does not match a shorter pattern');

-- The default form and its validation -------------------------------------------------------------------------------
SELECT ok(public.registration_form_valid(public.registration_form_defaults() -> 'fields', public.registration_form_defaults() -> 'questions'),
  'the default form is valid');
SELECT ok(public.registration_pattern_matches((public.registration_form_defaults() #>> '{fields,phone,pattern}'), '9876543210'), 'the default phone pattern accepts a mobile number');
SELECT ok(public.registration_pattern_matches((public.registration_form_defaults() #>> '{fields,phone,pattern}'), '+91 9876543210'), 'and one with the country code');
SELECT ok(NOT public.registration_pattern_matches((public.registration_form_defaults() #>> '{fields,phone,pattern}'), '12345'), 'and refuses a short number');
SELECT ok(NOT public.registration_form_valid((public.registration_form_defaults() -> 'fields') - 'phone'::text, '[]'), 'a form missing a built-in field is refused');
SELECT ok(NOT public.registration_form_valid(jsonb_set(public.registration_form_defaults() -> 'fields', '{phone,mode}', '"maybe"'), '[]'), 'an unknown mode is refused');
SELECT ok(NOT public.registration_form_valid(jsonb_set(public.registration_form_defaults() -> 'fields', '{foot,pattern}', '"[a-z]+"'), '[]'), 'a pattern on a field that has none is refused');
SELECT ok(NOT public.registration_form_valid(jsonb_set(public.registration_form_defaults() -> 'fields', '{phone,pattern}', '"(a)\\1"'), '[]'), 'a backreference in a field pattern is refused');
SELECT ok(public.registration_form_valid(public.registration_form_defaults() -> 'fields', $$[
  {"id":"year_one","type":"text","label":"Entrance rank","required":true,"pattern":"[0-9]{1,6}","condition":{"field":"roll_number","op":"prefix","value":"2026"}},
  {"id":"allergy","type":"yesno","label":"Any allergy?","required":false},
  {"id":"kit","type":"choice","label":"Kit size","required":true,"options":["S","M","L"],"condition":{"field":"allergy","op":"equals","value":"yes"}}]$$::jsonb),
  'custom questions with conditions on the roll number and on an earlier question are accepted');
SELECT ok(NOT public.registration_form_valid(public.registration_form_defaults() -> 'fields', '[{"id":"phone","type":"text","label":"X","required":true}]'), 'a question cannot reuse a built-in field name');
SELECT ok(NOT public.registration_form_valid(public.registration_form_defaults() -> 'fields', '[{"id":"a","type":"choice","label":"X","required":true,"options":["only"]}]'), 'a choice needs two options');
SELECT ok(NOT public.registration_form_valid(public.registration_form_defaults() -> 'fields', '[{"id":"a","type":"number","label":"X","required":true,"min":5,"max":1}]'), 'a minimum above the maximum is refused');
SELECT ok(NOT public.registration_form_valid(public.registration_form_defaults() -> 'fields', '[{"id":"a","type":"text","label":"X","required":true,"condition":{"field":"b","op":"equals","value":"1"}},{"id":"b","type":"yesno","label":"Y","required":false}]'),
  'a condition on a later question is refused');
SELECT ok(NOT public.registration_form_valid(public.registration_form_defaults() -> 'fields', '[{"id":"a","type":"text","label":"X","required":true},{"id":"a","type":"text","label":"Y","required":true}]'), 'duplicate question ids are refused');

-- Only a dictator writes --------------------------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', 'c2900000-0000-4000-8000-000000000002', true);
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT public.save_registration_settings('c2900000-0000-4000-8000-0000000000a1', '{"squad_max":10}')$$, '42501', NULL, 'a captain cannot change registration settings');
SELECT throws_ok($$SELECT public.save_hostel('c2900000-0000-4000-8000-00000000000d', NULL, 'Block A')$$, '42501', NULL, 'a captain cannot add a hostel');
SELECT throws_ok($$SELECT public.save_registration_form_draft('c2900000-0000-4000-8000-0000000000a1', public.registration_form_defaults() -> 'fields', '[]')$$, '42501', NULL, 'a captain cannot save a form');
SELECT throws_ok($$SELECT public.publish_registration_form('c2900000-0000-4000-8000-0000000000a1')$$, '42501', NULL, 'a captain cannot publish a form');
SELECT throws_ok($$INSERT INTO public.hostels (division_id, name) VALUES ('c2900000-0000-4000-8000-00000000000d', 'Direct')$$, '42501', NULL, 'there is no direct write to hostels');
RESET ROLE;

SELECT set_config('request.jwt.claim.sub', 'c2900000-0000-4000-8000-000000000001', true);
SET LOCAL ROLE authenticated;
SELECT lives_ok($$SELECT public.save_registration_settings('c2900000-0000-4000-8000-0000000000a1',
  '{"opens_at":"2026-01-01T00:00:00Z","closes_at":"2026-12-31T00:00:00Z","teaming_closes_at":"2027-01-15T00:00:00Z","squad_min":6,"squad_max":10,"captain_applications":true,"roll_patterns":["2026[a-z]{3}[0-9]+"]}')$$,
  'a dictator saves settings');
SELECT throws_ok($$SELECT public.save_registration_settings('c2900000-0000-4000-8000-0000000000a1', '{"surprise":1}')$$, '22023', NULL, 'an unknown setting is refused');
SELECT throws_ok($$SELECT public.save_registration_settings('c2900000-0000-4000-8000-0000000000a1', '{"squad_min":11}')$$, '23514', NULL, 'a minimum squad above the maximum is refused');
SELECT throws_ok($$SELECT public.save_registration_settings('c2900000-0000-4000-8000-0000000000a1', '{"closes_at":"2025-01-01T00:00:00Z"}')$$, '23514', NULL, 'a close before the open is refused');
SELECT throws_ok($$SELECT public.save_registration_settings('c2900000-0000-4000-8000-0000000000a1', '{"roll_patterns":["(a)\\1"]}')$$, '23514', NULL, 'an unsafe roll-number pattern is refused');
SELECT is((SELECT squad_max FROM public.season_registration_settings WHERE season_id = 'c2900000-0000-4000-8000-0000000000a1'), 10, 'a refused save leaves the stored settings');

-- The window ----------------------------------------------------------------------------------------------------------
RESET ROLE;
SET LOCAL ROLE anon;
SELECT is(public.season_registration_window('c2900000-0000-4000-8000-0000000000a1'), NULL, 'with the registration section off there is no public window');
RESET ROLE;
INSERT INTO public.season_sections (season_id, section_key, enabled) VALUES ('c2900000-0000-4000-8000-0000000000a1', 'registration', true);
SET LOCAL ROLE anon;
SELECT is(public.season_registration_window('c2900000-0000-4000-8000-0000000000a1') ->> 'phase', 'open', 'a season inside its window is open');
SELECT is((public.season_registration_window('c2900000-0000-4000-8000-0000000000a1') ->> 'squad_max')::integer, 10, 'the window carries the squad limits');
RESET ROLE;
UPDATE public.season_registration_settings SET opens_at = now() + interval '1 day', closes_at = now() + interval '2 days', teaming_closes_at = now() + interval '3 days'
  WHERE season_id = 'c2900000-0000-4000-8000-0000000000a1';
SELECT is(public.season_registration_window('c2900000-0000-4000-8000-0000000000a1') ->> 'phase', 'upcoming', 'before the window it is upcoming');
UPDATE public.season_registration_settings SET opens_at = now() - interval '3 days', closes_at = now() - interval '1 day', teaming_closes_at = now() + interval '1 day'
  WHERE season_id = 'c2900000-0000-4000-8000-0000000000a1';
SELECT is((public.season_registration_window('c2900000-0000-4000-8000-0000000000a1') ->> 'phase') || '/' || (public.season_registration_window('c2900000-0000-4000-8000-0000000000a1') ->> 'teaming_open'),
  'closed/true', 'after the close it is closed and teaming is open until its deadline');

-- Hostels -------------------------------------------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', 'c2900000-0000-4000-8000-000000000001', true);
SET LOCAL ROLE authenticated;
SELECT public.save_hostel('c2900000-0000-4000-8000-00000000000d', NULL, 'Block A');
SELECT throws_ok($$SELECT public.save_hostel('c2900000-0000-4000-8000-00000000000d', NULL, '  block a ')$$, '23505', NULL, 'a hostel name is unique within a division, ignoring case and spaces');
SELECT is((SELECT count(*) FROM public.hostels WHERE retired_at IS NULL), 1::bigint, 'one hostel is offered');
SELECT public.save_hostel('c2900000-0000-4000-8000-00000000000d', (SELECT id FROM public.hostels LIMIT 1), 'Block A', true);
SELECT isnt((SELECT retired_at FROM public.hostels LIMIT 1), NULL, 'a hostel is retired, not deleted');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT is((SELECT count(*) FROM public.hostels), 1::bigint, 'hostel names of a public division are readable by anyone');
RESET ROLE;

-- Forms: drafts, versions, copy ----------------------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', 'c2900000-0000-4000-8000-000000000001', true);
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT public.publish_registration_form('c2900000-0000-4000-8000-0000000000a1')$$, '22023', NULL, 'nothing is published without a draft');
SELECT public.save_registration_form_draft('c2900000-0000-4000-8000-0000000000a1', public.registration_form_defaults() -> 'fields', '[]');
SELECT throws_ok($$SELECT public.save_registration_form_draft('c2900000-0000-4000-8000-0000000000a1', (public.registration_form_defaults() -> 'fields') - 'phone'::text, '[]')$$, '22023', NULL, 'an invalid form is refused');
SELECT is(public.publish_registration_form('c2900000-0000-4000-8000-0000000000a1'), 1, 'publishing makes version 1');
SELECT throws_ok($$SELECT public.publish_registration_form('c2900000-0000-4000-8000-0000000000a1')$$, '22023', NULL, 'an unchanged draft is refused');
SELECT public.save_registration_form_draft('c2900000-0000-4000-8000-0000000000a1', jsonb_set(public.registration_form_defaults() -> 'fields', '{phone,mode}', '"optional"'), '[]');
SELECT is(public.publish_registration_form('c2900000-0000-4000-8000-0000000000a1'), 2, 'a changed draft publishes as version 2');
SELECT is((SELECT fields #>> '{phone,mode}' FROM public.registration_form_versions WHERE season_id = 'c2900000-0000-4000-8000-0000000000a1' AND version = 1), 'required', 'the earlier version is unchanged');
SELECT is(public.copy_registration_form('c2900000-0000-4000-8000-0000000000a2', 'c2900000-0000-4000-8000-0000000000a1'), 2, 'a form is copied from the latest version of another season');
SELECT is((SELECT fields #>> '{phone,mode}' FROM public.registration_form_drafts WHERE season_id = 'c2900000-0000-4000-8000-0000000000a2'), 'optional', 'the copy is a draft of the new season');
SELECT throws_ok($$UPDATE public.registration_form_versions SET questions = '[]'$$, '42501', NULL, 'a dictator cannot write versions directly');
RESET ROLE;
SELECT throws_ok($$DELETE FROM public.registration_form_versions WHERE season_id = 'c2900000-0000-4000-8000-0000000000a1'$$, '42501', NULL, 'versions are immutable even for the database owner');
SET LOCAL ROLE anon;
SELECT is(public.registration_form('c2900000-0000-4000-8000-0000000000a1') ->> 'version', '2', 'visitors read the latest published form');
SELECT throws_ok($$SELECT count(*) FROM public.registration_form_versions$$, '42501', NULL, 'a visitor cannot read form tables directly');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'c2900000-0000-4000-8000-000000000003', true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*) FROM public.registration_form_versions) + (SELECT count(*) FROM public.registration_form_drafts)
  + (SELECT count(*) FROM public.season_registration_settings), 0::bigint, 'settings, drafts and history are private to dictators');
RESET ROLE;
SELECT is((SELECT count(*) FROM public.audit_log WHERE table_name = 'registration_form_versions' AND actor_id = 'c2900000-0000-4000-8000-000000000001'), 2::bigint,
  'publishing is audited with the dictator as actor');

SELECT * FROM finish();
ROLLBACK;
