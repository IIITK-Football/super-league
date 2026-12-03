-- Group: database. A linked player edits their own card (20261209000006): display name, rating, stats, foot, play style and
-- portrait; everything else is refused, bad values change nothing, and each change is audited. Rolled back.
BEGIN;
SELECT plan(17);

INSERT INTO auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
SELECT ('c3300000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated',
  (ARRAY['se.one','se.two','se.free'])[n] || '@iiitkottayam.ac.in', '', now(), now(), now() FROM generate_series(1, 3) AS n;
INSERT INTO public.players (id, first_name, last_name, overall_rating, attributes, user_id) VALUES
  ('c3390000-0000-4000-8000-000000000001', 'Self', 'One', 60, '{"stats": {"Pace": {"total": 50, "detail": 1}}, "keep": 1}', 'c3300000-0000-4000-8000-000000000001'),
  ('c3390000-0000-4000-8000-000000000002', 'Self', 'Two', 61, '{}', 'c3300000-0000-4000-8000-000000000002');

CREATE FUNCTION pg_temp.as_user(p_n integer, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', ('c3300000-0000-4000-8000-00000000000' || p_n)::uuid, 'role', 'authenticated')::text, true);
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
CREATE FUNCTION pg_temp.edit(p_n integer, p_args text) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.as_user(p_n, 'SELECT public.update_my_player(' || p_args || ')::text');
$$;

SELECT lives_ok($$SELECT pg_temp.edit(1, $a$NULL, ' Sel  Fie ', 72, '{"Pace": 88, "Shooting": 70, "Defending": null}', 'Both', 'Power Shot'$a$)$$, 'a linked player edits their own card');
SELECT is((SELECT display_name FROM public.players WHERE id = 'c3390000-0000-4000-8000-000000000001'), 'Sel Fie', 'the display name is tidied');
SELECT is((SELECT overall_rating FROM public.players WHERE id = 'c3390000-0000-4000-8000-000000000001'), 72, 'the rating is saved');
SELECT is((SELECT attributes FROM public.players WHERE id = 'c3390000-0000-4000-8000-000000000001'),
  '{"keep": 1, "bio": {"preferredFoot": "Both"}, "stats": {"Pace": {"total": 88, "detail": 1}, "Shooting": {"total": 70}}, "playStyle": "Power Shot"}'::jsonb,
  'stats, foot and play style are saved, and every other key is kept');
SELECT is((SELECT first_name || last_name FROM public.players WHERE id = 'c3390000-0000-4000-8000-000000000001'), 'SelfOne', 'the identity name is untouched');
SELECT throws_ok($$SELECT pg_temp.edit(1, $a$NULL, NULL, 100, '{}', NULL, NULL$a$)$$, '22023', 'Overall rating is 1 to 99', 'a rating out of range is refused');
SELECT throws_ok($$SELECT pg_temp.edit(1, $a$NULL, NULL, 70, '{"Pace": 150}', NULL, NULL$a$)$$, '22023', NULL, 'a stat out of range is refused');
SELECT throws_ok($$SELECT pg_temp.edit(1, $a$NULL, NULL, 70, '{"Luck": 50}', NULL, NULL$a$)$$, '22023', 'Luck is not a card stat', 'an unknown stat is refused');
SELECT throws_ok($$SELECT pg_temp.edit(1, $a$NULL, NULL, 70, '{}', NULL, 'Not A Style'$a$)$$, NULL, NULL, 'a play style outside the catalog is refused');
SELECT throws_ok($$SELECT pg_temp.edit(1, $a$NULL, 'x', 70, '{}', NULL, NULL$a$)$$, '22023', NULL, 'a one-letter display name is refused');
SELECT is((SELECT overall_rating FROM public.players WHERE id = 'c3390000-0000-4000-8000-000000000001'), 72, 'a refused edit changes nothing');
SELECT throws_ok($$SELECT pg_temp.edit(1, $a$'https://m.example/players/c3390000-0000-4000-8000-000000000002.png', NULL, 72, '{}', NULL, NULL$a$)$$, '22023', NULL, 'another player''s portrait is refused');
SELECT throws_ok($$SELECT pg_temp.edit(3, $a$NULL, NULL, 70, '{}', NULL, NULL$a$)$$, '42501', NULL, 'an account without a player is refused');
SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT public.update_my_player(NULL, NULL, 70, '{}', NULL, NULL)$$, '42501', NULL, 'a visitor is refused');
RESET ROLE;
SELECT throws_ok($$SELECT pg_temp.as_user(1, $q$UPDATE public.players SET jersey = 1$q$)$$, NULL, NULL, 'and there is no direct table write');
SELECT is((SELECT count(*) FROM public.audit_log WHERE table_name = 'players' AND record_id = 'c3390000-0000-4000-8000-000000000001' AND actor_id = 'c3300000-0000-4000-8000-000000000001' AND changes ? 'overall_rating')::integer, 1, 'the change is audited once, with the player as actor');
SELECT is((SELECT count(*) FROM public.audit_log WHERE table_name = 'players' AND record_id = 'c3390000-0000-4000-8000-000000000001' AND changes::text ILIKE '%@iiitkottayam%')::integer, 0, 'with no email in it');

SELECT * FROM finish();
ROLLBACK;
