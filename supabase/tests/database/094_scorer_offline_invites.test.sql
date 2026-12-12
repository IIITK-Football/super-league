-- Group: database (match-operations). Offline scoring receipts (one application per action id, replay, mismatch,
-- busy and takeover, refused callers) and account-bound scorer invitations (dictator only, verified accounts, the
-- intended account only, expiry, single use, revocation, the scoped grant and its audit). Rolled back.
BEGIN;
SELECT plan(37);

CREATE TEMP TABLE _w AS
SELECT s.id AS season_id, e1.team_id AS ta, e2.team_id AS tb
FROM public.seasons s JOIN public.divisions d ON d.id = s.division_id AND d.slug = 'ridge-cup'
JOIN LATERAL (SELECT team_id FROM public.team_entries WHERE season_id = s.id ORDER BY id LIMIT 1) e1 ON true
JOIN LATERAL (SELECT team_id FROM public.team_entries WHERE season_id = s.id ORDER BY id OFFSET 1 LIMIT 1) e2 ON true
WHERE s.is_current;
GRANT SELECT ON _w TO authenticated;
INSERT INTO public.matches (id, home_team_id, away_team_id, season_id, status, date) VALUES
  ('c9400000-0000-4000-8000-0000000000a1', (SELECT ta FROM _w), (SELECT tb FROM _w), (SELECT season_id FROM _w), 'live', now()),
  ('c9400000-0000-4000-8000-0000000000a2', (SELECT tb FROM _w), (SELECT ta FROM _w), (SELECT season_id FROM _w), 'scheduled', now() + interval '1 day');

INSERT INTO auth.users (id, aud, role, email, email_confirmed_at) VALUES
  ('c9400000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'invite-dictator@iiitkottayam.ac.in', now()),
  ('c9400000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'invite-scorer@iiitkottayam.ac.in', now()),
  ('c9400000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'invite-other@iiitkottayam.ac.in', now()),
  ('c9400000-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'invite-unverified@iiitkottayam.ac.in', NULL),
  ('c9400000-0000-4000-8000-000000000005', 'authenticated', 'authenticated', 'invite-assigned@iiitkottayam.ac.in', now());
INSERT INTO public.user_roles (user_id, role) VALUES
  ('c9400000-0000-4000-8000-000000000001', 'dictator'), ('c9400000-0000-4000-8000-000000000005', 'scorer');
INSERT INTO public.scorer_assignments (user_id, match_id) VALUES
  ('c9400000-0000-4000-8000-000000000005', 'c9400000-0000-4000-8000-0000000000a1');

CREATE TEMP TABLE _t (name text PRIMARY KEY, token text, id uuid);
GRANT ALL ON _t TO authenticated, anon;

-- Receipts ----------------------------------------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', 'c9400000-0000-4000-8000-000000000003', true);
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT public.claim_match_action('c9400000-0000-4000-8000-0000000000e1', 'c9400000-0000-4000-8000-0000000000a1', 'add_event', repeat('a', 64))$$,
  '42501', NULL, 'an account without scoring access cannot claim an action');
SELECT throws_ok($$SELECT * FROM public.match_action_receipts$$, '42501', NULL, 'receipts are not readable directly');
RESET ROLE;

SELECT set_config('request.jwt.claim.sub', 'c9400000-0000-4000-8000-000000000005', true);
SET LOCAL ROLE authenticated;
SELECT is(public.claim_match_action('c9400000-0000-4000-8000-0000000000e1', 'c9400000-0000-4000-8000-0000000000a1', 'add_event', repeat('a', 64)) ->> 'state',
  'new', 'the first delivery is new');
SELECT is(public.claim_match_action('c9400000-0000-4000-8000-0000000000e1', 'c9400000-0000-4000-8000-0000000000a1', 'add_event', repeat('a', 64)) ->> 'state',
  'busy', 'a second delivery while the first is applied waits');
SELECT lives_ok($$SELECT public.finish_match_action('c9400000-0000-4000-8000-0000000000e1', '{"success": true, "message": "Goal recorded."}')$$, 'the answer is stored');
SELECT is(public.claim_match_action('c9400000-0000-4000-8000-0000000000e1', 'c9400000-0000-4000-8000-0000000000a1', 'add_event', repeat('a', 64)),
  '{"state": "replay", "response": {"success": true, "message": "Goal recorded."}}'::jsonb, 'a replay returns the stored answer');
SELECT is(public.claim_match_action('c9400000-0000-4000-8000-0000000000e1', 'c9400000-0000-4000-8000-0000000000a1', 'add_event', repeat('b', 64)) ->> 'state',
  'mismatch', 'the same id with other content is refused');
SELECT throws_ok($$SELECT public.claim_match_action('c9400000-0000-4000-8000-0000000000e2', 'c9400000-0000-4000-8000-0000000000a2', 'add_event', repeat('a', 64))$$,
  '42501', NULL, 'a scorer cannot claim on a match they are not assigned to');
SELECT is(public.claim_match_action('c9400000-0000-4000-8000-0000000000e3', 'c9400000-0000-4000-8000-0000000000a1', 'update_time', repeat('c', 64)) ->> 'state',
  'new', 'another action is new');
SELECT lives_ok($$SELECT public.release_match_action('c9400000-0000-4000-8000-0000000000e3')$$, 'a refused action releases its claim');
SELECT is(public.claim_match_action('c9400000-0000-4000-8000-0000000000e3', 'c9400000-0000-4000-8000-0000000000a1', 'update_time', repeat('c', 64)) ->> 'state',
  'new', 'after a release the action is judged afresh');
RESET ROLE;
UPDATE public.match_action_receipts SET claimed_at = now() - interval '5 minutes' WHERE action_id = 'c9400000-0000-4000-8000-0000000000e3';
SELECT set_config('request.jwt.claim.sub', 'c9400000-0000-4000-8000-000000000005', true);
SET LOCAL ROLE authenticated;
SELECT is(public.claim_match_action('c9400000-0000-4000-8000-0000000000e3', 'c9400000-0000-4000-8000-0000000000a1', 'update_time', repeat('c', 64)) ->> 'state',
  'new', 'an abandoned claim is taken over');
RESET ROLE;

-- Revoked before reconnect: the same caller is refused on the next claim.
DELETE FROM public.scorer_assignments WHERE user_id = 'c9400000-0000-4000-8000-000000000005';
SELECT set_config('request.jwt.claim.sub', 'c9400000-0000-4000-8000-000000000005', true);
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT public.claim_match_action('c9400000-0000-4000-8000-0000000000e4', 'c9400000-0000-4000-8000-0000000000a1', 'add_event', repeat('d', 64))$$,
  '42501', NULL, 'a scorer whose assignment was revoked cannot sync');
RESET ROLE;

-- Invitations -------------------------------------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', 'c9400000-0000-4000-8000-000000000003', true);
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT public.create_scorer_invitation('c9400000-0000-4000-8000-000000000002', NULL, 'c9400000-0000-4000-8000-0000000000a1')$$,
  '42501', NULL, 'only a dictator invites');
RESET ROLE;

SELECT set_config('request.jwt.claim.sub', 'c9400000-0000-4000-8000-000000000001', true);
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT public.create_scorer_invitation('c9400000-0000-4000-8000-000000000004', NULL, 'c9400000-0000-4000-8000-0000000000a1')$$,
  '22023', 'Invite a verified account', 'an unverified account cannot be invited');
SELECT throws_ok($$SELECT public.create_scorer_invitation('c9400000-0000-4000-8000-000000000002', (SELECT season_id FROM _w), 'c9400000-0000-4000-8000-0000000000a1')$$,
  '22023', NULL, 'one scope only');
SELECT throws_ok($$SELECT public.create_scorer_invitation('c9400000-0000-4000-8000-000000000002', NULL, 'c9400000-0000-4000-8000-0000000000a1', now() + interval '40 days')$$,
  '22023', NULL, 'an invitation expires within 30 days');
INSERT INTO _t SELECT 'match', r ->> 'token', (r ->> 'id')::uuid
FROM (SELECT public.create_scorer_invitation('c9400000-0000-4000-8000-000000000002', NULL, 'c9400000-0000-4000-8000-0000000000a1') AS r) x;
INSERT INTO _t SELECT 'season', r ->> 'token', (r ->> 'id')::uuid
FROM (SELECT public.create_scorer_invitation('c9400000-0000-4000-8000-000000000002', (SELECT season_id FROM _w), NULL) AS r) x;
INSERT INTO _t SELECT 'revoked', r ->> 'token', (r ->> 'id')::uuid
FROM (SELECT public.create_scorer_invitation('c9400000-0000-4000-8000-000000000002', NULL, 'c9400000-0000-4000-8000-0000000000a2') AS r) x;
INSERT INTO _t SELECT 'expired', r ->> 'token', (r ->> 'id')::uuid
FROM (SELECT public.create_scorer_invitation('c9400000-0000-4000-8000-000000000002', NULL, 'c9400000-0000-4000-8000-0000000000a2') AS r) x;
SELECT ok((SELECT bool_and(token ~ '^[0-9a-f]{64}$') FROM _t), 'each invitation returns a token once');
SELECT lives_ok($$SELECT public.revoke_scorer_invitation((SELECT id FROM _t WHERE name = 'revoked'))$$, 'a dictator revokes an invitation');
SELECT throws_ok($$SELECT public.revoke_scorer_invitation((SELECT id FROM _t WHERE name = 'revoked'))$$, '55000', NULL, 'revoking twice is refused');
SELECT throws_ok($$SELECT token_hash FROM public.scorer_invitations$$, '42501', NULL, 'the token hash is not readable');
RESET ROLE;
UPDATE public.scorer_invitations SET expires_at = now() - interval '1 minute' WHERE id = (SELECT id FROM _t WHERE name = 'expired');
SELECT is((SELECT count(*)::int FROM public.scorer_invitations WHERE token_hash = public.scorer_invite_hash((SELECT token FROM _t WHERE name = 'match'))), 1,
  'only the hash of the token is stored');

-- Signed out: the preview names the scope and masks the account.
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT is(public.scorer_invitation_preview((SELECT token FROM _t WHERE name = 'match')) ->> 'for_email', 'i•••@iiitkottayam.ac.in', 'signed out, the account is masked');
SELECT is(public.scorer_invitation_preview(repeat('0', 64)) ->> 'state', 'unavailable', 'an unknown token is unavailable');
RESET ROLE;

-- The wrong account is refused and changes nothing.
SELECT set_config('request.jwt.claim.sub', 'c9400000-0000-4000-8000-000000000003', true);
SET LOCAL ROLE authenticated;
SELECT is(public.scorer_invitation_preview((SELECT token FROM _t WHERE name = 'match')) ->> 'is_for_you', 'false', 'the preview tells another account it is not theirs');
SELECT is(public.accept_scorer_invitation((SELECT token FROM _t WHERE name = 'match')) ->> 'state', 'wrong_account', 'another account cannot accept');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM public.scorer_assignments WHERE user_id = 'c9400000-0000-4000-8000-000000000003'), 0, 'the wrong account gains no assignment');

-- The intended account.
SELECT set_config('request.jwt.claim.sub', 'c9400000-0000-4000-8000-000000000002', true);
SET LOCAL ROLE authenticated;
SELECT is(public.accept_scorer_invitation((SELECT token FROM _t WHERE name = 'revoked')) ->> 'state', 'revoked', 'a revoked invitation is refused');
SELECT is(public.accept_scorer_invitation((SELECT token FROM _t WHERE name = 'expired')) ->> 'state', 'expired', 'an expired invitation is refused');
SELECT is(public.accept_scorer_invitation((SELECT token FROM _t WHERE name = 'match')) ->> 'state', 'accepted', 'the intended account accepts');
SELECT is(public.accept_scorer_invitation((SELECT token FROM _t WHERE name = 'match')) ->> 'state', 'consumed', 'an invitation is used once');
SELECT ok(public.can_score('c9400000-0000-4000-8000-0000000000a1'), 'the accepted match can be scored');
SELECT ok(NOT public.can_score('c9400000-0000-4000-8000-0000000000a2'), 'another match of the season cannot');
SELECT is(public.my_roles(), ARRAY['scorer']::text[], 'the only role granted is scorer');
SELECT is(public.accept_scorer_invitation((SELECT token FROM _t WHERE name = 'season')) ->> 'state', 'accepted', 'a season invitation is accepted');
SELECT ok(public.can_score('c9400000-0000-4000-8000-0000000000a2'), 'then every match of the season can be scored');
RESET ROLE;

SELECT is((SELECT count(*)::int FROM public.audit_log WHERE table_name = 'scorer_invitations'
  AND record_id IN (SELECT id::text FROM _t)), 8, 'creation, revocation, expiry change and both acceptances are audited');

SELECT * FROM finish();
ROLLBACK;
