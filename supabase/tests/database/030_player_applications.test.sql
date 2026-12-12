-- Group: database. Player applications (20261209000001): auto-confirmation, the hard close on the server clock, one
-- application per account, the submission time that never changes, form versions an application keeps, private answers,
-- a first-time player with no roster place, and the identity exceptions a dictator resolves. Rolled back.
BEGIN;
SELECT plan(66);

INSERT INTO auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
SELECT ('c3000000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated',
  (ARRAY['ap.boss','ap.new','ap.returning','ap.legacy','ap.dup','ap.unverified','ap.played','ap.captain','ap.late'])[n] || '@iiitkottayam.ac.in', '',
  CASE WHEN n = 6 THEN NULL ELSE now() END, now(), now()
FROM generate_series(1, 9) AS n;
INSERT INTO public.user_roles (user_id, role) VALUES ('c3000000-0000-4000-8000-000000000001', 'dictator'), ('c3000000-0000-4000-8000-000000000008', 'captain');

INSERT INTO public.divisions (id, slug, name, visibility) VALUES ('c3a00000-0000-4000-8000-000000000001', 'ap-div', 'AP Division', 'public');
INSERT INTO public.seasons (id, division_id, slug, name, is_current, visibility) VALUES
  ('c3b00000-0000-4000-8000-000000000001', 'c3a00000-0000-4000-8000-000000000001', 'ap-1', 'AP 1', true, 'public');
INSERT INTO public.season_sections (season_id, section_key, enabled) VALUES ('c3b00000-0000-4000-8000-000000000001', 'registration', true);
INSERT INTO public.hostels (id, division_id, name) VALUES ('c3e00000-0000-4000-8000-000000000001', 'c3a00000-0000-4000-8000-000000000001', 'Block A');
INSERT INTO public.hostels (id, division_id, name, retired_at) VALUES ('c3e00000-0000-4000-8000-000000000002', 'c3a00000-0000-4000-8000-000000000001', 'Old Block', now());
INSERT INTO public.season_registration_settings (season_id, opens_at, closes_at, teaming_closes_at, roll_patterns)
VALUES ('c3b00000-0000-4000-8000-000000000001', now() - interval '1 day', now() + interval '1 day', now() + interval '2 days', ARRAY['20[0-9]{2}[a-z]{3}[0-9]{3,4}']);
INSERT INTO public.registration_form_versions (id, season_id, version, fields, questions) VALUES
  ('c3f00000-0000-4000-8000-000000000001', 'c3b00000-0000-4000-8000-000000000001', 1, (public.registration_form_defaults() -> 'fields') || '{"positions": {"mode": "optional", "label": "Preferred positions"}, "foot": {"mode": "optional", "label": "Preferred foot"}, "jersey": {"mode": "optional", "label": "Preferred jersey number"}}'::jsonb || '{"residence": {"mode": "required", "label": "Residence"}, "hostel": {"mode": "required", "label": "Hostel", "condition": {"field": "residence", "op": "equals", "value": "hostel"}}}'::jsonb,
   '[{"id":"rank","type":"text","label":"Entrance rank","required":true,"pattern":"[0-9]{1,6}","condition":{"field":"roll_number","op":"prefix","value":"2026"}},
     {"id":"shirt","type":"choice","label":"Shirt","required":false,"options":["S","M","L"]}]'::jsonb);
INSERT INTO public.season_rules_versions (id, season_id, version, blocks) VALUES
  ('c3c00000-0000-4000-8000-000000000001', 'c3b00000-0000-4000-8000-000000000001', 1, '[{"id":"a","type":"notice","hidden":false,"tone":"info","body":"Rules"}]');

-- A returning player (linked), a legacy player waiting for ap.legacy's email, and two sharing ap.dup's email.
INSERT INTO public.players (id, first_name, last_name, user_id) VALUES ('c3900000-0000-4000-8000-000000000003', 'Ret', 'Urning', 'c3000000-0000-4000-8000-000000000003');
INSERT INTO public.players (id, first_name, last_name) VALUES
  ('c3900000-0000-4000-8000-000000000004', 'Leg', 'Acy'), ('c3900000-0000-4000-8000-000000000005', 'Dup', 'One'),
  ('c3900000-0000-4000-8000-000000000006', 'Dup', 'Two'), ('c3900000-0000-4000-8000-000000000007', 'Old', 'Timer');
INSERT INTO public.player_link_keys (player_id, email) VALUES
  ('c3900000-0000-4000-8000-000000000004', 'ap.legacy@iiitkottayam.ac.in'),
  ('c3900000-0000-4000-8000-000000000005', 'ap.dup@iiitkottayam.ac.in'), ('c3900000-0000-4000-8000-000000000006', 'ap.dup@iiitkottayam.ac.in');

CREATE FUNCTION pg_temp.as_user(p_n integer, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', ('c3000000-0000-4000-8000-00000000000' || p_n)::uuid, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  EXECUTE p_sql INTO v;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  RAISE;
END;
$$;

CREATE FUNCTION pg_temp.answers(p_extra jsonb DEFAULT '{}') RETURNS text LANGUAGE sql AS $$
  SELECT quote_literal(($j${"phone":"9876543210","residence":"hostel","hostel":"c3e00000-0000-4000-8000-000000000001","foot":"left","positions":["CM"],"jersey":8,"custom":{"rank":"1204","shirt":"M"}}$j$::jsonb || p_extra)::text) || '::jsonb';
$$;
CREATE FUNCTION pg_temp.submit(p_n integer, p_identity text, p_answers text, p_rules text DEFAULT 'c3c00000-0000-4000-8000-000000000001')
RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.as_user(p_n, format('SELECT public.submit_registration(%L, %L::jsonb, %s, %L, %L::jsonb)::text', 'c3b00000-0000-4000-8000-000000000001', p_identity, p_answers, p_rules,
    -- Every applicant sends a complete card (20261231000006).
    '{"rating": 70, "style": "Acrobatic", "stats": {"Pace": 70, "Shooting": 70, "Passing": 70, "Dribbling": 70, "Defending": 70, "Physicality": 70}}'::jsonb
      || jsonb_build_object('portrait', 'https://media.example.org/players/pending/c3000000-0000-4000-8000-00000000000' || p_n || '.png')));
$$;
CREATE FUNCTION pg_temp.state(p_n integer) RETURNS text LANGUAGE sql AS $$
  SELECT status FROM public.player_applications WHERE user_id = ('c3000000-0000-4000-8000-00000000000' || p_n)::uuid;
$$;

-- A first-time player is confirmed at once, with one linked player, no roster place and no role.
SELECT is((pg_temp.submit(2, '{"legal_name":"Nia  Newcomer Rao","roll_number":"2026BCS0042"}', pg_temp.answers()))::jsonb ->> 'status', 'confirmed', 'a first-time applicant is confirmed at submission');
SELECT is((SELECT count(*) FROM public.players WHERE user_id = 'c3000000-0000-4000-8000-000000000002'), 1::bigint, 'one linked player is created');
SELECT is((SELECT first_name || '|' || last_name FROM public.players WHERE user_id = 'c3000000-0000-4000-8000-000000000002'), 'Nia Newcomer|Rao', 'the legal name becomes the player name');
SELECT is((SELECT count(*) FROM public.roster_memberships m JOIN public.players p ON p.id = m.player_id WHERE p.user_id = 'c3000000-0000-4000-8000-000000000002'), 0::bigint, 'and no roster place');
SELECT is((SELECT count(*) FROM public.user_roles WHERE user_id = 'c3000000-0000-4000-8000-000000000002'), 0::bigint, 'and no role');
SELECT is((SELECT phone FROM public.player_applications WHERE user_id = 'c3000000-0000-4000-8000-000000000002'), '+919876543210', 'the phone is stored as E.164');
SELECT is((SELECT roll_number FROM public.account_private_profiles WHERE user_id = 'c3000000-0000-4000-8000-000000000002'), '2026bcs0042', 'the identity is saved, roll number normalised');
SELECT is((SELECT custom ->> 'rank' FROM public.player_applications WHERE user_id = 'c3000000-0000-4000-8000-000000000002'), '1204', 'custom answers are stored by id');
SELECT is((SELECT form_version_id FROM public.player_applications WHERE user_id = 'c3000000-0000-4000-8000-000000000002'), 'c3f00000-0000-4000-8000-000000000001'::uuid, 'the application keeps its form version');

-- A retried submission leaves one application and one player.
SELECT throws_ok($$SELECT pg_temp.submit(2, '{}', pg_temp.answers())$$, '22023', 'You are already registered; edit your registration instead', 'a second submission is refused');
SELECT is((SELECT count(*) FROM public.player_applications WHERE user_id = 'c3000000-0000-4000-8000-000000000002'), 1::bigint, 'there is still one application');
SELECT is((SELECT count(*) FROM public.players WHERE user_id = 'c3000000-0000-4000-8000-000000000002'), 1::bigint, 'and one player');

-- A returning player confirms without retyping the identity.
SELECT is((pg_temp.submit(3, '{"legal_name":"Ret Urning","roll_number":"1999bcs0001"}', pg_temp.answers('{"custom":{}}')))::jsonb ->> 'status', 'refused', 'a roll number outside the allowed pattern is refused');
SELECT ok((SELECT refusal_reason LIKE '%roll numbers%' FROM public.player_applications WHERE user_id = 'c3000000-0000-4000-8000-000000000003'), 'with the reason shown');
SELECT is((SELECT count(*) FROM public.account_private_profiles WHERE user_id = 'c3000000-0000-4000-8000-000000000003'), 0::bigint, 'a refused applicant saves no identity, so they can correct it');
SELECT is((pg_temp.submit(3, '{"legal_name":"Ret Urning","roll_number":"2025bcs0001"}', pg_temp.answers()))::jsonb ->> 'status', 'confirmed', 'a corrected resubmission is confirmed with the existing player');
SELECT is((SELECT player_id FROM public.player_applications WHERE user_id = 'c3000000-0000-4000-8000-000000000003'), 'c3900000-0000-4000-8000-000000000003'::uuid, 'using the linked player');
SELECT is((SELECT count(*) FROM public.players WHERE user_id = 'c3000000-0000-4000-8000-000000000003'), 1::bigint, 'and no duplicate');

-- Identity paths.
SELECT is((pg_temp.submit(4, '{"legal_name":"Leg Acy","roll_number":"2025bcs0100"}', pg_temp.answers()))::jsonb ->> 'status', 'confirmed', 'a unique legacy email match links the existing player');
SELECT is((SELECT id FROM public.players WHERE user_id = 'c3000000-0000-4000-8000-000000000004'), 'c3900000-0000-4000-8000-000000000004'::uuid, 'the legacy player, not a new one');
SELECT is((pg_temp.submit(5, '{"legal_name":"Dup Person","roll_number":"2025bcs0101"}', pg_temp.answers()))::jsonb ->> 'status', 'review', 'an ambiguous legacy match goes to review');
SELECT is((SELECT count(*) FROM public.players WHERE user_id = 'c3000000-0000-4000-8000-000000000005'), 0::bigint, 'creating no duplicate player');
SELECT is((pg_temp.submit(7, '{"legal_name":"Old Timer","roll_number":"2025bcs0102","played_before":{"season":"2024","team":"Reds"}}', pg_temp.answers()))::jsonb ->> 'status', 'review', 'a player who played before without a match goes to review');
SELECT is((SELECT details ->> 'team' FROM public.application_identity_requests WHERE user_id = 'c3000000-0000-4000-8000-000000000007'), 'Reds', 'with what they said privately');
SELECT throws_ok($$SELECT pg_temp.submit(6, '{"legal_name":"Un Verified","roll_number":"2025bcs0103"}', pg_temp.answers())$$, '22023', 'Verify your email address before registering', 'an unverified account cannot register');
SELECT is((pg_temp.submit(9, '{"legal_name":"Same Roll","roll_number":"2025bcs0100"}', pg_temp.answers()))::jsonb ->> 'status', 'review', 'a roll number held by another account goes to review');

-- Form rules, enforced by the database.
SELECT throws_ok($$SELECT pg_temp.submit(8, '{"legal_name":"Cap Tain","roll_number":"2025bcs0104"}', pg_temp.answers('{"phone":"12345"}'))$$, '22023', 'Enter a 10-digit Indian mobile number', 'a bad phone is refused with the dictator''s message');
SELECT throws_ok($$SELECT pg_temp.submit(8, '{"legal_name":"Cap Tain","roll_number":"2025bcs0104"}', pg_temp.answers('{"phone":null}'))$$, '22023', 'Mobile number is required', 'a required field cannot be empty');
SELECT throws_ok($$SELECT pg_temp.submit(8, '{"legal_name":"Cap Tain","roll_number":"2025bcs0104"}', pg_temp.answers('{"hostel":null}'))$$, '22023', 'Hostel is required', 'hostel is required for hostel residents');
SELECT throws_ok($$SELECT pg_temp.submit(8, '{"legal_name":"Cap Tain","roll_number":"2025bcs0104"}', pg_temp.answers('{"hostel":"c3e00000-0000-4000-8000-000000000002"}'))$$, '22023', 'Choose a hostel from the list', 'a retired hostel cannot be chosen');
SELECT throws_ok($$SELECT pg_temp.submit(8, '{"legal_name":"Cap Tain","roll_number":"2025bcs0104"}', pg_temp.answers('{"custom":{"shirt":"XXL"}}'))$$, '22023', 'Choose one of the options for Shirt', 'a choice must be one of the options');
SELECT throws_ok($$SELECT pg_temp.submit(8, '{"legal_name":"Cap Tain","roll_number":"2026bcs0104"}', pg_temp.answers('{"custom":{}}'))$$, '22023', 'Entrance rank is required', 'a question conditional on the roll number is required for 2026 roll numbers');
SELECT throws_ok($$SELECT pg_temp.submit(8, '{"legal_name":"Cap Tain","roll_number":"2026bcs0104"}', pg_temp.answers('{"custom":{"rank":"abc"}}'))$$, '22023', 'Check entrance rank', 'and its pattern is enforced');
SELECT throws_ok($$SELECT pg_temp.submit(8, '{"legal_name":"Cap Tain","roll_number":"2025bcs0104"}', pg_temp.answers(), 'c3c00000-0000-4000-8000-0000000000ff')$$, '22023', 'The rules were updated. Read and accept the latest version to continue', 'an old rules version must be accepted again');
SELECT is((SELECT count(*) FROM public.player_applications WHERE user_id = 'c3000000-0000-4000-8000-000000000008'), 0::bigint, 'a refused submission leaves nothing behind');
SELECT is((pg_temp.submit(8, '{"legal_name":"Cap Tain","roll_number":"2025bcs0104"}', pg_temp.answers('{"residence":"day_scholar","hostel":"c3e00000-0000-4000-8000-000000000001","custom":{"rank":"9"}}')))::jsonb ->> 'status', 'confirmed', 'a day scholar is confirmed');
SELECT is((SELECT hostel_id::text FROM public.player_applications WHERE user_id = 'c3000000-0000-4000-8000-000000000008'), NULL, 'whose hostel is stored null because the field is hidden for them');
SELECT is((SELECT custom::text FROM public.player_applications WHERE user_id = 'c3000000-0000-4000-8000-000000000008'), '{}', 'and a question whose condition is not met is not stored');

-- Edits keep the submission time; the server clock closes registration.
ALTER TABLE public.player_applications DISABLE TRIGGER player_applications_submitted_at_fixed;
UPDATE public.player_applications SET submitted_at = now() - interval '3 hours' WHERE user_id = 'c3000000-0000-4000-8000-000000000002';
ALTER TABLE public.player_applications ENABLE TRIGGER player_applications_submitted_at_fixed;
SELECT lives_ok($$SELECT pg_temp.as_user(2, $q$SELECT public.update_my_registration('c3b00000-0000-4000-8000-000000000001', '{"phone":"9123456789","residence":"day_scholar","foot":"right","positions":["CM"],"jersey":8,"custom":{"rank":"1"}}'::jsonb)::text$q$)$$, 'an applicant edits while registration is open');
SELECT is((SELECT phone FROM public.player_applications WHERE user_id = 'c3000000-0000-4000-8000-000000000002'), '+919123456789', 'the edit is stored');
SELECT ok((SELECT submitted_at < now() - interval '2 hours' FROM public.player_applications WHERE user_id = 'c3000000-0000-4000-8000-000000000002'), 'and the submission time is unchanged');
SELECT throws_ok($$UPDATE public.player_applications SET submitted_at = now() WHERE user_id = 'c3000000-0000-4000-8000-000000000002'$$, '42501', NULL, 'no one can move the submission time');

UPDATE public.season_registration_settings SET opens_at = now() - interval '2 days', closes_at = now() - interval '1 second' WHERE season_id = 'c3b00000-0000-4000-8000-000000000001';
SELECT throws_ok($$SELECT pg_temp.submit(9, '{}', pg_temp.answers())$$, '22023', 'Registration has closed', 'a submission after the close is refused');
SELECT throws_ok($$SELECT pg_temp.as_user(2, $q$SELECT public.update_my_registration('c3b00000-0000-4000-8000-000000000001', '{"phone":"9123456789"}'::jsonb)::text$q$)$$, '22023', 'Registration has closed', 'an edit after the close is refused');
SELECT throws_ok($$SELECT pg_temp.as_user(9, $q$SELECT public.save_application_draft('c3b00000-0000-4000-8000-000000000001', '{}', '{}')::text$q$)$$, '22023', 'Registration has closed', 'and so is a draft');
SELECT is(pg_temp.state(5), 'review', 'an application already in review stays registered');

-- A dictator resolves exceptions after the close.
SELECT throws_ok($$SELECT pg_temp.as_user(2, $q$SELECT public.resolve_identity_request((SELECT id FROM public.application_identity_requests LIMIT 1), 'refuse')::text$q$)$$, '42501', NULL, 'an applicant cannot resolve a request');
SELECT lives_ok($$SELECT pg_temp.as_user(1, $q$SELECT public.resolve_identity_request((SELECT id FROM public.application_identity_requests WHERE user_id = 'c3000000-0000-4000-8000-000000000005'), 'link', 'c3900000-0000-4000-8000-000000000005')::text$q$)$$, 'a dictator links an ambiguous match after the close');
SELECT is(pg_temp.state(5), 'confirmed', 'which confirms the application');
SELECT is((SELECT user_id FROM public.players WHERE id = 'c3900000-0000-4000-8000-000000000005'), 'c3000000-0000-4000-8000-000000000005'::uuid, 'and links that player to the account');
SELECT lives_ok($$SELECT pg_temp.as_user(1, $q$SELECT public.resolve_identity_request((SELECT id FROM public.application_identity_requests WHERE user_id = 'c3000000-0000-4000-8000-000000000007'), 'new')::text$q$)$$, 'a dictator creates a player for a player who played before');
SELECT is((SELECT count(*) FROM public.roster_memberships WHERE player_id IN (SELECT id FROM public.players WHERE user_id IN ('c3000000-0000-4000-8000-000000000005', 'c3000000-0000-4000-8000-000000000007'))), 0::bigint, 'with no roster place');
SELECT lives_ok($$SELECT pg_temp.as_user(1, $q$SELECT public.resolve_identity_request((SELECT id FROM public.application_identity_requests WHERE user_id = 'c3000000-0000-4000-8000-000000000009'), 'refuse')::text$q$)$$, 'a dictator refuses a roll-number conflict');
SELECT is(pg_temp.state(9), 'refused', 'which refuses that application');

-- Identity corrections go to the dictator and change nothing until approved.
SELECT lives_ok($$SELECT pg_temp.as_user(2, $q$SELECT public.request_identity_change('Nia N. Rao', '2026BCS0043')::text$q$)$$, 'a player requests a correction');
SELECT is((SELECT roll_number FROM public.account_private_profiles WHERE user_id = 'c3000000-0000-4000-8000-000000000002'), '2026bcs0042', 'eligibility keeps the verified roll number until approval');
SELECT lives_ok($$SELECT pg_temp.as_user(1, $q$SELECT public.resolve_identity_request((SELECT id FROM public.application_identity_requests WHERE kind = 'correction'), 'approve')::text$q$)$$, 'a dictator approves it');
SELECT is((SELECT roll_number FROM public.account_private_profiles WHERE user_id = 'c3000000-0000-4000-8000-000000000002'), '2026bcs0043', 'and the stored identity changes');

-- Privacy and withdrawal.
SELECT is(pg_temp.as_user(8, 'SELECT count(*) FROM public.player_applications'), '1', 'a captain sees only their own application, never another player''s answers');
SELECT is(pg_temp.as_user(2, 'SELECT count(*) FROM public.account_private_profiles'), '1', 'a player sees only their own private identity');
SELECT is(pg_temp.as_user(1, 'SELECT count(*) FROM public.player_applications'), '7', 'a dictator sees every application');
SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT count(*) FROM public.player_applications$$, '42501', NULL, 'a visitor sees none');
RESET ROLE;
SELECT throws_ok($$SELECT pg_temp.as_user(2, $q$UPDATE public.player_applications SET status = 'confirmed'$q$)$$, '42501', NULL, 'an applicant cannot write their own status');
SELECT lives_ok($$SELECT pg_temp.as_user(8, $q$SELECT public.withdraw_registration('c3b00000-0000-4000-8000-000000000001')::text$q$)$$, 'an applicant may withdraw, even after the close');
SELECT is(pg_temp.state(8), 'withdrawn', 'which marks the application withdrawn');
SELECT throws_ok($$SELECT pg_temp.as_user(8, $q$SELECT public.withdraw_registration('c3b00000-0000-4000-8000-000000000001')::text$q$)$$, 'P0002', NULL, 'and cannot be repeated');

SELECT * FROM finish();
ROLLBACK;
