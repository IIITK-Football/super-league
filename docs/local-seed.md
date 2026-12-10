# Local seed fixtures (SL-011)

The seed (`supabase/seed.sql`) is applied automatically by `supabase db reset --local` after the baseline migration. It targets only this project's local database (`127.0.0.1:54322`); see [`local-development.md`](local-development.md).

```bash
pnpm exec supabase status            # confirm 127.0.0.1:54322 first
pnpm exec supabase db reset --local  # migrations + seed (replaces local rows)
pnpm exec supabase test db --local   # runs tests/database/*.test.sql (pgTAP)
```

## Expected fixture rows

| Area | Rows |
|---|---|
| Divisions | `harbor-league` "Harbor League" (league format, teams from Slow Horses), `ridge-cup` "Ridge Cup" (knockout, The Penguin), `summit-trophy` "Summit Trophy" (league then knockout, The Bear); 8 teams each (24), 8 players per team (192). Every name is fictional: no real league, team or player appears in the seed |
| Competition | `harbor-league` has no stages (its implicit league). `ridge-cup` is a knockout: one stage, quarter-finals QF1–QF4, semi-finals SF1–SF2 and a final F, mapped to existing fixtures between the same clubs; QF4 is level and decided 4-3 on penalties, SF2 is level with no penalties (pending) and F has no fixture yet. `summit-trophy` is league then knockout: its 56 matches form the league stage (top 4 advance) and SF1 (1st v 4th), SF2 (2nd v 3rd) and F wait for the league to finish |
| Matches | 56 per division (168): 40 completed, 1 live, 15 scheduled; 446 goals with assists/own goals; JSON scorer fields mirror `goals` |
| Users | 52 accounts: `lamb@` (dictator), `river@` and `sydney@` (captains, each assigned to a team entry), `diana@` (editor) plus `catherine@` (editor only), `victor@` (scorer only) and 46 `fanNN@` default accounts for leaderboard/pagination volume |
| Registrations | 2 Summit Trophy team-builder registrations with 16 members |
| Predictions | 672 division predictions; World Cup fantasy: 16 teams, 64 players, 40 matches, 160 predictions, group/knockout/award picks, 50 leaderboard rows |
| Content | 24 news articles (the unused polls feature was removed in `20261122000000`) |

Every table in the current schema receives rows. Tables for the target model (divisions/seasons, match events, lineups, etc.) do not exist yet and are seeded when their migrations land (Phase 2).

## Determinism

IDs are fixed or derived with `md5()` from stable keys, and statistics use `hashtext()` rather than `random()`. Only timestamps are relative to `now()` (so there is always a live match and upcoming fixtures). Two consecutive resets produce identical rows apart from those timestamps.

## Running the seed again (refresh)

The seed is safe to run again on a database that already has it, locally or on the Preview project: fixed ids and `ON CONFLICT` mean no row is ever duplicated. A rerun also refreshes the time-dependent `matches` columns (status, date, score, minute, timer) so the live match and upcoming fixtures are current again; every other table keeps `DO NOTHING`, so your edits to teams, players and so on are kept. The deploy workflow proves this on every run (`verify` job), and `scripts/sql/verify-preview.sql` is the read-only check of the result.

## Accounts and sign-in

Seed accounts have **no password** (`encrypted_password = ''`), so they cannot sign in. This is the documented non-login fixture approach; no credentials are in the browser bundle. To act as a fixture user locally, create a real local sign-in through Supabase Studio (`http://127.0.0.1:54323`) or Inbucket mail (`http://127.0.0.1:54324`), then adjust that user's role locally.

**Passwords for checking by hand.** `node scripts/test-accounts.mjs local` (or `staging`) gives one account per role a new random password and writes them to `~/sl-test-accounts/<name>.txt`, readable only by you: a dictator (`lamb@`), a captain (`sydney@`), a scorer (`fan45@`), an editor (`fan44@`), an editor who also scores (`diana@`) and a normal user (`fan43@`). The repository is public, so no password is committed. Run it again after a local reset. It refuses production and every other project. Sign in through the app's normal login form.

Accounts you create locally (for example by signing in) are not part of the seed. The database tests identify seed accounts by their addresses (`lamb@`, `river@`, `diana@`, `sydney@`, `fanNN@`), so your own accounts do not make them fail. A `db reset` removes them, since it rebuilds the local database from the migrations and seed.

## Media

All images (team logos, player portraits, news, World Cup logos) are generated offline SVG data URIs (`pg_temp.placeholder_svg`). No third-party image host or production R2 bucket is used.
