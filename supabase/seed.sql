BEGIN;

-- seed-guard:start
-- This seed is for SYNTHETIC fixtures only (local development and the staging project). Refuse to
-- run on a database that holds real accounts: the seed's own accounts (lamb, river, diana, sydney, catherine, victor,
-- fanNN @iiitkottayam.ac.in) are not counted, a handful of developer or tester accounts is fine,
-- and a real production database always has far more than 20 other accounts.
DO $$
DECLARE
  other_accounts integer;
BEGIN
  SELECT count(*) INTO other_accounts
  FROM auth.users
  WHERE email IS NULL
     OR email !~ '^(lamb|river|diana|sydney|catherine|victor|fan[0-9]{2})@iiitkottayam\.ac\.in$';
  IF other_accounts > 20 THEN
    RAISE EXCEPTION 'Refusing to seed: found % non-fixture accounts. This seed is for synthetic fixtures only and must not run against a database with real users.', other_accounts;
  END IF;
END $$;
-- seed-guard:end

-- A small set of generated artwork, reused by index so local and staging pages do not look empty. Every image is an
-- offline SVG data URI built here: nothing is fetched and nothing comes from production.
CREATE FUNCTION pg_temp.svg_uri(svg text)
RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  SELECT 'data:image/svg+xml;base64,' || translate(encode(convert_to(svg, 'UTF8'), 'base64'), E'\n', '')
$f$;

-- Eight portrait designs: a transparent cut-out (shoulders and a head) with varied skin tone, hair and shirt, so it sits on
-- the player card's own background like a real portrait.
CREATE FUNCTION pg_temp.portrait_art(slot integer)
RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  SELECT pg_temp.svg_uri(format(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">'
    || '<path d="M12 100c2-24 18-36 38-36s36 12 38 36z" fill="%1$s"/><path d="M40 66l10 12 10-12z" fill="#fff" fill-opacity=".85"/>'
    || '<rect x="43" y="50" width="14" height="18" rx="6" fill="%2$s"/><ellipse cx="50" cy="38" rx="15" ry="17" fill="%2$s"/>'
    || '<path d="%3$s" fill="%4$s"/></svg>',
    (ARRAY['#2563eb','#dc2626','#16a34a','#ca8a04','#9333ea','#0891b2','#ea580c','#64748b'])[slot],
    (ARRAY['#f1c27d','#c68642','#8d5524','#e0ac69','#ffdbac','#a56a3d','#d9a066','#6f4528'])[slot],
    (ARRAY[
      'M34 36c0-14 7-21 16-21s16 7 16 21c-4-7-10-10-16-10s-12 3-16 10z',
      'M33 44c-4-20 5-30 17-30s21 10 17 30c-1-9-5-17-17-17S34 35 33 44zM32 42h6v20h-6zM62 42h6v20h-6z',
      'M34 36c0-14 7-21 16-21s16 7 16 21c-4-7-10-10-16-10s-12 3-16 10zM43 12a7 7 0 1 1 14 0 7 7 0 1 1-14 0z',
      'M35 30c4-8 10-11 15-11s11 3 15 11c-6-3-10-4-15-4s-9 1-15 4z'
    ])[((slot - 1) % 4) + 1],
    (ARRAY['#1f2937','#451a03','#b45309','#111827','#7c2d12','#0f172a','#92400e','#030712'])[slot]))
$f$;

-- Four crest styles (a band, a chevron, a split and a ring), chosen by the team's code, over its own colour; the code
-- shrinks so a long one still fits inside the shield.
CREATE FUNCTION pg_temp.crest_art(label text, color text)
RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  SELECT pg_temp.svg_uri(format(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><clipPath id="c"><path d="M50 5 89 17v33c0 25-16 39-39 47C27 89 11 75 11 50V17z"/></clipPath>'
    || '<linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".28"/><stop offset="1" stop-color="#000" stop-opacity=".22"/></linearGradient></defs>'
    || '<path d="M50 5 89 17v33c0 25-16 39-39 47C27 89 11 75 11 50V17z" fill="%1$s"/><g clip-path="url(#c)">%2$s<rect width="100" height="100" fill="url(#s)"/></g>'
    || '<path d="M50 5 89 17v33c0 25-16 39-39 47C27 89 11 75 11 50V17z" fill="none" stroke="#fff" stroke-width="3"/>'
    || '<text x="50" y="%4$s" font-family="sans-serif" font-size="%5$s" font-weight="800" fill="#fff" text-anchor="middle">%3$s</text></svg>',
    color,
    (ARRAY[
      '<rect x="40" y="0" width="20" height="100" fill="#fff" fill-opacity=".22"/>',
      '<path d="M0 62 50 86 100 62v16L50 102 0 78z" fill="#fff" fill-opacity=".24"/>',
      '<path d="M50 0h50v100z" fill="#000" fill-opacity=".2"/>',
      '<circle cx="50" cy="50" r="38" fill="none" stroke="#fff" stroke-opacity=".28" stroke-width="6"/>'
    ])[(abs(hashtext(label)) % 4) + 1],
    label,
    -- The code shrinks to fit the shield: three letters at full size, ten at about a third of it, always inside the shield.
    (50 + least(26, 92.0 / greatest(char_length(label), 1)) * 0.38)::numeric(6,1),
    least(26, 92.0 / greatest(char_length(label), 1))::numeric(6,1)))
$f$;

-- Division emblems (synthetic): white line art on a dark disc, a ring, one of three marks (a star, a ball, a cup)
-- chosen by the division's place, and its short name. They read on the black loading screen and on the light header.
CREATE FUNCTION pg_temp.league_art(label text, n integer)
RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  SELECT pg_temp.svg_uri(format(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="48" fill="#111"/>'
    || '<circle cx="50" cy="50" r="44" fill="none" stroke="#fff" stroke-width="2.5"/>'
    || '<circle cx="50" cy="50" r="38.5" fill="none" stroke="#fff" stroke-opacity=".45" stroke-width="1"/>%1$s'
    || '<path d="M27 66h46" stroke="#fff" stroke-width="1.5"/>'
    || '<text x="50" y="80" font-family="sans-serif" font-size="11" font-weight="800" letter-spacing="1.5" fill="#fff" text-anchor="middle">%2$s</text></svg>',
    (ARRAY[
      '<path d="M50 20l6.5 13.2 14.5 2.1-10.5 10.2 2.5 14.5L50 53.2l-13 6.8 2.5-14.5L29 35.3l14.5-2.1z" fill="none" stroke="#fff" stroke-width="2.5" stroke-linejoin="round"/>',
      '<circle cx="50" cy="40" r="18" fill="none" stroke="#fff" stroke-width="2.5"/><path d="M50 31l8.6 6.2-3.3 10.1H44.7l-3.3-10.1z" fill="#fff"/><path d="M50 22v9M58.6 37.2l8.4-3M55.3 47.3l5.3 7.5M44.7 47.3l-5.3 7.5M41.4 37.2l-8.4-3" stroke="#fff" stroke-width="1.8"/>',
      '<path d="M37 22h26v10c0 9-6 15-13 15s-13-6-13-15zM37 26h-7c0 7 3 11 8 11M63 26h7c0 7-3 11-8 11M50 47v8M41 59h18" fill="none" stroke="#fff" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>'
    ])[((n - 1) % 3) + 1],
    label))
$f$;

-- Eight news cover designs (jersey, floodlights, ball, stripes, arcs, scoreboard, trophy, net) over eight colour pairs; no text.
CREATE FUNCTION pg_temp.cover_art(n integer)
RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  SELECT pg_temp.svg_uri(format(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 63"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">'
    || '<stop offset="0" stop-color="%1$s"/><stop offset="1" stop-color="%2$s"/></linearGradient></defs>'
    || '<rect width="120" height="63" fill="url(#g)"/>%3$s</svg>',
    (ARRAY['#14532d','#1e3a8a','#7c2d12','#581c87','#134e4a','#7f1d1d','#312e81','#365314'])[n],
    (ARRAY['#4ade80','#38bdf8','#fb923c','#e879f9','#2dd4bf','#f87171','#818cf8','#bef264'])[n],
    (ARRAY[
      -- jersey
      '<path d="M40 11 53 6c2 4 4 6 7 6s5-2 7-6l13 5 13 12-9 8-6-5v28H42V29l-6 5-9-8z" fill="#fff" fill-opacity=".92"/><rect x="54" y="12" width="12" height="45" fill="#000" fill-opacity=".18"/><path d="M53 6c2 4 4 6 7 6s5-2 7-6" fill="none" stroke="#000" stroke-opacity=".3" stroke-width="2"/>',
      -- floodlights
      '<g fill="#fff" fill-opacity=".12"><path d="M18 8 4 63h28zM48 8 34 63h28zM78 8 64 63h28zM108 8 94 63h26z"/></g><g fill="#fff" fill-opacity=".7"><circle cx="18" cy="8" r="3"/><circle cx="48" cy="8" r="3"/><circle cx="78" cy="8" r="3"/><circle cx="108" cy="8" r="3"/></g>',
      -- ball
      '<circle cx="88" cy="31" r="24" fill="#fff" fill-opacity=".9"/><path d="M88 18l8 6-3 9h-10l-3-9z" fill="#111827"/><g stroke="#111827" stroke-width="1.2" fill="none"><path d="M88 18V8M96 24l9-4M93 33l6 8M83 33l-6 8M80 24l-9-4"/></g>',
      -- stripes
      '<g fill="#fff" fill-opacity=".14"><path d="M-10 63 30 0h14L4 63zM26 63 66 0h14L40 63zM62 63 102 0h14L76 63zM98 63 138 0h14l-40 63z"/></g>',
      -- arcs
      '<g fill="none" stroke="#fff" stroke-opacity=".28" stroke-width="2.4"><circle cx="14" cy="60" r="18"/><circle cx="14" cy="60" r="34"/><circle cx="14" cy="60" r="50"/><circle cx="14" cy="60" r="66"/></g>',
      -- scoreboard
      '<rect x="16" y="12" width="88" height="39" rx="4" fill="#000" fill-opacity=".38"/><g fill="#fff" fill-opacity=".85"><rect x="24" y="20" width="26" height="6" rx="3"/><rect x="24" y="32" width="40" height="6" rx="3"/><rect x="24" y="42" width="18" height="4" rx="2"/><rect x="74" y="20" width="22" height="22" rx="3" fill-opacity=".25"/></g><g fill="#fde68a"><rect x="80" y="25" width="4" height="12"/><rect x="88" y="25" width="4" height="12"/></g>',
      -- trophy
      '<g fill="#fde68a"><path d="M44 12h32v14c0 12-7 18-16 18s-16-6-16-18z"/><rect x="56" y="44" width="8" height="8"/><rect x="46" y="52" width="28" height="5" rx="2"/></g><g fill="none" stroke="#fde68a" stroke-width="2.4"><path d="M44 16c-8 0-10 4-10 8s4 8 12 8M76 16c8 0 10 4 10 8s-4 8-12 8"/></g>',
      -- net
      '<g stroke="#fff" stroke-opacity=".3" stroke-width=".8" fill="none"><path d="M0 10h120M0 22h120M0 34h120M0 46h120M0 58h120"/><path d="M12 0l-8 63M36 0l-8 63M60 0l-8 63M84 0l-8 63M108 0l-8 63"/></g>'
    ])[n]))
$f$;

-- Local fixture accounts. Their empty passwords mean they cannot sign in.
INSERT INTO auth.users (
  id, aud, role, email, encrypted_password,
  raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at, is_sso_user, is_anonymous
)
VALUES
  ('60000000-0000-4000-8000-000000000001',
   'authenticated', 'authenticated', 'lamb@iiitkottayam.ac.in', '',
   '{"provider":"email","providers":["email"]}',
   '{"full_name":"Jackson Lamb"}', now(), now(), false, false),
  ('60000000-0000-4000-8000-000000000002',
   'authenticated', 'authenticated', 'river@iiitkottayam.ac.in', '',
   '{"provider":"email","providers":["email"]}',
   '{"full_name":"River Cartwright"}', now(), now(), false, false),
  ('60000000-0000-4000-8000-000000000003',
   'authenticated', 'authenticated', 'diana@iiitkottayam.ac.in', '',
   '{"provider":"email","providers":["email"]}',
   '{"full_name":"Diana Taverner"}', now(), now(), false, false),
  ('60000000-0000-4000-8000-000000000004',
   'authenticated', 'authenticated', 'sydney@iiitkottayam.ac.in', '',
   '{"provider":"email","providers":["email"]}',
   '{"full_name":"Sydney Adamu"}', now(), now(), false, false)
ON CONFLICT (id) DO NOTHING;

CREATE TEMP TABLE _mega_users (
  id uuid PRIMARY KEY,
  email text NOT NULL,
  full_name text NOT NULL,
  nickname text NOT NULL,
  role text NOT NULL,
  points integer NOT NULL
) ON COMMIT DROP;

INSERT INTO _mega_users VALUES
  ('60000000-0000-4000-8000-000000000001', 'lamb@iiitkottayam.ac.in', 'Jackson Lamb', 'Lamb', 'dictator', 48),
  ('60000000-0000-4000-8000-000000000002', 'river@iiitkottayam.ac.in', 'River Cartwright', 'River', 'captain', 36),
  ('60000000-0000-4000-8000-000000000003', 'diana@iiitkottayam.ac.in', 'Diana Taverner', 'Taverner', 'editor', 29),
  -- sydney is assigned as captain of a team entry below, so she holds the captain role (assignment alone is not access)
  ('60000000-0000-4000-8000-000000000004', 'sydney@iiitkottayam.ac.in', 'Sydney Adamu', 'Sydney', 'captain', 21);

-- 46 additional plain fixture accounts so leaderboards and pagination have volume.
CREATE TEMP TABLE _mega_fans ON COMMIT DROP AS
SELECT
  md5('mega-fan:' || n)::uuid AS id,
  'fan' || lpad(n::text, 2, '0') || '@iiitkottayam.ac.in' AS email,
  'Fixture Fan ' || lpad(n::text, 2, '0') AS full_name,
  'fan' || lpad(n::text, 2, '0') AS nickname,
  mod(n * 7, 50) AS points
FROM generate_series(1, 46) AS n;

INSERT INTO auth.users (
  id, aud, role, email, encrypted_password,
  raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at, is_sso_user, is_anonymous
)
SELECT id, 'authenticated', 'authenticated', email, '',
  '{"provider":"email","providers":["email"]}'::jsonb,
  jsonb_build_object('full_name', full_name), now(), now(), false, false
FROM _mega_fans
ON CONFLICT (id) DO NOTHING;

-- Fantasy points are not stored on profiles: they are the season sums of graded predictions (season_fantasy_points).
INSERT INTO public.user_profiles (id, email, real_name, nickname)
SELECT id, email, full_name, nickname FROM _mega_fans
ON CONFLICT (id) DO UPDATE
SET email = EXCLUDED.email, real_name = EXCLUDED.real_name,
    nickname = EXCLUDED.nickname;

-- Plain fan accounts hold no role grant: a normal user is someone with no elevated grant.

INSERT INTO public.wc_leaderboard (user_id, points, updated_at)
SELECT id, points, now() FROM _mega_fans
ON CONFLICT (user_id) DO UPDATE SET points = EXCLUDED.points, updated_at = now();

INSERT INTO public.user_profiles (id, email, real_name, nickname)
SELECT id, email, full_name, nickname
FROM _mega_users
ON CONFLICT (id) DO UPDATE
SET email = EXCLUDED.email,
    real_name = EXCLUDED.real_name,
    nickname = EXCLUDED.nickname;

INSERT INTO public.user_roles (user_id, role)
SELECT id, role FROM _mega_users
ON CONFLICT (user_id, role) DO NOTHING;
-- Dedicated Test mode accounts are outside the fantasy fixture set.
CREATE TEMP TABLE _test_mode_accounts ON COMMIT DROP AS
SELECT * FROM (VALUES
  ('60000000-0000-4000-8000-000000000005'::uuid, 'catherine@iiitkottayam.ac.in', 'Catherine Standish', 'Catherine', 'editor'),
  ('60000000-0000-4000-8000-000000000006'::uuid, 'victor@iiitkottayam.ac.in', 'Victor Fixture', 'Victor', 'scorer')
) AS fixtures(id, email, full_name, nickname, grant_name);

INSERT INTO auth.users (
  id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at, is_sso_user, is_anonymous
)
SELECT id, 'authenticated', 'authenticated', email, '', '{"provider":"email","providers":["email"]}'::jsonb,
  jsonb_build_object('full_name', full_name), now(), now(), false, false
FROM _test_mode_accounts
ON CONFLICT (id) DO NOTHING;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM _test_mode_accounts f JOIN auth.users u USING (id) WHERE u.email IS DISTINCT FROM f.email) THEN
    RAISE EXCEPTION 'Test mode fixture ID is already occupied';
  END IF;
END $$;

INSERT INTO public.user_profiles (id, email, real_name, nickname)
SELECT f.id, f.email, f.full_name, f.nickname FROM _test_mode_accounts f JOIN auth.users u USING (id, email)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.user_roles (user_id, role)
SELECT f.id, f.grant_name FROM _test_mode_accounts f JOIN auth.users u USING (id, email)
ON CONFLICT (user_id, role) DO NOTHING;

-- Grants are independent: the editor also holds the scorer grant (its assignments are below).
INSERT INTO public.user_roles (user_id, role) VALUES ('60000000-0000-4000-8000-000000000003', 'scorer')
ON CONFLICT (user_id, role) DO NOTHING;
-- The captain of The Beef also scores one match, which exercises the captain-scores warning in the dashboard.
INSERT INTO public.user_roles (user_id, role) VALUES ('60000000-0000-4000-8000-000000000002', 'scorer')
ON CONFLICT (user_id, role) DO NOTHING;

-- Eight characters per show. Each division uses only its assigned show.
CREATE TEMP TABLE _mega_roster (
  show_name text NOT NULL,
  slot integer NOT NULL,
  first_name text NOT NULL,
  last_name text NOT NULL,
  position text NOT NULL,
  PRIMARY KEY (show_name, slot)
) ON COMMIT DROP;

INSERT INTO _mega_roster VALUES
  ('The Bear', 1, 'Carmen', 'Berzatto', 'Forward'),
  ('The Bear', 2, 'Sydney', 'Adamu', 'Midfielder'),
  ('The Bear', 3, 'Richard', 'Jerimovich', 'Defender'),
  ('The Bear', 4, 'Tina', 'Marrero', 'Midfielder'),
  ('The Bear', 5, 'Marcus', 'Brooks', 'Forward'),
  ('The Bear', 6, 'Natalie', 'Berzatto', 'Goalkeeper'),
  ('The Bear', 7, 'Ebraheim', 'Ebraheim', 'Defender'),
  ('The Bear', 8, 'Neil', 'Fak', 'Defender'),

  ('Slow Horses', 1, 'Jackson', 'Lamb', 'Forward'),
  ('Slow Horses', 2, 'River', 'Cartwright', 'Midfielder'),
  ('Slow Horses', 3, 'Catherine', 'Standish', 'Goalkeeper'),
  ('Slow Horses', 4, 'Diana', 'Taverner', 'Forward'),
  ('Slow Horses', 5, 'Louisa', 'Guy', 'Midfielder'),
  ('Slow Horses', 6, 'Min', 'Harper', 'Forward'),
  ('Slow Horses', 7, 'Roddy', 'Ho', 'Midfielder'),
  ('Slow Horses', 8, 'Shirley', 'Dander', 'Defender'),

  ('The Penguin', 1, 'Oswald', 'Cobb', 'Forward'),
  ('The Penguin', 2, 'Sofia', 'Falcone', 'Forward'),
  ('The Penguin', 3, 'Victor', 'Aguilar', 'Midfielder'),
  ('The Penguin', 4, 'Francis', 'Cobb', 'Goalkeeper'),
  ('The Penguin', 5, 'Salvatore', 'Maroni', 'Defender'),
  ('The Penguin', 6, 'Johnny', 'Viti', 'Midfielder'),
  ('The Penguin', 7, 'Eve', 'Karlo', 'Forward'),
  ('The Penguin', 8, 'Alberto', 'Falcone', 'Defender');

-- Generated portraits (eight transparent cut-out designs) reused across fixture players.
CREATE TEMP TABLE _mega_portraits (
  slot integer PRIMARY KEY,
  image_url text NOT NULL
) ON COMMIT DROP;

INSERT INTO _mega_portraits
SELECT slot, pg_temp.portrait_art(slot)
FROM generate_series(1, 8) AS slot;

-- Teams are assigned to divisions by show:
-- mens = Slow Horses; womens = The Penguin; freshers = The Bear.
CREATE TEMP TABLE _mega_club_defs (
  show_name text NOT NULL,
  team_name text NOT NULL,
  short_name text NOT NULL,
  team_color text NOT NULL,
  PRIMARY KEY (show_name, team_name)
) ON COMMIT DROP;

INSERT INTO _mega_club_defs VALUES
  ('Slow Horses', 'Slough House', 'SLOUGH', '#4B5563'),
  ('Slow Horses', 'Regent''s Park', 'PARK', '#1D4ED8'),
  ('Slow Horses', 'The Dogs', 'DOGS', '#991B1B'),
  ('Slow Horses', 'Chieftain''s Office', 'CHIEF', '#6B4C3B'),
  ('Slow Horses', 'Lamb''s Unit', 'LAMB', '#3D4652'),
  ('Slow Horses', 'Taverner''s Unit', 'TAVERNER', '#2E4D78'),
  ('Slow Horses', 'Cartwright''s Team', 'CARTWRIGHT', '#58705B'),
  ('Slow Horses', 'MI5', 'MI5', '#27364A'),

  ('The Penguin', 'Falcone Family', 'FALCONE', '#30343B'),
  ('The Penguin', 'Maroni Crew', 'MARONI', '#49616B'),
  ('The Penguin', 'Iceberg Lounge', 'ICEBERG', '#315A78'),
  ('The Penguin', 'Crown Point', 'CROWN', '#78594C'),
  ('The Penguin', 'Cobb''s Crew', 'COBB', '#4A3B37'),
  ('The Penguin', 'Gotham Docks', 'DOCKS', '#374B5B'),
  ('The Penguin', 'Gotham Police', 'GCPD', '#344B70'),
  ('The Penguin', 'Gotham City Hall', 'CITYHALL', '#62554B'),

  ('The Bear', 'The Beef', 'BEEF', '#8B2E24'),
  ('The Bear', 'Ever', 'EVER', '#C27B45'),
  ('The Bear', 'Copenhagen', 'COPE', '#476B63'),
  ('The Bear', 'KBL', 'KBL', '#4A5268'),
  ('The Bear', 'The Brigade', 'BRIGADE', '#6B493B'),
  ('The Bear', 'Family Meal', 'MEAL', '#77704B'),
  ('The Bear', 'Berzatto Family', 'BERZATTO', '#604F4A'),
  ('The Bear', 'The Dining Room', 'DINING', '#536254');

CREATE TEMP TABLE _mega_division_shows (
  division text PRIMARY KEY,
  show_name text NOT NULL
) ON COMMIT DROP;

INSERT INTO _mega_division_shows VALUES
  ('mens', 'Slow Horses'),
  ('womens', 'The Penguin'),
  ('freshers', 'The Bear');

-- Divisions are data records, each with one current season (2026). The `division` text above is only this seed's
-- internal key for choosing a show. Matched by slug, so a rerun (and staging data) reuses the existing rows.
CREATE TEMP TABLE _mega_division_defs (
  division text PRIMARY KEY,
  slug text NOT NULL,
  name text NOT NULL,
  short_name text NOT NULL,
  sort_order integer NOT NULL,
  format text NOT NULL
) ON COMMIT DROP;

INSERT INTO _mega_division_defs VALUES
  ('mens', 'harbor-league', 'Harbor League', 'HL', 1, 'league'),
  ('womens', 'ridge-cup', 'Ridge Cup', 'RC', 2, 'knockout'),
  ('freshers', 'summit-trophy', 'Summit Trophy', 'ST', 3, 'knockout');

INSERT INTO public.divisions (slug, name, short_name, sort_order, visibility, created_by)
SELECT slug, name, short_name, sort_order, 'public', NULL FROM _mega_division_defs
ON CONFLICT (slug) DO NOTHING;

-- A synthetic emblem for each seeded division without a logo (one a dictator uploaded is kept).
UPDATE public.divisions d SET logo_url = pg_temp.league_art(def.short_name, def.sort_order)
FROM _mega_division_defs def WHERE d.slug = def.slug AND d.logo_url IS NULL;

INSERT INTO public.seasons (division_id, slug, name, status, is_current, format, visibility, created_by)
SELECT d.id, '2026', '2026', 'active', NOT EXISTS (SELECT 1 FROM public.seasons c WHERE c.division_id = d.id AND c.is_current), def.format, 'public', NULL
FROM _mega_division_defs def JOIN public.divisions d ON d.slug = def.slug
ON CONFLICT (division_id, slug) DO NOTHING;

INSERT INTO public.season_sections (season_id, section_key, enabled, nav_visible, sort_order)
SELECT s.id, t.key, t.default_enabled, t.default_enabled, t.default_sort_order
FROM _mega_division_defs def
JOIN public.divisions d ON d.slug = def.slug
JOIN public.seasons s ON s.division_id = d.id AND s.slug = '2026'
CROSS JOIN public.section_types t
ON CONFLICT (season_id, section_key) DO NOTHING;

CREATE TEMP TABLE _mega_seasons ON COMMIT DROP AS
SELECT def.division, s.id AS season_id
FROM _mega_division_defs def
JOIN public.divisions d ON d.slug = def.slug
JOIN public.seasons s ON s.division_id = d.id AND s.slug = '2026';

CREATE TEMP TABLE _mega_teams ON COMMIT DROP AS
SELECT
  md5('mega-team:' || d.division || ':' || c.short_name)::uuid AS id,
  d.division,
  c.show_name,
  c.team_name,
  c.short_name,
  c.team_color,
  pg_temp.crest_art(c.short_name, c.team_color) AS logo_url
FROM _mega_club_defs c
JOIN _mega_division_shows d USING (show_name);

INSERT INTO public.teams (id, name, logo_url, short_name, team_color)
SELECT id, team_name, logo_url, short_name, team_color
FROM _mega_teams
ON CONFLICT (id) DO NOTHING;

-- Each team plays the 2026 season of its division.
INSERT INTO public.team_entries (team_id, season_id)
SELECT t.id, s.season_id FROM _mega_teams t JOIN _mega_seasons s USING (division)
ON CONFLICT (team_id, season_id) DO NOTHING;

-- 24 teams × 8 players = 192 player identities (the reusable FUT card: name, rating, attributes, portrait).
INSERT INTO public.players (
  id, first_name, last_name, overall_rating, image_url, attributes
)
SELECT
  md5('mega-player:' || t.id::text || ':' || r.slot)::uuid,
  r.first_name,
  r.last_name,
  55 + mod(r.slot * 11 + length(t.team_name), 40),
  portrait.image_url,
  jsonb_build_object('stats', jsonb_build_object(
    'Pace', jsonb_build_object('total', 50 + mod(r.slot * 9, 45)),
    'Passing', jsonb_build_object('total', 50 + mod(r.slot * 7, 45)),
    'Shooting', jsonb_build_object('total', 50 + mod(r.slot * 13, 45))
  ))
FROM _mega_teams t
JOIN _mega_roster r ON r.show_name = t.show_name
JOIN _mega_portraits portrait ON portrait.slot = r.slot
ON CONFLICT (id) DO NOTHING;

-- Each player is on the 2026 roster of their team (a roster membership on the team's 2026 entry), with the
-- season's jersey number and position. Goals and assists are never stored here: they come from match events.
INSERT INTO public.roster_memberships (player_id, team_entry_id, season_id, jersey_number, position)
SELECT
  md5('mega-player:' || t.id::text || ':' || r.slot)::uuid,
  e.id,
  e.season_id,
  r.slot,
  r.position
FROM _mega_teams t
JOIN _mega_seasons ms ON ms.division = t.division
JOIN public.team_entries e ON e.team_id = t.id AND e.season_id = ms.season_id
JOIN _mega_roster r ON r.show_name = t.show_name
ON CONFLICT (player_id, season_id) DO NOTHING;

-- 8 teams per division, home and away: 56 matches per division.
CREATE TEMP TABLE _mega_match_defs ON COMMIT DROP AS
WITH ranked_teams AS (
  SELECT
    t.*,
    row_number() OVER (PARTITION BY t.division ORDER BY t.team_name)::integer AS team_no
  FROM _mega_teams t
),
pairs AS (
  SELECT
    h.division,
    h.id AS home_team_id,
    a.id AS away_team_id,
    h.show_name AS home_show,
    row_number() OVER (
      PARTITION BY h.division
      ORDER BY h.team_no, a.team_no
    )::integer AS match_no
  FROM ranked_teams h
  JOIN ranked_teams a
    ON a.division = h.division
   AND a.id <> h.id
)
SELECT
  md5('mega-match:' || division || ':' || home_team_id::text || ':' || away_team_id::text)::uuid AS id,
  division,
  home_team_id,
  away_team_id,
  match_no,
  CASE WHEN match_no <= 41
       THEN mod(abs(hashtext(home_team_id::text || away_team_id::text)::bigint), 5)::integer
       ELSE 0 END AS home_score,
  CASE WHEN match_no <= 41
       THEN mod(abs(hashtext(away_team_id::text || home_team_id::text)::bigint), 5)::integer
       ELSE 0 END AS away_score,
  home_show,
  CASE
    WHEN match_no <= 40 THEN 'completed'
    WHEN match_no = 41 THEN 'live'
    ELSE 'scheduled'
  END AS status,
  CASE
    WHEN match_no <= 40
      THEN timestamptz '2026-08-01 12:00:00+00' + (match_no - 1) * interval '12 hours'
    WHEN match_no = 41 THEN now() - interval '67 minutes'
    ELSE now() + (match_no - 41) * interval '1 day'
  END AS match_date
FROM pairs;

INSERT INTO public.matches (
  id, home_team_id, away_team_id, home_score, away_score,
  status, date, venue, season_id,
  minute, is_graded, timer_start_time, timer_calibration,
  period, period_started_at, period_elapsed_seconds, live_deadline_at
)
SELECT
  m.id,
  m.home_team_id,
  m.away_team_id,
  0,
  0,
  m.status,
  m.match_date,
  CASE m.home_show
    WHEN 'The Bear' THEN 'Chicago'
    WHEN 'Slow Horses' THEN 'London'
    ELSE 'Gotham'
  END,
  (SELECT season_id FROM _mega_seasons s WHERE s.division = m.division),
  CASE m.status WHEN 'completed' THEN '90' WHEN 'live' THEN '67' ELSE '0' END,
  m.status = 'completed',
  NULL,
  CASE WHEN m.status = 'live' THEN 67 ELSE 0 END,
  -- The clock (20261231000003): the demo stays paused at 67 minutes until a scorer resumes it.
  CASE m.status WHEN 'completed' THEN 'finished' WHEN 'live' THEN 'second_half' ELSE 'not_started' END,
  NULL,
  CASE WHEN m.status = 'live' THEN 1320 ELSE 0 END,
  CASE WHEN m.status = 'live' THEN now() + interval '83 minutes' ELSE NULL END
FROM _mega_match_defs m
-- A rerun refreshes the time-dependent match state (the live match and the upcoming fixtures are
-- relative to "now"), without ever inserting a second row. Scores are never written here: they follow the match
-- events (a cache the database maintains), so a rerun keeps whatever the events say. Everything else in this seed
-- stays DO NOTHING, so edits made by testers to teams, players and so on survive.
ON CONFLICT (id) DO UPDATE SET
  status = EXCLUDED.status,
  date = EXCLUDED.date,
  minute = EXCLUDED.minute,
  is_graded = EXCLUDED.is_graded,
  timer_start_time = EXCLUDED.timer_start_time,
  timer_calibration = EXCLUDED.timer_calibration,
  period = EXCLUDED.period,
  period_started_at = EXCLUDED.period_started_at,
  period_elapsed_seconds = EXCLUDED.period_elapsed_seconds,
  live_deadline_at = EXCLUDED.live_deadline_at;

-- Match events for completed and live matches (the score columns follow them).
INSERT INTO public.match_events (
  id, match_id, team_id, kind, player_id, assist_player_id, minute, source, created_at
)
SELECT
  md5('mega-goal:' || m.id::text || ':' || s.side || ':' || g.goal_no)::uuid,
  m.id,
  s.scoring_team_id,
  'goal',
  md5('mega-player:' || s.scoring_team_id::text || ':' || p.slot)::uuid,
  CASE
    WHEN mod(g.goal_no, 3) = 0 THEN NULL
    ELSE md5(
      'mega-player:' || s.scoring_team_id::text || ':' || (mod(p.slot, 8) + 1)
    )::uuid
  END,
  ((g.goal_no * 13 + m.match_no) % 89 + 1)::smallint,
  'seed',
  m.match_date + (((g.goal_no * 13 + m.match_no) % 89 + 1) * interval '1 minute')
FROM _mega_match_defs m
CROSS JOIN LATERAL (
  SELECT 'home'::text AS side, m.home_team_id AS scoring_team_id, m.home_score AS goal_count
  UNION ALL
  SELECT 'away'::text, m.away_team_id, m.away_score
) s
CROSS JOIN LATERAL generate_series(1, s.goal_count) AS g(goal_no)
CROSS JOIN LATERAL (
  SELECT (mod(abs(hashtext(m.id::text || s.side || g.goal_no::text)::bigint), 8) + 1)::integer AS slot
) p
WHERE m.status IN ('completed', 'live')
  -- A match that already has events (earlier seeds, or goals converted by the migration) keeps them.
  AND NOT EXISTS (SELECT 1 FROM public.match_events x WHERE x.match_id = m.id)
ON CONFLICT (id) DO NOTHING;

-- The live match shows both a goal whose scorer is not known yet and a card (they appear in the live tab and the timeline).
UPDATE public.match_events SET player_id = NULL, assist_player_id = NULL
WHERE id = (SELECT e.id FROM public.match_events e JOIN public.matches m ON m.id = e.match_id
            WHERE m.status = 'live' AND e.source = 'seed' AND e.kind = 'goal' ORDER BY e.id LIMIT 1);
INSERT INTO public.match_events (id, match_id, team_id, kind, player_id, minute, source)
SELECT md5('mega-card:' || m.id::text)::uuid, m.id, m.home_team_id, 'yellow',
       md5('mega-player:' || m.home_team_id::text || ':1')::uuid, 30, 'seed'
FROM public.matches m
WHERE m.status = 'live'
  AND EXISTS (SELECT 1 FROM public.roster_memberships rm JOIN public.team_entries te ON te.id = rm.team_entry_id
              WHERE rm.player_id = md5('mega-player:' || m.home_team_id::text || ':1')::uuid AND rm.season_id = m.season_id AND te.team_id = m.home_team_id)
ON CONFLICT (id) DO NOTHING;

-- Two Summit Trophy team-builder captain assignments (the team entry is the Summit Trophy 2026 season's).
CREATE TEMP TABLE _mega_registrations (
  id uuid PRIMARY KEY,
  captain_id uuid NOT NULL,
  team_name text NOT NULL,
  team_id uuid NOT NULL
) ON COMMIT DROP;

INSERT INTO _mega_registrations VALUES
  (
    '70000000-0000-4000-8000-000000000001',
    '60000000-0000-4000-8000-000000000002',
    'The Beef',
    md5('mega-team:freshers:BEEF')::uuid
  ),
  (
    '70000000-0000-4000-8000-000000000002',
    '60000000-0000-4000-8000-000000000004',
    'Ever',
    md5('mega-team:freshers:EVER')::uuid
  );

-- Each captain is assigned to their team entry (the retired registrations are history only).
INSERT INTO public.captain_assignments (team_entry_id, user_id, assigned_at)
SELECT e.id, r.captain_id, now()
FROM _mega_registrations r
JOIN public.team_entries e ON e.team_id = r.team_id
  AND e.season_id = (SELECT season_id FROM _mega_seasons WHERE division = 'freshers')
ON CONFLICT (team_entry_id) DO NOTHING;

-- Scorers: the editor scores a whole season (men's), and the Beef's captain scores one scheduled match.
INSERT INTO public.scorer_assignments (user_id, season_id)
SELECT u.id, s.season_id
FROM (VALUES ('60000000-0000-4000-8000-000000000003'::uuid),
             ('60000000-0000-4000-8000-000000000006'::uuid)) AS u(id)
CROSS JOIN _mega_seasons s WHERE s.division = 'mens'
ON CONFLICT DO NOTHING;
INSERT INTO public.scorer_assignments (user_id, match_id)
SELECT '60000000-0000-4000-8000-000000000002'::uuid, (SELECT id FROM public.matches m WHERE m.status = 'scheduled' ORDER BY m.date, m.id LIMIT 1)
ON CONFLICT DO NOTHING;

-- Referee: fan41 runs the clock and books cards in every match of the same season (and holds no other grant).
INSERT INTO public.user_roles (user_id, role)
SELECT id, 'referee' FROM auth.users WHERE email = 'fan41@iiitkottayam.ac.in'
ON CONFLICT (user_id, role) DO NOTHING;
INSERT INTO public.referee_assignments (user_id, season_id)
SELECT u.id, s.season_id
FROM auth.users u CROSS JOIN _mega_seasons s
WHERE u.email = 'fan41@iiitkottayam.ac.in' AND s.division = 'mens'
ON CONFLICT DO NOTHING;

-- The Summit Trophy team-builder rosters are the season rosters above (no separate member table).
-- History fixture: the first Harbor League team's slot-1 player also plays the Summit Trophy 2026 season for The Beef,
-- so one identity has roster places in two divisions' seasons.
INSERT INTO public.roster_memberships (player_id, team_entry_id, season_id, jersey_number, position)
SELECT
  md5('mega-player:' || mens.id::text || ':1')::uuid,
  e.id,
  e.season_id,
  99,
  'Forward'
FROM (SELECT id FROM _mega_teams WHERE division = 'mens' ORDER BY team_name LIMIT 1) mens
JOIN public.team_entries e ON e.team_id = md5('mega-team:freshers:BEEF')::uuid
  AND e.season_id = (SELECT season_id FROM _mega_seasons WHERE division = 'freshers')
ON CONFLICT (player_id, season_id) DO NOTHING;


-- Four users predict all 168 league matches.
INSERT INTO public.predictions (
  id, user_id, match_id, predicted_home_score, predicted_away_score,
  predicted_scorers, predicted_assists, points_awarded, status
)
SELECT
  md5('mega-prediction:' || u.id::text || ':' || m.id::text)::uuid,
  u.id,
  m.id,
  mod(abs(hashtext(u.id::text || m.id::text)::bigint), 5)::integer,
  mod(abs(hashtext(m.id::text || u.id::text)::bigint), 5)::integer,
  '[]'::jsonb,
  '[]'::jsonb,
  CASE WHEN m.status = 'completed'
    THEN mod(abs(hashtext(u.id::text || m.id::text)::bigint), 11)::integer
    ELSE 0
  END,
  CASE WHEN m.status = 'completed' THEN 'graded' ELSE 'pending' END
FROM _mega_users u
CROSS JOIN _mega_match_defs m
ON CONFLICT (id) DO NOTHING;

-- 24 newsletter items; the eight generated cover designs are reused in turn.
INSERT INTO public.newsletter (id, title, summary, author, image_url, category, content, date)
SELECT
  md5('mega-news:' || n::text)::uuid,
  CASE mod(n, 6)
    WHEN 0 THEN 'Matchday ' || n
    WHEN 1 THEN 'Fixture Update ' || n
    WHEN 2 THEN 'League Notes ' || n
    WHEN 3 THEN 'Round-up ' || n
    WHEN 4 THEN 'Team Sheet ' || n
    ELSE 'Results ' || n
  END,
  'Results and upcoming fixtures from the local test season.',
  (ARRAY['Jackson Lamb', 'Sydney Adamu', 'Catherine Standish', 'Victor Aguilar'])[((n - 1) % 4) + 1],
  pg_temp.cover_art(((n - 1) % 8) + 1),
  CASE mod(n, 3) WHEN 0 THEN 'Preview' WHEN 1 THEN 'Match report' ELSE 'League update' END,
  jsonb_build_array(jsonb_build_object(
    'type', 'paragraph',
    'text', 'Local fixture data for development.'
  )),
  now() - (n * interval '1 day')
FROM generate_series(1, 24) AS n
ON CONFLICT (id) DO NOTHING;


-- Fantasy tables have no division column, so this is a separate mixed-show sample.
CREATE TEMP TABLE _mega_wc_clubs (
  id bigint PRIMARY KEY,
  show_name text NOT NULL,
  team_name text NOT NULL,
  abbreviation text NOT NULL,
  group_name text NOT NULL
) ON COMMIT DROP;

INSERT INTO _mega_wc_clubs VALUES
  (101, 'The Bear', 'The Beef', 'BEEF', 'A'),
  (102, 'The Bear', 'Ever', 'EVER', 'A'),
  (103, 'The Bear', 'Copenhagen', 'COPE', 'A'),
  (104, 'The Bear', 'KBL', 'KBL', 'A'),
  (105, 'Slow Horses', 'Slough House', 'SLOUGH', 'B'),
  (106, 'Slow Horses', 'Regent''s Park', 'PARK', 'B'),
  (107, 'Slow Horses', 'The Dogs', 'DOGS', 'B'),
  (108, 'Slow Horses', 'Chieftain''s Office', 'CHIEF', 'B'),
  (109, 'The Penguin', 'Falcone Family', 'FALCONE', 'C'),
  (110, 'The Penguin', 'Maroni Crew', 'MARONI', 'C'),
  (111, 'The Penguin', 'Iceberg Lounge', 'ICEBERG', 'C'),
  (112, 'The Penguin', 'Crown Point', 'CROWN', 'C'),
  (113, 'The Bear', 'Family Meal', 'MEAL', 'D'),
  (114, 'Slow Horses', 'MI5', 'MI5', 'D'),
  (115, 'The Penguin', 'Gotham Docks', 'DOCKS', 'D'),
  (116, 'The Penguin', 'Gotham City Hall', 'CITY', 'D');

INSERT INTO public.wc_teams (id, name, logo_url, group_name, abbreviation)
SELECT
  id,
  team_name,
  pg_temp.crest_art(abbreviation, '#343A40'),
  group_name,
  abbreviation
FROM _mega_wc_clubs
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.wc_players (id, team_id, name, position)
SELECT
  club.id * 100 + roster.slot,
  club.id::integer,
  roster.first_name || ' ' || roster.last_name,
  roster.position
FROM _mega_wc_clubs club
JOIN _mega_roster roster ON roster.show_name = club.show_name
WHERE roster.slot <= 4
ON CONFLICT (id) DO NOTHING;

CREATE TEMP TABLE _mega_wc_match_defs (
  id bigint PRIMARY KEY,
  home_team_id bigint NOT NULL,
  away_team_id bigint NOT NULL,
  stage text NOT NULL,
  status text NOT NULL,
  match_date timestamptz NOT NULL,
  home_score integer NOT NULL,
  away_score integer NOT NULL
) ON COMMIT DROP;

-- 24 completed group fixtures.
INSERT INTO _mega_wc_match_defs
SELECT
  row_number() OVER (ORDER BY home.group_name, home.id, away.id)::bigint,
  home.id,
  away.id,
  'Group ' || home.group_name,
  'Completed',
  timestamptz '2026-09-01 12:00:00+00'
    + (row_number() OVER (ORDER BY home.group_name, home.id, away.id) - 1) * interval '1 day',
  mod(abs(hashtext(home.id::text || away.id::text)::bigint), 5)::integer,
  mod(abs(hashtext(away.id::text || home.id::text)::bigint), 5)::integer
FROM _mega_wc_clubs home
JOIN _mega_wc_clubs away
  ON away.group_name = home.group_name
 AND away.id > home.id;

-- 16 scheduled knockout fixtures.
INSERT INTO _mega_wc_match_defs VALUES
  (25, 101, 106, 'Round of 16', 'Not Started', now() + interval '2 days', 0, 0),
  (26, 102, 105, 'Round of 16', 'Not Started', now() + interval '2 days', 0, 0),
  (27, 109, 114, 'Round of 16', 'Not Started', now() + interval '3 days', 0, 0),
  (28, 110, 113, 'Round of 16', 'Not Started', now() + interval '3 days', 0, 0),
  (29, 103, 108, 'Round of 16', 'Not Started', now() + interval '4 days', 0, 0),
  (30, 104, 107, 'Round of 16', 'Not Started', now() + interval '4 days', 0, 0),
  (31, 111, 116, 'Round of 16', 'Not Started', now() + interval '5 days', 0, 0),
  (32, 112, 115, 'Round of 16', 'Not Started', now() + interval '5 days', 0, 0),
  (33, 101, 109, 'Quarter-final', 'Not Started', now() + interval '7 days', 0, 0),
  (34, 102, 110, 'Quarter-final', 'Not Started', now() + interval '7 days', 0, 0),
  (35, 103, 111, 'Quarter-final', 'Not Started', now() + interval '8 days', 0, 0),
  (36, 104, 112, 'Quarter-final', 'Not Started', now() + interval '8 days', 0, 0),
  (37, 101, 103, 'Semi-final', 'Not Started', now() + interval '10 days', 0, 0),
  (38, 102, 104, 'Semi-final', 'Not Started', now() + interval '10 days', 0, 0),
  (39, 101, 102, 'Third-place match', 'Not Started', now() + interval '12 days', 0, 0),
  (40, 103, 104, 'Final', 'Not Started', now() + interval '13 days', 0, 0);

INSERT INTO public.wc_matches (
  id, home_team_id, away_team_id, home_score, away_score,
  status, date, stage, scorers, assists, is_graded
)
SELECT
  m.id,
  m.home_team_id,
  m.away_team_id,
  m.home_score,
  m.away_score,
  m.status,
  m.match_date,
  m.stage,
  CASE WHEN m.home_score > 0
    THEN jsonb_build_array(jsonb_build_object(
      'player_id', m.home_team_id * 100 + 1, 'minute', '34'
    ))
    ELSE '[]'::jsonb
  END,
  '[]'::jsonb,
  m.status = 'Completed'
FROM _mega_wc_match_defs m
ON CONFLICT (id) DO NOTHING;

-- Fantasy predictions: four users × 40 fixtures.
INSERT INTO public.wc_predictions (
  id, user_id, match_id, predicted_home_score, predicted_away_score,
  predicted_scorers, predicted_assists, points_awarded, status
)
SELECT
  md5('mega-wc-prediction:' || u.id::text || ':' || m.id::text)::uuid,
  u.id,
  m.id,
  mod(abs(hashtext(u.id::text || m.id::text)::bigint), 5)::integer,
  mod(abs(hashtext(m.id::text || u.id::text)::bigint), 5)::integer,
  '[]'::jsonb,
  '[]'::jsonb,
  CASE WHEN m.status = 'Completed' THEN mod(m.id::integer, 13) ELSE 0 END,
  CASE WHEN m.status = 'Completed' THEN 'graded' ELSE 'pending' END
FROM _mega_users u
CROSS JOIN _mega_wc_match_defs m
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.wc_leaderboard (user_id, points, updated_at)
SELECT id, points, now() FROM _mega_users
ON CONFLICT (user_id) DO UPDATE
SET points = EXCLUDED.points, updated_at = now();

CREATE TEMP TABLE _mega_wc_groups ON COMMIT DROP AS
WITH ranked AS (
  SELECT
    group_name,
    id,
    row_number() OVER (PARTITION BY group_name ORDER BY id)::integer AS position
  FROM _mega_wc_clubs
)
SELECT
  group_name,
  max(id) FILTER (WHERE position = 1) AS first_team,
  max(id) FILTER (WHERE position = 2) AS second_team,
  max(id) FILTER (WHERE position = 3) AS third_team,
  max(id) FILTER (WHERE position = 4) AS fourth_team
FROM ranked
GROUP BY group_name;

INSERT INTO public.wc_group_predictions (
  id, user_id, group_name,
  predicted_1st_place, predicted_2nd_place,
  predicted_3rd_place, predicted_4th_place
)
SELECT
  md5('mega-group-prediction:' || u.id::text || ':' || g.group_name)::uuid,
  u.id,
  g.group_name,
  g.first_team,
  g.second_team,
  g.third_team,
  g.fourth_team
FROM _mega_users u
CROSS JOIN _mega_wc_groups g
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.wc_award_predictions (
  user_id, golden_boot_id, golden_ball_id, golden_glove_id, points_awarded
)
SELECT u.id, 10101, 10502, 10903, 0
FROM _mega_users u
ON CONFLICT (user_id) DO NOTHING;

INSERT INTO public.wc_knockout_predictions (
  id, user_id, advancing_third_place, round_of_16, quarter_finals,
  semi_finals, final, champion_id
)
SELECT
  md5('mega-knockout-prediction:' || u.id::text)::uuid,
  u.id,
  ARRAY['A', 'C']::text[],
  ARRAY[101, 102, 109, 110, 103, 104, 111, 112]::integer[],
  ARRAY[101, 102, 103, 104]::integer[],
  ARRAY[101, 103]::integer[],
  ARRAY[101, 103]::integer[],
  101
FROM _mega_users u
ON CONFLICT (id) DO NOTHING;

-- Season dates follow the season's matches (docs/decisions/D-01-division-season-mapping.md).
UPDATE public.seasons s
SET starts_on = d.first_day, ends_on = d.last_day
FROM (
  SELECT m.season_id, min((m.date AT TIME ZONE 'Asia/Kolkata')::date) AS first_day, max((m.date AT TIME ZONE 'Asia/Kolkata')::date) AS last_day
  FROM public.matches m JOIN _mega_seasons ms ON ms.season_id = m.season_id
  GROUP BY m.season_id
) d
WHERE s.id = d.season_id AND (s.starts_on IS DISTINCT FROM d.first_day OR s.ends_on IS DISTINCT FROM d.last_day);

-- Seed accounts are written straight into auth.users, so give them what Auth itself writes: the default instance and
-- empty (not NULL) token columns. Without these, the Auth API cannot load the account (it is missing from the admin
-- listing and cannot be confirmed or updated). Repairs accounts seeded before this rule; re-running changes nothing.
UPDATE auth.users
SET instance_id = COALESCE(instance_id, '00000000-0000-0000-0000-000000000000'),
    confirmation_token = COALESCE(confirmation_token, ''), recovery_token = COALESCE(recovery_token, ''),
    email_change_token_new = COALESCE(email_change_token_new, ''), email_change = COALESCE(email_change, ''),
    email_change_token_current = COALESCE(email_change_token_current, ''), phone_change = COALESCE(phone_change, ''),
    phone_change_token = COALESCE(phone_change_token, ''), reauthentication_token = COALESCE(reauthentication_token, '')
WHERE email ~ '^(lamb|river|diana|sydney|catherine|victor|fan[0-9]{2})@iiitkottayam\.ac\.in$'
  AND (instance_id IS NULL OR confirmation_token IS NULL OR recovery_token IS NULL OR email_change_token_new IS NULL
       OR email_change IS NULL OR email_change_token_current IS NULL OR phone_change IS NULL OR phone_change_token IS NULL
       OR reauthentication_token IS NULL);

-- Account-linked players: one verified fan account (fan01) linked to one player, Jackson Lamb, who plays for two
-- teams. Every other seed account stays unverified, so linking one shows the refusal. Re-running changes nothing.
UPDATE auth.users SET email_confirmed_at = now()
WHERE email = 'fan01@iiitkottayam.ac.in' AND email_confirmed_at IS NULL;
UPDATE public.players SET user_id = (SELECT id FROM auth.users WHERE email = 'fan01@iiitkottayam.ac.in')
WHERE id = (SELECT id FROM public.players WHERE first_name = 'Jackson' AND last_name = 'Lamb' ORDER BY id LIMIT 1)
  AND user_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM public.players p JOIN auth.users u ON u.id = p.user_id WHERE u.email = 'fan01@iiitkottayam.ac.in');

-- Account matching (private match keys of unlinked legacy players; no contact emails exist any more). Seven Ridge Cup players
-- of the first Ridge Cup team, one per case the dictator's matching preview shows:
--   slot 2  fan02 (verified)                 ready: linked by the dictator's "link all ready matches"
--   slot 3  fan03, and slot 4 fan03 too      duplicate: resolved by hand
--   slot 5  fan04 (unverified)               waiting for verification: linked automatically when fan04 verifies
--   slot 6  fan01 (already linked to Lamb)   conflict
--   slot 7  roster.fixture@…                 no account (on a project converted from the old seed, this address also
--                                            belonged to a men's player's contact email, so it shows as a duplicate)
--   slot 8  auto.link.fixture@…              no account; the staging checks confirm an account with this address to
--                                            test the automatic link, then delete it (the next seed run restores the key)
-- fan02 is verified BEFORE its key is added, as for a legacy player whose person signed up long ago. A key is only
-- (re)added while its player is unlinked and its account has no player, so a re-run never undoes a link.
UPDATE auth.users SET email_confirmed_at = now()
WHERE email = 'fan02@iiitkottayam.ac.in' AND email_confirmed_at IS NULL;
INSERT INTO public.player_link_keys (player_id, email)
SELECT p.id, k.email
FROM (VALUES (2, 'fan02@iiitkottayam.ac.in'), (3, 'fan03@iiitkottayam.ac.in'), (4, 'fan03@iiitkottayam.ac.in'),
             (5, 'fan04@iiitkottayam.ac.in'), (6, 'fan01@iiitkottayam.ac.in'), (7, 'roster.fixture@iiitkottayam.ac.in'),
             (8, 'auto.link.fixture@iiitkottayam.ac.in')) AS k(slot, email)
CROSS JOIN (SELECT id FROM _mega_teams WHERE division = 'womens' ORDER BY team_name LIMIT 1) rc
JOIN public.players p ON p.id = md5('mega-player:' || rc.id::text || ':' || k.slot)::uuid
WHERE p.user_id IS NULL
  AND (k.email = 'fan01@iiitkottayam.ac.in'
       OR NOT EXISTS (SELECT 1 FROM public.players o JOIN auth.users u ON u.id = o.user_id WHERE u.email = k.email))
ON CONFLICT (player_id) DO NOTHING;

-- Seeded graded predictions were graded from these events: they are current, not "needs regrade".
UPDATE public.predictions p SET graded_events_version = m.events_version
FROM public.matches m WHERE m.id = p.match_id AND p.status = 'graded' AND p.graded_events_version IS DISTINCT FROM m.events_version;

-- Seeded seasons are created after the migrations ran: give them version 1 of their rules the same way.
SELECT public.backfill_season_rules();

-- The synthetic home video: scripts/media-fixtures.mjs loads it into this environment's own bucket as home-v4, and a reset
-- or a rebuild points the home page at it again (only when nothing is published yet).
UPDATE public.home_settings SET video_version = 4, video_starts = '{0,10,20,30,40}' WHERE video_version IS NULL;

-- Competition formats. Harbor League stays a league with no stages (its implicit stage). Ridge Cup is a knockout: eight
-- teams, quarter-finals, semi-finals and a final, its ties mapped to existing fixtures between the same clubs, one
-- quarter-final level and decided on penalties, one semi-final level with no penalties yet (pending). Summit Trophy is
-- a league (its 56 matches) whose top four go on to semi-finals and a final, not drawn yet. Stage and slot ids are
-- fixed, so a rerun changes nothing; nothing here changes a score.
CREATE TEMP TABLE _mega_comp ON COMMIT DROP AS
SELECT
  (SELECT season_id FROM _mega_seasons WHERE division = 'womens') AS ridge,
  (SELECT season_id FROM _mega_seasons WHERE division = 'freshers') AS summit,
  md5('mega-stage:ridge-cup:knockout')::uuid AS ridge_ko,
  md5('mega-stage:summit-trophy:league')::uuid AS summit_league,
  md5('mega-stage:summit-trophy:knockout')::uuid AS summit_ko;

UPDATE public.seasons s SET format = 'league_knockout' FROM _mega_comp c
WHERE s.id = c.summit AND s.format <> 'league_knockout'
  AND NOT EXISTS (SELECT 1 FROM public.competition_stages st WHERE st.season_id = s.id);

INSERT INTO public.competition_stages (id, season_id, kind, name, sort_order, advance_top_n)
SELECT ridge_ko, ridge, 'knockout', 'Knockout', 1, NULL::smallint FROM _mega_comp
UNION ALL SELECT summit_league, summit, 'league', 'League', 1, 4 FROM _mega_comp
UNION ALL SELECT summit_ko, summit, 'knockout', 'Knockout', 2, NULL FROM _mega_comp
ON CONFLICT (id) DO NOTHING;

-- A Ridge Cup tie: the fixture where the first-named club was at home.
CREATE FUNCTION pg_temp.ridge_match(home text, away text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT md5('mega-match:womens:' || md5('mega-team:womens:' || home)::uuid::text || ':' || md5('mega-team:womens:' || away)::uuid::text)::uuid
$f$;

INSERT INTO public.bracket_slots (id, stage_id, code, round_label, round_order, position, home_source, away_source, match_id)
SELECT md5('mega-slot:ridge-cup:' || v.code)::uuid, c.ridge_ko, v.code, v.round_label, v.round_order, v.position,
       v.home_source::jsonb, v.away_source::jsonb, (SELECT m.id FROM public.matches m WHERE m.id = v.match_id
         AND NOT EXISTS (SELECT 1 FROM public.bracket_slots x WHERE x.match_id = m.id))
FROM _mega_comp c CROSS JOIN (VALUES
  ('QF1', 'Quarter-finals', 1, 1, NULL, NULL, pg_temp.ridge_match('COBB', 'MARONI')),
  ('QF2', 'Quarter-finals', 1, 2, NULL, NULL, pg_temp.ridge_match('CITYHALL', 'DOCKS')),
  ('QF3', 'Quarter-finals', 1, 3, NULL, NULL, pg_temp.ridge_match('CROWN', 'ICEBERG')),
  ('QF4', 'Quarter-finals', 1, 4, NULL, NULL, pg_temp.ridge_match('FALCONE', 'GCPD')),
  ('SF1', 'Semi-finals', 2, 1, '{"kind":"winner","slot":"QF1"}', '{"kind":"winner","slot":"QF2"}', pg_temp.ridge_match('CITYHALL', 'MARONI')),
  ('SF2', 'Semi-finals', 2, 2, '{"kind":"winner","slot":"QF3"}', '{"kind":"winner","slot":"QF4"}', pg_temp.ridge_match('FALCONE', 'ICEBERG')),
  ('F', 'Final', 3, 1, '{"kind":"winner","slot":"SF1"}', '{"kind":"winner","slot":"SF2"}', NULL)
) AS v(code, round_label, round_order, position, home_source, away_source, match_id)
ON CONFLICT (id) DO NOTHING;

-- Quarter-final 4 finished level: Falcone Family won it 4-3 on penalties.
UPDATE public.matches SET home_penalties = 4, away_penalties = 3
WHERE id = pg_temp.ridge_match('FALCONE', 'GCPD') AND home_penalties IS NULL AND home_score = away_score;

UPDATE public.matches m SET stage_id = b.stage_id
FROM public.bracket_slots b WHERE b.match_id = m.id AND b.stage_id = (SELECT ridge_ko FROM _mega_comp) AND m.stage_id IS NULL;
UPDATE public.matches m SET stage_id = c.summit_league
FROM _mega_comp c WHERE m.season_id = c.summit AND m.stage_id IS NULL
  AND EXISTS (SELECT 1 FROM public.competition_stages WHERE id = c.summit_league);

INSERT INTO public.bracket_slots (id, stage_id, code, round_label, round_order, position, home_source, away_source)
SELECT md5('mega-slot:summit-trophy:' || v.code)::uuid, c.summit_ko, v.code, v.round_label, v.round_order, v.position,
       replace(v.home_source, '@league', c.summit_league::text)::jsonb, replace(v.away_source, '@league', c.summit_league::text)::jsonb
FROM _mega_comp c CROSS JOIN (VALUES
  ('SF1', 'Semi-finals', 1, 1, '{"kind":"seed","stage":"@league","rank":1}', '{"kind":"seed","stage":"@league","rank":4}'),
  ('SF2', 'Semi-finals', 1, 2, '{"kind":"seed","stage":"@league","rank":2}', '{"kind":"seed","stage":"@league","rank":3}'),
  ('F', 'Final', 2, 1, '{"kind":"winner","slot":"SF1"}', '{"kind":"winner","slot":"SF2"}')
) AS v(code, round_label, round_order, position, home_source, away_source)
ON CONFLICT (id) DO NOTHING;

COMMIT;
