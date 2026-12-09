BEGIN;
SELECT plan(10);

INSERT INTO auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at)
VALUES ('c8500000-0000-4000-8000-000000000001', 'authenticated', 'authenticated',
  'partner-tap@iiitkottayam.ac.in', now(), now(), now());
INSERT INTO public.user_roles (user_id, role)
VALUES ('c8500000-0000-4000-8000-000000000001', 'dictator');
INSERT INTO public.divisions (id, slug, name, visibility)
VALUES ('c8510000-0000-4000-8000-000000000001', 'partner-tap', 'Partner TAP', 'public');
INSERT INTO public.seasons (division_id, slug, name, status, visibility, archived_at)
VALUES ('c8510000-0000-4000-8000-000000000001', 'partner-history', 'History', 'completed', 'public', NULL),
       ('c8510000-0000-4000-8000-000000000001', 'partner-hidden', 'Hidden', 'planned', 'hidden', NULL),
       ('c8510000-0000-4000-8000-000000000001', 'partner-archived', 'Archived', 'completed', 'public', now());

SELECT set_config('request.jwt.claim.sub', 'c8500000-0000-4000-8000-000000000001', true);
SET LOCAL ROLE authenticated;
SELECT lives_ok($$SELECT public.partner_feed_key_issue('Partner One', encode(sha256(convert_to('slp_' || repeat('1', 64), 'UTF8')), 'hex'))$$, 'dictator issues a key');
SELECT lives_ok($$SELECT public.partner_feed_key_issue('Partner Two', encode(sha256(convert_to('slp_' || repeat('2', 64), 'UTF8')), 'hex'))$$, 'dictator issues another key');
SELECT throws_ok('SELECT key_hash FROM public.partner_feed_keys', '42501', NULL, 'dictator cannot read the hash table directly');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT is((public.partner_feed_read(NULL)->>'status')::int, 401, 'no anonymous feed');
SELECT is((public.partner_feed_read('slp_' || repeat('9', 64))->>'status')::int, 401, 'unknown credential refused');
SELECT ok(public.partner_feed_read('slp_' || repeat('1', 64))->'seasons' @> '[{"slug":"partner-history"}]', 'includes public historic seasons');
SELECT ok(NOT (public.partner_feed_read('slp_' || repeat('1', 64))->'seasons' @> '[{"slug":"partner-hidden"}]')
  AND NOT (public.partner_feed_read('slp_' || repeat('1', 64))->'seasons' @> '[{"slug":"partner-archived"}]'), 'hidden and archived seasons excluded');
RESET ROLE;
UPDATE public.partner_feed_keys SET request_count = 60, window_start = date_trunc('minute', clock_timestamp()) WHERE label = 'Partner One';
SELECT is((public.partner_feed_read('slp_' || repeat('1', 64))->>'status')::int, 429, 'exhausted key receives 429');
SELECT is((public.partner_feed_read('slp_' || repeat('2', 64))->>'status')::int, 200, 'other key has its own quota');
SELECT public.partner_feed_key_revoke((SELECT id FROM public.partner_feed_keys WHERE label = 'Partner Two'));
SELECT ok((public.partner_feed_read('slp_' || repeat('2', 64))->>'status')::int = 401
  AND NOT EXISTS (SELECT 1 FROM public.audit_log WHERE table_name = 'partner_feed_keys' AND changes ? 'key_hash'),
  'revocation takes effect immediately and audit contains no key hash');
SELECT * FROM finish();
ROLLBACK;
