-- Group: database. Join links (20261212000002): a captain makes a link and gets its token once; only a hash is stored and
-- no client reads the table; the public preview shows the team, crest, division and season and never the token, and is
-- neutral for a revoked, expired or unknown link; using a link places a confirmed free agent, and is refused for a
-- player who already has a place, after revocation, and outside the window. Rolled back.
BEGIN;
SELECT plan(22);

INSERT INTO auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
SELECT ('c4300000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'authenticated', 'authenticated',
  'jl.' || n || '@iiitkottayam.ac.in', '', now(), now(), now()
FROM generate_series(1, 7) AS n;
-- 1 dictator; 2 captain of Ones; 3 captain of Twos; 4-6 confirmed players; 7 an account with no registration.
INSERT INTO public.user_roles (user_id, role) VALUES
  ('c4300000-0000-4000-8000-000000000001', 'dictator'), ('c4300000-0000-4000-8000-000000000002', 'captain'), ('c4300000-0000-4000-8000-000000000003', 'captain');
INSERT INTO public.divisions (id, slug, name, visibility) VALUES ('c43a0000-0000-4000-8000-000000000001', 'jl-div', 'JL Division', 'public');
INSERT INTO public.seasons (id, division_id, slug, name, status, is_current, visibility) VALUES
  ('c43b0000-0000-4000-8000-000000000001', 'c43a0000-0000-4000-8000-000000000001', 'jl-1', 'JL 1', 'registration', true, 'public');
INSERT INTO public.season_registration_settings (season_id, opens_at, closes_at, teaming_closes_at, squad_min, squad_max)
VALUES ('c43b0000-0000-4000-8000-000000000001', now() - interval '3 days', now() - interval '1 day', now() + interval '1 day', 2, 5);
INSERT INTO public.teams (id, name, short_name, logo_url) VALUES
  ('c43c0000-0000-4000-8000-000000000001', 'JL Ones', 'ONE', 'https://example.test/ones.png'), ('c43c0000-0000-4000-8000-000000000002', 'JL Twos', 'TWO', NULL);
INSERT INTO public.team_entries (id, team_id, season_id) VALUES
  ('c43d0000-0000-4000-8000-000000000001', 'c43c0000-0000-4000-8000-000000000001', 'c43b0000-0000-4000-8000-000000000001'),
  ('c43d0000-0000-4000-8000-000000000002', 'c43c0000-0000-4000-8000-000000000002', 'c43b0000-0000-4000-8000-000000000001');
INSERT INTO public.captain_assignments (team_entry_id, user_id) VALUES
  ('c43d0000-0000-4000-8000-000000000001', 'c4300000-0000-4000-8000-000000000002'), ('c43d0000-0000-4000-8000-000000000002', 'c4300000-0000-4000-8000-000000000003');
INSERT INTO public.players (id, first_name, last_name, user_id)
SELECT ('c4390000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'P' || n, 'Test', ('c4300000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid
FROM generate_series(4, 6) AS n;
INSERT INTO public.player_applications (season_id, user_id, player_id, status, submitted_at)
SELECT 'c43b0000-0000-4000-8000-000000000001', ('c4300000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid,
  ('c4390000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'confirmed', now() - interval '2 days'
FROM generate_series(4, 6) AS n;

CREATE FUNCTION pg_temp.as_user(p_n integer, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', ('c4300000-0000-4000-8000-0000000000' || lpad(p_n::text, 2, '0'))::uuid, 'role', 'authenticated')::text, true);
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
CREATE FUNCTION pg_temp.as_anon(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role": "anon"}', true);
  EXECUTE 'SET LOCAL ROLE anon';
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
CREATE FUNCTION pg_temp.preview(p_token text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.as_anon(format('SELECT public.join_link_preview(%L)::text', p_token))::jsonb;
$$;
CREATE FUNCTION pg_temp.use(p_n integer, p_token text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.as_user(p_n, format('SELECT public.use_join_link(%L)::text', p_token))::jsonb;
$$;

CREATE TEMP TABLE link AS
  SELECT pg_temp.as_user(2, $q$SELECT public.create_join_link('c43d0000-0000-4000-8000-000000000001')::text$q$)::jsonb AS v;
CREATE FUNCTION pg_temp.token() RETURNS text LANGUAGE sql AS $$ SELECT v ->> 'token' FROM link $$;

SELECT ok(pg_temp.token() ~ '^[0-9A-Za-z]{16}$', 'the captain gets a random 16-character base62 token');
SELECT is((SELECT (v ->> 'expires_at')::timestamptz FROM link), (SELECT teaming_closes_at FROM public.season_registration_settings WHERE season_id = 'c43b0000-0000-4000-8000-000000000001'),
  'by default the link expires when teaming closes');
SELECT is((SELECT token_hash FROM public.team_join_links), encode(sha256(convert_to(pg_temp.token(), 'UTF8')), 'hex'), 'only the token''s hash is stored');
SELECT ok(NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'team_join_links' AND column_name = 'token'),
  'there is no token column');
SELECT throws_ok($$SELECT pg_temp.as_user(2, 'SELECT count(*)::text FROM public.team_join_links')$$, '42501', NULL, 'clients cannot read join links directly');
SELECT throws_ok($$SELECT pg_temp.as_user(3, $q$SELECT public.create_join_link('c43d0000-0000-4000-8000-000000000001')::text$q$)$$, '42501', NULL,
  'another team''s captain cannot make a link for it');
SELECT throws_ok($$SELECT pg_temp.as_user(4, $q$SELECT public.create_join_link('c43d0000-0000-4000-8000-000000000001')::text$q$)$$, '42501', NULL,
  'a player cannot make a link');

-- The preview.
SELECT is(pg_temp.preview(pg_temp.token()) - 'expires_at', '{"state": "active", "team": "JL Ones", "short_name": "ONE", "logo_url": "https://example.test/ones.png",
  "team_color": null, "division": "JL Division", "division_slug": "jl-div", "season": "JL 1", "season_slug": "jl-1", "teaming_open": true, "full": false}'::jsonb,
  'an anonymous visitor sees the team, crest, division and season');
SELECT ok(position(pg_temp.token() IN pg_temp.preview(pg_temp.token())::text) = 0, 'the preview never echoes the token');
SELECT is(pg_temp.preview(repeat('0', 64)), '{"state": "unavailable"}'::jsonb, 'an unknown token is neutral');
SELECT is(pg_temp.preview('not a token'), '{"state": "unavailable"}'::jsonb, 'a malformed token is neutral');

-- Using it.
SELECT is(pg_temp.use(4, pg_temp.token()) ->> 'team', 'JL Ones', 'a confirmed free agent joins through the link');
SELECT is((SELECT joined_via FROM public.roster_memberships WHERE player_id = 'c4390000-0000-4000-8000-000000000004'), 'link', 'the place is recorded as a link');
SELECT throws_ok($$SELECT pg_temp.use(4, pg_temp.token())$$, '23505', NULL, 'a player who already has a place is refused');
SELECT throws_ok($$SELECT pg_temp.use(7, pg_temp.token())$$, '22023', NULL, 'an account with no registration is refused');
SELECT throws_ok($$SELECT pg_temp.use(5, repeat('0', 64))$$, '22023', 'This join link is no longer valid', 'an unknown token is refused');

-- Revocation and expiry.
SELECT throws_ok($$SELECT pg_temp.as_user(3, format('SELECT public.revoke_join_link(%L)::text', (SELECT v ->> 'id' FROM link)))$$, '42501', NULL,
  'another captain cannot revoke it');
SELECT lives_ok($$SELECT pg_temp.as_user(2, format('SELECT public.revoke_join_link(%L)::text', (SELECT v ->> 'id' FROM link)))$$, 'the captain revokes it');
SELECT is(pg_temp.preview(pg_temp.token()), '{"state": "unavailable"}'::jsonb, 'a revoked link is neutral');
SELECT throws_ok($$SELECT pg_temp.use(5, pg_temp.token())$$, '22023', 'This join link is no longer valid', 'a revoked link is refused');
UPDATE public.team_join_links SET revoked_at = NULL, expires_at = now() - interval '1 second';
SELECT is(pg_temp.preview(pg_temp.token()), '{"state": "unavailable"}'::jsonb, 'an expired link is neutral');
UPDATE public.team_join_links SET expires_at = now() + interval '1 day';
UPDATE public.season_registration_settings SET teaming_closes_at = now() - interval '1 second' WHERE season_id = 'c43b0000-0000-4000-8000-000000000001';
SELECT throws_ok($$SELECT pg_temp.use(5, pg_temp.token())$$, '22023', 'Teaming has closed; only a dictator can change rosters now', 'a link cannot be used after teaming closes');

SELECT * FROM finish();
ROLLBACK;
