-- Group: database. Every change to the sign-in rules is written to the audit history with the dictator who made it. A
-- domain is named; a single address is recorded as changed without the address (no email in the history).
-- Rolled back.
BEGIN;
SELECT plan(7);

INSERT INTO auth.users (id, aud, role, email) VALUES
  ('e6200000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'audit.dictator@iiitkottayam.ac.in');
INSERT INTO public.user_roles (user_id, role) VALUES ('e6200000-0000-4000-8000-000000000001', 'dictator');
CREATE TEMP TABLE _mark AS SELECT COALESCE(max(id), 0) AS id FROM public.audit_log;

SELECT set_config('request.jwt.claim.sub', 'e6200000-0000-4000-8000-000000000001', true);
SELECT set_config('request.jwt.claims', '{"sub":"e6200000-0000-4000-8000-000000000001","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
CREATE TEMP TABLE _r AS SELECT (public.signin_access_add('domain', 'audited.edu')).id AS id;
SELECT public.signin_access_remove((SELECT id FROM _r));
CREATE TEMP TABLE _mark2 AS SELECT COALESCE(max(id), 0) AS id FROM public.audit_log;
CREATE TEMP TABLE _e AS SELECT (public.signin_access_add('email', 'guest.player@outside.example.org')).id AS id;
SELECT public.signin_access_remove((SELECT id FROM _e));
RESET ROLE;

SELECT is((SELECT count(*) FROM public.audit_log WHERE table_name = 'signin_access_rules' AND id > (SELECT id FROM _mark) AND id <= (SELECT id FROM _mark2)), 2::bigint,
  'the addition and the removal are both recorded');
SELECT is((SELECT actor_id FROM public.audit_log WHERE table_name = 'signin_access_rules' AND action = 'insert' AND id > (SELECT id FROM _mark) AND id <= (SELECT id FROM _mark2)),
  'e6200000-0000-4000-8000-000000000001'::uuid, 'the dictator is named');
SELECT is((SELECT changes->>'value' FROM public.audit_log WHERE table_name = 'signin_access_rules' AND action = 'insert' AND id > (SELECT id FROM _mark) AND id <= (SELECT id FROM _mark2)),
  'audited.edu', 'the recorded change names the domain');
SELECT is((SELECT changes->>'value' FROM public.audit_log WHERE table_name = 'signin_access_rules' AND action = 'delete' AND id > (SELECT id FROM _mark) AND id <= (SELECT id FROM _mark2)),
  'audited.edu', 'the removal names it too');

SELECT is((SELECT count(*) FROM public.audit_log WHERE table_name = 'signin_access_rules' AND id > (SELECT id FROM _mark2)), 2::bigint,
  'adding and removing a single address are recorded');
SELECT is((SELECT changes->'value' FROM public.audit_log WHERE table_name = 'signin_access_rules' AND action = 'insert' AND id > (SELECT id FROM _mark2)),
  '"[redacted]"'::jsonb, 'the address itself is not recorded');
SELECT ok(NOT EXISTS (SELECT 1 FROM public.audit_log WHERE table_name = 'signin_access_rules' AND id > (SELECT id FROM _mark2) AND changes::text LIKE '%@%'),
  'no email address appears in the sign-in rules history');

SELECT * FROM finish();
ROLLBACK;
