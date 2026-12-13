-- Group: database. A news article needs a cover (SL-131): an editor or a dictator cannot insert or edit an article
-- without one (23514); with a cover it is stored; an article stored earlier stays readable until it is edited; a
-- role with no write access is still refused with 42501, not told about the cover. Rolled back.
BEGIN;
SELECT plan(9);

INSERT INTO auth.users (id, aud, role, email, encrypted_password, created_at, updated_at) VALUES
  ('e3000000-0000-4000-8000-000000000a01', 'authenticated', 'authenticated', 'cover.editor@iiitkottayam.ac.in', '', now(), now()),
  ('e3000000-0000-4000-8000-000000000a02', 'authenticated', 'authenticated', 'cover.dictator@iiitkottayam.ac.in', '', now(), now()),
  ('e3000000-0000-4000-8000-000000000a03', 'authenticated', 'authenticated', 'cover.normal@iiitkottayam.ac.in', '', now(), now());
INSERT INTO public.user_roles (user_id, role) VALUES
  ('e3000000-0000-4000-8000-000000000a01', 'editor'), ('e3000000-0000-4000-8000-000000000a02', 'dictator');
-- An article from before the rule, with no cover.
INSERT INTO public.newsletter (id, title, summary) VALUES ('e3000000-0000-4000-8000-0000000000b1', 'Old article', 'x');

CREATE FUNCTION pg_temp.as_user(p_user text, p_sql text)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', p_user, true);
  SET LOCAL ROLE authenticated;
  EXECUTE p_sql INTO v;
  RESET ROLE;
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RAISE;
END;
$$;

SELECT throws_ok($$ SELECT pg_temp.as_user('e3000000-0000-4000-8000-000000000a01', 'INSERT INTO public.newsletter (title, summary) VALUES (''No cover'', ''x'') RETURNING id::text') $$,
  '23514', 'An article needs a cover image', 'an editor cannot publish without a cover');
SELECT throws_ok($$ SELECT pg_temp.as_user('e3000000-0000-4000-8000-000000000a01', 'INSERT INTO public.newsletter (title, summary, image_url) VALUES (''Blank'', ''x'', ''  '') RETURNING id::text') $$,
  '23514', 'An article needs a cover image', 'a blank cover is no cover');
SELECT lives_ok($$ SELECT pg_temp.as_user('e3000000-0000-4000-8000-000000000a01', 'INSERT INTO public.newsletter (title, summary, image_url) VALUES (''With cover'', ''x'', ''https://example.test/c.png'') RETURNING id::text') $$,
  'an editor publishes with a cover');
SELECT lives_ok($$ SELECT pg_temp.as_user('e3000000-0000-4000-8000-000000000a02', 'INSERT INTO public.newsletter (title, summary, image_url) VALUES (''Dictator piece'', ''x'', ''https://example.test/d.png'') RETURNING id::text') $$,
  'a dictator publishes with a cover');
SELECT throws_ok($$ SELECT pg_temp.as_user('e3000000-0000-4000-8000-000000000a02', 'INSERT INTO public.newsletter (title, summary) VALUES (''Dictator no cover'', ''x'') RETURNING id::text') $$,
  '23514', NULL, 'a dictator cannot publish without a cover either');
SELECT is((SELECT count(*)::int FROM public.newsletter WHERE title IN ('No cover', 'Blank', 'Dictator no cover')), 0, 'refused articles store nothing');
SELECT throws_ok($$ SELECT pg_temp.as_user('e3000000-0000-4000-8000-000000000a03', 'INSERT INTO public.newsletter (title, summary) VALUES (''User post'', ''x'') RETURNING id::text') $$,
  '42501', NULL, 'a normal account is refused for its role, not for the cover');
SELECT is((SELECT image_url FROM public.newsletter WHERE id = 'e3000000-0000-4000-8000-0000000000b1'), NULL, 'an article stored before the rule is kept as it was');
SELECT throws_ok($$ SELECT pg_temp.as_user('e3000000-0000-4000-8000-000000000a02', 'UPDATE public.newsletter SET title = ''Old article, edited'' WHERE id = ''e3000000-0000-4000-8000-0000000000b1'' RETURNING id::text') $$,
  '23514', NULL, 'editing an old article needs a cover');

SELECT * FROM finish();
ROLLBACK;
