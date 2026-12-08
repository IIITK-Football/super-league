-- Group: database. Every change to the sign-in rules is written to the audit history with the dictator who made it.
-- Rolled back.
BEGIN;
SELECT plan(4);

INSERT INTO auth.users (id, aud, role, email) VALUES
  ('e6200000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'audit.dictator@iiitkottayam.ac.in');
INSERT INTO public.user_roles (user_id, role) VALUES ('e6200000-0000-4000-8000-000000000001', 'dictator');
CREATE TEMP TABLE _mark AS SELECT COALESCE(max(id), 0) AS id FROM public.audit_log;

SELECT set_config('request.jwt.claim.sub', 'e6200000-0000-4000-8000-000000000001', true);
SELECT set_config('request.jwt.claims', '{"sub":"e6200000-0000-4000-8000-000000000001","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
CREATE TEMP TABLE _r AS SELECT (public.signin_access_add('domain', 'audited.edu')).id AS id;
SELECT public.signin_access_remove((SELECT id FROM _r));
RESET ROLE;

SELECT is((SELECT count(*) FROM public.audit_log WHERE table_name = 'signin_access_rules' AND id > (SELECT id FROM _mark)), 2::bigint,
  'the addition and the removal are both recorded');
SELECT is((SELECT actor_id FROM public.audit_log WHERE table_name = 'signin_access_rules' AND action = 'insert' AND id > (SELECT id FROM _mark)),
  'e6200000-0000-4000-8000-000000000001'::uuid, 'the dictator is named');
SELECT is((SELECT changes->>'value' FROM public.audit_log WHERE table_name = 'signin_access_rules' AND action = 'insert' AND id > (SELECT id FROM _mark)),
  'audited.edu', 'the recorded change names the domain');
SELECT is((SELECT changes->>'value' FROM public.audit_log WHERE table_name = 'signin_access_rules' AND action = 'delete' AND id > (SELECT id FROM _mark)),
  'audited.edu', 'the removal names it too');

SELECT * FROM finish();
ROLLBACK;
