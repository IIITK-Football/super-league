-- Group: database (rosters). A dictator deletes a registered team that has no fixtures (SL-130): the team's season
-- entry goes with its roster places, captain, offers, join links and group place; a team with any fixture (played or
-- scheduled) is refused; a captain, scorer or normal user is refused; another season's entry of the same club and
-- every player identity survive; the audit history records it. Rolled back.
BEGIN;
SELECT plan(22);

CREATE TEMP TABLE _w AS
SELECT s.id AS season_id, s.division_id
FROM public.seasons s JOIN public.divisions d ON d.id = s.division_id AND d.slug = 'ridge-cup' WHERE s.is_current;
GRANT SELECT ON _w TO authenticated;

INSERT INTO auth.users (id, aud, role, email, encrypted_password, created_at, updated_at) VALUES
  ('e2000000-0000-4000-8000-000000000a01', 'authenticated', 'authenticated', 'del.dictator@iiitkottayam.ac.in', '', now(), now()),
  ('e2000000-0000-4000-8000-000000000a02', 'authenticated', 'authenticated', 'del.captain@iiitkottayam.ac.in', '', now(), now()),
  ('e2000000-0000-4000-8000-000000000a03', 'authenticated', 'authenticated', 'del.scorer@iiitkottayam.ac.in', '', now(), now()),
  ('e2000000-0000-4000-8000-000000000a04', 'authenticated', 'authenticated', 'del.normal@iiitkottayam.ac.in', '', now(), now());
INSERT INTO public.user_roles (user_id, role) VALUES
  ('e2000000-0000-4000-8000-000000000a01', 'dictator'),
  ('e2000000-0000-4000-8000-000000000a02', 'captain'),
  ('e2000000-0000-4000-8000-000000000a03', 'scorer');

-- Clubs: Gone FC (this season only, no fixtures), Played FC and Plan FC (a played and a scheduled fixture), Kept FC
-- (this season with no fixtures, and an older season too).
INSERT INTO public.teams (id, name, short_name) VALUES
  ('e2000000-0000-4000-8000-0000000000c1', 'Gone FC', 'GONE'), ('e2000000-0000-4000-8000-0000000000c2', 'Played FC', 'PLAY'),
  ('e2000000-0000-4000-8000-0000000000c3', 'Plan FC', 'PLAN'), ('e2000000-0000-4000-8000-0000000000c4', 'Kept FC', 'KEPT');
INSERT INTO public.seasons (id, division_id, name, slug, is_current) VALUES
  ('e2000000-0000-4000-8000-0000000000e0', (SELECT division_id FROM _w), 'Older', 'del-older', false);
INSERT INTO public.team_entries (id, team_id, season_id) VALUES
  ('e2000000-0000-4000-8000-0000000000d1', 'e2000000-0000-4000-8000-0000000000c1', (SELECT season_id FROM _w)),
  ('e2000000-0000-4000-8000-0000000000d2', 'e2000000-0000-4000-8000-0000000000c2', (SELECT season_id FROM _w)),
  ('e2000000-0000-4000-8000-0000000000d3', 'e2000000-0000-4000-8000-0000000000c3', (SELECT season_id FROM _w)),
  ('e2000000-0000-4000-8000-0000000000d4', 'e2000000-0000-4000-8000-0000000000c4', (SELECT season_id FROM _w)),
  ('e2000000-0000-4000-8000-0000000000d5', 'e2000000-0000-4000-8000-0000000000c4', 'e2000000-0000-4000-8000-0000000000e0');

CREATE TEMP TABLE _p AS
SELECT id AS player_id, row_number() OVER (ORDER BY id) AS n FROM public.players p
WHERE NOT EXISTS (SELECT 1 FROM public.roster_memberships r WHERE r.player_id = p.id AND r.season_id = (SELECT season_id FROM _w))
LIMIT 4;
INSERT INTO public.roster_memberships (player_id, team_entry_id, season_id)
SELECT player_id, CASE WHEN n <= 2 THEN 'e2000000-0000-4000-8000-0000000000d1'::uuid
                       WHEN n = 3 THEN 'e2000000-0000-4000-8000-0000000000d2'::uuid ELSE 'e2000000-0000-4000-8000-0000000000d4'::uuid END,
       (SELECT season_id FROM _w) FROM _p;
INSERT INTO public.captain_assignments (team_entry_id, user_id) VALUES ('e2000000-0000-4000-8000-0000000000d1', 'e2000000-0000-4000-8000-000000000a02');
INSERT INTO public.team_offers (season_id, team_entry_id, player_id, direction, created_by)
SELECT (SELECT season_id FROM _w), 'e2000000-0000-4000-8000-0000000000d1', player_id, 'invite', 'e2000000-0000-4000-8000-000000000a01' FROM _p WHERE n = 4;
INSERT INTO public.team_join_links (season_id, team_entry_id, token_hash, expires_at)
VALUES ((SELECT season_id FROM _w), 'e2000000-0000-4000-8000-0000000000d1', repeat('ab', 32), now() + interval '1 day');
INSERT INTO public.matches (id, home_team_id, away_team_id, season_id, status, date) VALUES
  ('e2000000-0000-4000-8000-0000000000f1', 'e2000000-0000-4000-8000-0000000000c2', 'e2000000-0000-4000-8000-0000000000c3', (SELECT season_id FROM _w), 'completed', now() - interval '1 day'),
  ('e2000000-0000-4000-8000-0000000000f2', 'e2000000-0000-4000-8000-0000000000c3', 'e2000000-0000-4000-8000-0000000000c2', (SELECT season_id FROM _w), 'scheduled', now() + interval '1 day');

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
CREATE FUNCTION pg_temp.dictator(p_sql text) RETURNS text LANGUAGE sql AS $$ SELECT pg_temp.as_user('e2000000-0000-4000-8000-000000000a01', p_sql) $$;

-- Denied: every role but the dictator ------------------------------------------------------------------------------
SELECT throws_ok($$ SELECT pg_temp.as_user('e2000000-0000-4000-8000-000000000a02', 'SELECT public.delete_team_entry(''e2000000-0000-4000-8000-0000000000d1'')::text') $$,
  '42501', NULL, 'a captain cannot delete a team');
SELECT throws_ok($$ SELECT pg_temp.as_user('e2000000-0000-4000-8000-000000000a03', 'SELECT public.delete_team_entry(''e2000000-0000-4000-8000-0000000000d1'')::text') $$,
  '42501', NULL, 'a scorer cannot delete a team');
SELECT throws_ok($$ SELECT pg_temp.as_user('e2000000-0000-4000-8000-000000000a04', 'SELECT public.delete_team_entry(''e2000000-0000-4000-8000-0000000000d1'')::text') $$,
  '42501', NULL, 'a normal user cannot delete a team');
SELECT throws_ok($$ SELECT pg_temp.as_user('e2000000-0000-4000-8000-000000000a02', 'SELECT public.team_entry_delete_check(''e2000000-0000-4000-8000-0000000000d1'')::text') $$,
  '42501', NULL, 'a captain cannot read the delete check');
SELECT is((SELECT count(*)::int FROM public.team_entries WHERE id = 'e2000000-0000-4000-8000-0000000000d1'), 1, 'the refused attempts removed nothing');

-- Denied: fixtures block it ------------------------------------------------------------------------------------------
SELECT throws_ok($$ SELECT pg_temp.dictator('SELECT public.delete_team_entry(''e2000000-0000-4000-8000-0000000000d2'')::text') $$,
  '23503', 'This team has fixtures. Remove or reassign them first.', 'a team with a played fixture cannot be deleted');
SELECT throws_ok($$ SELECT pg_temp.dictator('SELECT public.delete_team_entry(''e2000000-0000-4000-8000-0000000000d3'')::text') $$,
  '23503', 'This team has fixtures. Remove or reassign them first.', 'a team with a scheduled fixture cannot be deleted');
SELECT is(pg_temp.dictator('SELECT jsonb_array_length(public.team_entry_delete_check(''e2000000-0000-4000-8000-0000000000d3'') -> ''fixtures'')::text'), '2',
  'the check lists both blocking fixtures');
SELECT is(pg_temp.dictator('SELECT (public.team_entry_delete_check(''e2000000-0000-4000-8000-0000000000d1'') ->> ''blocked'')'), 'false',
  'a team without fixtures is not blocked');

-- Allowed: Gone FC ---------------------------------------------------------------------------------------------------
CREATE TEMP TABLE _before AS SELECT
  (SELECT count(*) FROM public.team_entries) AS entries, (SELECT count(*) FROM public.teams) AS teams,
  (SELECT count(*) FROM public.roster_memberships) AS roster, (SELECT count(*) FROM public.players) AS players,
  (SELECT count(*) FROM public.captain_assignments) AS captains, (SELECT count(*) FROM public.team_offers) AS offers,
  (SELECT count(*) FROM public.team_join_links) AS links, (SELECT count(*) FROM public.matches) AS matches;
GRANT SELECT ON _before TO authenticated;

SELECT is(pg_temp.dictator('SELECT (public.delete_team_entry(''e2000000-0000-4000-8000-0000000000d1'') -> ''removed'' ->> ''roster_places'')'), '2',
  'a dictator deletes a team without fixtures and is told how many roster places went');
SELECT is(((SELECT entries FROM _before) - (SELECT count(*) FROM public.team_entries)), 1::bigint, 'exactly one team entry is gone');
SELECT is(((SELECT roster FROM _before) - (SELECT count(*) FROM public.roster_memberships)), 2::bigint, 'only its two roster places are gone');
SELECT is(((SELECT captains FROM _before) - (SELECT count(*) FROM public.captain_assignments)), 1::bigint, 'its captain assignment is gone');
SELECT is(((SELECT offers FROM _before) - (SELECT count(*) FROM public.team_offers)), 1::bigint, 'its offer is gone');
SELECT is(((SELECT links FROM _before) - (SELECT count(*) FROM public.team_join_links)), 1::bigint, 'its join link is gone');
SELECT is(((SELECT teams FROM _before) - (SELECT count(*) FROM public.teams)), 1::bigint, 'the club with no other history is gone too');
SELECT is((SELECT count(*) FROM public.players), (SELECT players FROM _before), 'every player identity survives');
SELECT is((SELECT matches FROM _before), (SELECT count(*) FROM public.matches), 'no match was touched');
SELECT is((SELECT count(*)::int FROM public.registration_applicants WHERE player_id IN (SELECT player_id FROM _p WHERE n <= 2) AND team_entry_id IS NOT NULL), 0,
  'its players are back to not on a team');

-- Another season keeps the club ----------------------------------------------------------------------------------------
SELECT is(pg_temp.dictator('SELECT (public.delete_team_entry(''e2000000-0000-4000-8000-0000000000d4'') ->> ''club_deleted'')'), 'false',
  'a club with another season is kept');
SELECT is((SELECT count(*)::int FROM public.team_entries WHERE id = 'e2000000-0000-4000-8000-0000000000d5'), 1, 'the other season entry of that club survives');
SELECT ok(EXISTS (SELECT 1 FROM public.audit_log WHERE table_name = 'team_entries' AND action = 'delete'
  AND record_id = 'e2000000-0000-4000-8000-0000000000d1' AND changes ->> 'operation' = 'delete_team_entry' AND (changes -> 'removed' ->> 'roster_places') = '2'),
  'the audit history records who deleted what with the counts');

SELECT * FROM finish();
ROLLBACK;
