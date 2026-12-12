-- Group: database. Every FUT detail is mandatory at registration (20261231000008): position, foot and jersey are
-- required whatever the form version says; a first-time applicant sends a complete card (portrait, foot, play style,
-- rating, six stats) or nothing is stored; a returning player sends only what their card lacks; a claimer's card waits on
-- the application and lands on the player the organiser links; bad values and another account's portrait are refused;
-- a player cannot clear a part of their card; a dictator cannot relax the FUT fields. Rolled back.
BEGIN;
SELECT plan(25);

INSERT INTO auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
SELECT ('c1010000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated',
  (ARRAY['fc.boss','fc.new','fc.returning','fc.claimer','fc.other'])[n] || '@iiitkottayam.ac.in', '', now(), now(), now()
FROM generate_series(1, 5) AS n;
INSERT INTO public.user_roles (user_id, role) VALUES ('c1010000-0000-4000-8000-000000000001', 'dictator');

INSERT INTO public.divisions (id, slug, name, visibility) VALUES ('c101a000-0000-4000-8000-000000000001', 'fc-div', 'FC Division', 'public');
INSERT INTO public.seasons (id, division_id, slug, name, is_current, visibility) VALUES
  ('c101b000-0000-4000-8000-000000000001', 'c101a000-0000-4000-8000-000000000001', 'fc-1', 'FC 1', true, 'public');
INSERT INTO public.season_sections (season_id, section_key, enabled) VALUES ('c101b000-0000-4000-8000-000000000001', 'registration', true);
INSERT INTO public.hostels (id, division_id, name) VALUES ('c101e000-0000-4000-8000-000000000001', 'c101a000-0000-4000-8000-000000000001', 'Block A');
INSERT INTO public.season_registration_settings (season_id, opens_at, closes_at)
VALUES ('c101b000-0000-4000-8000-000000000001', now() - interval '1 day', now() + interval '1 day');
-- An old published version: the FUT fields optional, the jersey hidden and the foot behind a condition.
INSERT INTO public.registration_form_versions (id, season_id, version, fields, questions) VALUES
  ('c101f000-0000-4000-8000-000000000001', 'c101b000-0000-4000-8000-000000000001', 1, (public.registration_form_defaults() -> 'fields')
    || '{"positions": {"mode": "optional", "label": "Preferred positions"}, "jersey": {"mode": "hidden", "label": "Jersey"},
         "foot": {"mode": "optional", "label": "Foot", "condition": {"field": "phone", "op": "equals", "value": "never"}}}'::jsonb, '[]');

-- A returning player whose card lacks only the rating and the portrait; an unlinked player a claimer names.
INSERT INTO public.players (id, first_name, last_name, user_id, attributes) VALUES ('c1019000-0000-4000-8000-000000000003', 'Ret', 'Urning', 'c1010000-0000-4000-8000-000000000003',
  '{"playStyle": "Acrobatic", "bio": {"preferredFoot": "Left"}, "stats": {"Pace": {"total": 70}, "Shooting": {"total": 71}, "Passing": {"total": 72}, "Dribbling": {"total": 73}, "Defending": {"total": 74}, "Physicality": {"total": 75}}}');
INSERT INTO public.players (id, first_name, last_name) VALUES ('c1019000-0000-4000-8000-000000000004', 'Old', 'Claim');

CREATE FUNCTION pg_temp.as_user(p_n integer, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', ('c1010000-0000-4000-8000-00000000000' || p_n)::uuid, 'role', 'authenticated')::text, true);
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
CREATE FUNCTION pg_temp.answers(p_extra jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql AS $$
  SELECT '{"phone":"9876543210","hostel":"c101e000-0000-4000-8000-000000000001","foot":"right","positions":["CM"],"jersey":8}'::jsonb || p_extra;
$$;
CREATE FUNCTION pg_temp.card(p_n integer, p_drop text DEFAULT NULL) RETURNS jsonb LANGUAGE sql AS $$
  SELECT ('{"rating": 77, "style": "Acrobatic", "stats": {"Pace": 80, "Shooting": 61, "Passing": 62, "Dribbling": 63, "Defending": 64, "Physicality": 65}}'::jsonb
    || jsonb_build_object('portrait', 'https://media-players.example.org/players/pending/c1010000-0000-4000-8000-00000000000' || p_n || '.png')) - COALESCE(p_drop, '');
$$;
CREATE FUNCTION pg_temp.submit(p_n integer, p_identity jsonb, p_answers jsonb, p_card jsonb) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.as_user(p_n, format('SELECT public.submit_registration(%L, %L::jsonb, %L::jsonb, NULL, %L::jsonb)::text',
    'c101b000-0000-4000-8000-000000000001', p_identity, p_answers, p_card));
$$;

-- The public form shows the three FUT fields as required, with no condition.
SELECT is((SELECT (public.registration_form('c101b000-0000-4000-8000-000000000001') -> 'fields') -> 'jersey' ->> 'mode'), 'required', 'a hidden jersey is shown as required');
SELECT ok(NOT ((public.registration_form('c101b000-0000-4000-8000-000000000001') -> 'fields') -> 'foot') ? 'condition', 'the foot loses its condition');

-- The old version's optional fields are still required.
SELECT throws_ok($$SELECT pg_temp.submit(2, '{"legal_name":"Nia New","roll_number":"2026bcs0001"}', pg_temp.answers() - 'jersey', pg_temp.card(2))$$,
  '22023', 'Jersey is required', 'the jersey is required although the version hides it');
SELECT throws_ok($$SELECT pg_temp.submit(2, '{"legal_name":"Nia New","roll_number":"2026bcs0001"}', pg_temp.answers() - 'positions', pg_temp.card(2))$$,
  '22023', 'Preferred positions is required', 'a position is required although the version makes it optional');

-- A first-time applicant without a full card is refused, and nothing is created.
SELECT throws_ok($$SELECT pg_temp.submit(2, '{"legal_name":"Nia New","roll_number":"2026bcs0001"}', pg_temp.answers(), NULL)$$,
  '22023', 'Your card is missing: portrait, play style, overall rating, Pace, Shooting, Passing, Dribbling, Defending, Physicality', 'no card: every missing part is named');
SELECT throws_ok($$SELECT pg_temp.submit(2, '{"legal_name":"Nia New","roll_number":"2026bcs0001"}', pg_temp.answers(), pg_temp.card(2, 'portrait'))$$,
  '22023', 'Your card is missing: portrait', 'the portrait is required');
SELECT throws_ok($$SELECT pg_temp.submit(2, '{"legal_name":"Nia New","roll_number":"2026bcs0001"}', pg_temp.answers(), pg_temp.card(2) #- '{stats,Defending}')$$,
  '22023', 'Your card is missing: Defending', 'every stat is required');
SELECT is((SELECT count(*) FROM public.players WHERE user_id = 'c1010000-0000-4000-8000-000000000002'), 0::bigint, 'a refused submission creates no player');
SELECT is((SELECT count(*) FROM public.player_applications WHERE user_id = 'c1010000-0000-4000-8000-000000000002'), 0::bigint, 'and no application');

-- Bad values and someone else's portrait are refused.
SELECT throws_ok($$SELECT pg_temp.submit(2, '{"legal_name":"Nia New","roll_number":"2026bcs0001"}', pg_temp.answers(), pg_temp.card(2) || '{"rating": 120}')$$,
  '22023', 'Overall rating is 1 to 99', 'a rating over 99 is refused');
SELECT throws_ok($$SELECT pg_temp.submit(2, '{"legal_name":"Nia New","roll_number":"2026bcs0001"}', pg_temp.answers(), pg_temp.card(2) || '{"style": "Teleport"}')$$,
  '22023', 'Choose a play style from the list', 'an unknown play style is refused');
SELECT throws_ok($$SELECT pg_temp.submit(2, '{"legal_name":"Nia New","roll_number":"2026bcs0001"}', pg_temp.answers(), pg_temp.card(5))$$,
  '22023', 'Use a portrait uploaded for your own card', 'another account''s portrait is refused');

-- With the full card the player is created complete; the form's foot fills the card's.
SELECT is((pg_temp.submit(2, '{"legal_name":"Nia New","roll_number":"2026bcs0001"}', pg_temp.answers(), pg_temp.card(2)))::jsonb ->> 'status', 'confirmed', 'a complete card registers');
SELECT is((SELECT overall_rating FROM public.players WHERE user_id = 'c1010000-0000-4000-8000-000000000002'), 77, 'the rating is on the player');
SELECT is((SELECT attributes ->> 'playStyle' FROM public.players WHERE user_id = 'c1010000-0000-4000-8000-000000000002'), 'Acrobatic', 'the play style is on the player');
SELECT is((SELECT attributes #>> '{bio,preferredFoot}' FROM public.players WHERE user_id = 'c1010000-0000-4000-8000-000000000002'), 'Right', 'the form''s foot is on the card');
SELECT is((SELECT public.registration_card_gaps(id, '{}') FROM public.players WHERE user_id = 'c1010000-0000-4000-8000-000000000002'), '{}'::text[], 'nothing on the card is missing');

-- A returning player sends only what the card lacks.
SELECT throws_ok($$SELECT pg_temp.submit(3, '{"legal_name":"Ret Urning","roll_number":"2026bcs0003"}', pg_temp.answers(), '{"rating": 70}'::jsonb)$$,
  '22023', 'Your card is missing: portrait', 'a returning player still needs the missing portrait');
SELECT is((pg_temp.submit(3, '{"legal_name":"Ret Urning","roll_number":"2026bcs0003"}', pg_temp.answers(),
  jsonb_build_object('rating', 70, 'portrait', 'https://media-players.example.org/players/c1019000-0000-4000-8000-000000000003.png')))::jsonb ->> 'status', 'confirmed', 'and registers once it is sent');
SELECT is((SELECT attributes #>> '{bio,preferredFoot}' FROM public.players WHERE id = 'c1019000-0000-4000-8000-000000000003'), 'Left', 'the card''s own foot is kept');

-- A claimer's card waits on the application and lands on the player the organiser links.
SELECT is((pg_temp.submit(4, '{"legal_name":"Old Claim","roll_number":"2026bcs0004","played_before":{"player_id":"c1019000-0000-4000-8000-000000000004"}}', pg_temp.answers(), pg_temp.card(4)))::jsonb ->> 'status',
  'review', 'a claimer waits for an organiser');
SELECT lives_ok(format($q$SELECT pg_temp.as_user(1, 'SELECT public.resolve_identity_request(''%s'', ''link'')::text')$q$,
  (SELECT id FROM public.application_identity_requests WHERE user_id = 'c1010000-0000-4000-8000-000000000004')), 'the organiser links the claimed player');
SELECT is((SELECT overall_rating || '|' || (attributes #>> '{stats,Pace,total}') FROM public.players WHERE id = 'c1019000-0000-4000-8000-000000000004'), '77|80', 'the linked player gets the card');

-- A player cannot clear a part of their card.
SELECT throws_ok($$SELECT pg_temp.as_user(2, 'SELECT public.update_my_player(NULL, NULL, 77, NULL, ''Right'', ''Acrobatic'')::text')$$,
  '22023', 'Every part of your card is required; change it instead of clearing it', 'the portrait cannot be cleared');

-- A dictator cannot put a condition on a FUT field.
SELECT throws_ok($$SELECT pg_temp.as_user(1, format('SELECT public.save_registration_form_draft(%L, %L::jsonb, ''[]''::jsonb)::text', 'c101b000-0000-4000-8000-000000000001',
  (public.registration_form_defaults() -> 'fields') || '{"foot": {"mode": "required", "label": "Foot", "condition": {"field": "phone", "op": "equals", "value": "x"}}}'::jsonb))$$,
  '22023', 'Positions, preferred foot and jersey number are always asked', 'a condition on a FUT field is refused');

SELECT * FROM finish();
ROLLBACK;
