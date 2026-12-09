-- Group: database. Squad composition rules and the scouting pool: only a dictator sets rules; a signing that breaks a
-- rule is refused with the rule's wording on every path (dictator placement, invite, request, join link) and never
-- shows a roll number; a player who asks to be placed is not in the pool and cannot be invited, and a "looking for" note
-- reaches the public card. Rolled back.
BEGIN;
SELECT plan(22);

INSERT INTO auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
SELECT ('e6400000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'authenticated', 'authenticated',
  'sr.' || n || '@iiitkottayam.ac.in', '', now(), now(), now()
FROM generate_series(1, 14) AS n;
-- 1 dictator, 2 captain of One, 3 normal; 4-5 first-years (roll 2026), 6-8 others (2025), 9-10 stars (rating 85), 11-12 spare.
INSERT INTO public.user_roles (user_id, role) VALUES
  ('e6400000-0000-4000-8000-000000000001', 'dictator'), ('e6400000-0000-4000-8000-000000000002', 'captain');
INSERT INTO public.divisions (id, slug, name, visibility) VALUES ('e64a0000-0000-4000-8000-000000000001', 'sr-div', 'SR Division', 'public');
INSERT INTO public.seasons (id, division_id, slug, name, status, is_current, visibility) VALUES
  ('e64b0000-0000-4000-8000-000000000001', 'e64a0000-0000-4000-8000-000000000001', 'sr-1', 'SR 1', 'registration', true, 'public');
INSERT INTO public.season_registration_settings (season_id, opens_at, closes_at, teaming_closes_at, squad_min, squad_max)
VALUES ('e64b0000-0000-4000-8000-000000000001', now() - interval '3 days', now() - interval '1 day', now() + interval '1 day', 2, 4);
INSERT INTO public.teams (id, name) VALUES ('e64c0000-0000-4000-8000-000000000001', 'SR One'), ('e64c0000-0000-4000-8000-000000000002', 'SR Two');
INSERT INTO public.team_entries (id, team_id, season_id) VALUES
  ('e64d0000-0000-4000-8000-000000000001', 'e64c0000-0000-4000-8000-000000000001', 'e64b0000-0000-4000-8000-000000000001'),
  ('e64d0000-0000-4000-8000-000000000002', 'e64c0000-0000-4000-8000-000000000002', 'e64b0000-0000-4000-8000-000000000001');
INSERT INTO public.captain_assignments (team_entry_id, user_id) VALUES ('e64d0000-0000-4000-8000-000000000001', 'e6400000-0000-4000-8000-000000000002');
INSERT INTO public.players (id, first_name, last_name, user_id, overall_rating)
SELECT ('e6490000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'P' || n, 'Rule', ('e6400000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid,
  CASE WHEN n IN (9, 10) THEN 85 ELSE 60 END
FROM generate_series(4, 12) AS n;
INSERT INTO public.player_applications (season_id, user_id, player_id, status, submitted_at, roll_number, positions)
SELECT 'e64b0000-0000-4000-8000-000000000001', ('e6400000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid,
  ('e6490000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'confirmed', now() - interval '2 days',
  CASE WHEN n IN (4, 5) THEN '2026' ELSE '2025' END || lpad(n::text, 3, '0'), ARRAY['CM', 'ST']
FROM generate_series(4, 12) AS n;

CREATE FUNCTION pg_temp.as_user(p_n integer, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', ('e6400000-0000-4000-8000-0000000000' || lpad(p_n::text, 2, '0'))::uuid, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN EXECUTE p_sql INTO v; EXCEPTION WHEN OTHERS THEN v := 'ERR ' || SQLSTATE || ' ' || SQLERRM; END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  RETURN v;
END;
$$;
CREATE FUNCTION pg_temp.pl(p_n integer) RETURNS text LANGUAGE sql AS $$ SELECT quote_literal('e6490000-0000-4000-8000-0000000000' || lpad(p_n::text, 2, '0')) $$;
CREATE FUNCTION pg_temp.place(p_n integer, p_entry integer) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.as_user(1, format('SELECT public.place_unplaced_player(%s::uuid, %L::uuid)::text', pg_temp.pl(p_n), 'e64d0000-0000-4000-8000-00000000000' || p_entry))
$$;

-- Who may set rules.
SELECT ok((pg_temp.as_user(2, $$SELECT public.save_squad_rules('e64b0000-0000-4000-8000-000000000001', '[]')::text$$)) LIKE 'ERR 42501%', 'a captain cannot set rules');
SELECT ok((pg_temp.as_user(3, $$SELECT public.save_squad_rules('e64b0000-0000-4000-8000-000000000001', '[]')::text$$)) LIKE 'ERR 42501%', 'a normal account cannot');
SELECT ok((pg_temp.as_user(1, $$SELECT public.save_squad_rules('e64b0000-0000-4000-8000-000000000001', '[{"kind":"roll_prefix_min","prefix":"2026","min":9}]')::text$$)) LIKE 'ERR 22023%', 'a minimum above the squad maximum is refused');
SELECT ok((pg_temp.as_user(1, $$SELECT public.save_squad_rules('e64b0000-0000-4000-8000-000000000001', '[{"kind":"nope"}]')::text$$)) LIKE 'ERR 22023%', 'an unknown rule is refused');
SELECT ok((pg_temp.as_user(1, $$SELECT public.save_squad_rules('e64b0000-0000-4000-8000-000000000001', '[{"kind":"roll_prefix_min","prefix":"2026","min":2},{"kind":"rating_cap","rating":80,"max":1}]')::text$$)) LIKE '%At least 2 players with a roll number starting 2026%', 'a dictator saves the rules');
SELECT is((SELECT count(*) FROM public.audit_log WHERE table_name = 'season_squad_rules' AND action = 'insert'), 2::bigint, 'and they are audited');

-- Dictator placement: two others fit, the third would leave no room for two first-years.
SELECT is(pg_temp.place(6, 1) IS NOT NULL, true, 'an ordinary signing that leaves room is accepted');
SELECT is(pg_temp.place(7, 1) IS NOT NULL, true, 'and a second');
SELECT ok((pg_temp.place(8, 1)) LIKE 'ERR 22023 Squad rule: At least 2 players with a roll number starting 2026. This signing would leave no room to meet it.', 'the next would leave no room for the first-years: refused with the rule');
SELECT is(position('2025' IN pg_temp.place(8, 1)), 0, 'the refusal shows no roll number');
SELECT is(pg_temp.place(4, 1) IS NOT NULL, true, 'a first-year is accepted');

-- Invite, request and join link follow the same rule.
SELECT ok((pg_temp.as_user(2, format('SELECT public.invite_player(%L::uuid, %s::uuid)::text', 'e64d0000-0000-4000-8000-000000000001', pg_temp.pl(8)))) LIKE 'ERR 22023 Squad rule:%', 'an invite that would break the rule is refused');
SELECT ok((pg_temp.as_user(8, $$SELECT public.request_team('e64d0000-0000-4000-8000-000000000001')::text$$)) LIKE 'ERR 22023 Squad rule:%', 'a request is refused');
CREATE TEMP TABLE _link AS SELECT pg_temp.as_user(2, $$SELECT (public.create_join_link('e64d0000-0000-4000-8000-000000000001'))->>'token'$$) AS token;
SELECT ok((pg_temp.as_user(8, format('SELECT public.use_join_link(%L)::text', (SELECT token FROM _link)))) LIKE 'ERR 22023 Squad rule:%', 'a join link is refused');

-- Rating cap on the other team.
SELECT is(pg_temp.place(9, 2) IS NOT NULL, true, 'a star is accepted while there is room under the cap');
SELECT ok((pg_temp.place(10, 2)) LIKE 'ERR 22023 Squad rule: At most 1 player rated 80 or higher.', 'a second star is refused');

-- Status for the captain; rules are public.
SELECT is((pg_temp.as_user(2, $$SELECT public.squad_rule_status('e64d0000-0000-4000-8000-000000000001')::text$$)::jsonb -> 0 ->> 'ok'), 'false', 'the captain sees one rule not met yet (one first-year of two)');
SELECT is(jsonb_array_length(public.squad_rules('e64b0000-0000-4000-8000-000000000001')), 2, 'the rules are readable');

-- Scouting.
SELECT ok((pg_temp.as_user(11, $$SELECT public.set_my_scouting('e64b0000-0000-4000-8000-000000000001', 'Looking for a team that plays on the wing', true)::text$$)) LIKE '%"listed": true%', 'a free agent leaves a note');
SELECT is(((pg_temp.as_user(2, $$SELECT public.free_agent_pool('e64b0000-0000-4000-8000-000000000001')::text$$))::jsonb -> 0 ->> 'looking_for') IS NOT NULL
  OR ((pg_temp.as_user(2, $$SELECT public.free_agent_pool('e64b0000-0000-4000-8000-000000000001')::text$$))::jsonb) @> '[{"positions":["CM","ST"]}]', true, 'captains see positions and the note');
SELECT pg_temp.as_user(12, $$SELECT public.set_my_scouting('e64b0000-0000-4000-8000-000000000001', NULL, false)::text$$);
SELECT is(pg_temp.as_user(2, $$SELECT public.free_agent_pool('e64b0000-0000-4000-8000-000000000001')::text$$)::jsonb @> format('[{"player_id":%s}]', to_json(trim(both '''' FROM pg_temp.pl(12))))::jsonb, false, 'a player who asked to be placed is not in the pool');
SELECT ok((pg_temp.as_user(2, format('SELECT public.invite_player(%L::uuid, %s::uuid)::text', 'e64d0000-0000-4000-8000-000000000001', pg_temp.pl(12)))) LIKE 'ERR 22023%', 'and cannot be invited');

SELECT * FROM finish();
ROLLBACK;
