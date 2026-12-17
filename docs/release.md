# Database release: staging and production

Database changes reach the hosted projects only through GitHub Actions (`.github/workflows/db-deploy.yml`). Nobody applies migrations to a hosted project from a laptop.

| Branch | Supabase project | GitHub environment | What runs | Seed |
|---|---|---|---|---|
| `develop` | staging (`super-league-staging`) | `Database Preview` | migrations (`db push`), then the seed and its checks (`scripts/preview-seed.sh`) | **yes**, the existing synthetic seed, refreshed on every run |
| `main` | production (the original project) | `Database Production` | migrations only, after a required reviewer approves | **never** |

The GitHub environments named `Preview` and `Production` are leftovers of the retired Vercel project and are **not** used here; the owner may delete them. Do not create an environment called `staging`.

Both jobs first prove the migrations and seed on an empty **local** database (the `database` test group). The `verify` job also runs the seed a **second time** and fails if any row count changes, then runs the Preview checks, all on that local database. Each environment has its own project reference and secrets. The workflow only runs when migrations, the seed or the workflow itself change, and never on pull requests.

## Checklist for every release

Record the deployed commits and staging and production dates separately in this file. Link the migration rehearsal,
the counts and role checks the owner reviewed, and the verified backup and restore result. Record the owner approval
and post-release results when the production release runs.

1. The slice's local and staging checks pass.
2. Its migration is rehearsed on the isolated production-shaped clone (restored from a verified backup, ports 563xx only), and the owner reviews counts, totals and role reports. A rehearsal writes nothing to the backup source, staging or production.
3. The release pull request is merged with a merge commit.
4. The verified pre-migration backup is confirmed, then the owner approves `Database Production`.
5. Read-only post-release checks: counts and references pass, seeded fixtures stay out of production, retention artifacts stay intact and access-controlled.

Every production migration is forward-only or has an approved rollback.

## One-time setup (owner)

### Supabase dashboard
1. Create the staging project **and leave it empty**: do not paste SQL or run migrations in it. The workflow's first run applies all four migrations and the seed. (Same region as production; keep the database password in your password manager.)
2. Note each project's **Reference ID** (Project Settings → General). They are identifiers, not secrets.
3. Create two access tokens (Account → Access Tokens): one for staging, one for production, each copied once straight into GitHub. **Scope is unverified:** nothing in this repository can tell whether a token is limited to one project or can act on every project in your account. Check in Supabase (Account → Access Tokens) without revealing the token, prefer the narrowest scope offered, and until then treat each token as able to reach both projects and as highly sensitive. These are **CLI/migration credentials**, not Supabase API keys: the application's publishable and secret keys are separate and are listed in [`environment.md`](environment.md).
4. Set staging's Auth settings by hand (Confirm email, minimum password 8, Secure password change, redirect URLs, SMTP, Turnstile): the workflow deploys the database only, never Auth settings (`config push` is deliberately not used because it would overwrite dashboard settings).
5. Free projects pause when idle. A paused staging project makes the staging job fail until you resume it.
6. After the sign-in restrictions migration, enable **Authentication → Hooks → Custom Access Token** in staging and select `public.restrict_signin_token`. Verify a matching test account cannot get a new token or refresh one, and that a previously issued token cannot read app data. The migration installs the function and the Data API check. The Auth hook is a project setting and must be enabled separately.


### GitHub (Settings)
1. **Environments → New environment `Database Preview`:** deployment branches = selected branches → `develop`. Secrets `SUPABASE_ACCESS_TOKEN` and `SUPABASE_DB_PASSWORD` (staging values); variable `SUPABASE_PROJECT_REF` (staging reference).
2. **Environments → New environment `Database Production`:** deployment branches = selected branches → `main`; **Required reviewers** = you; the same three names with **production** values.
   (The leftover `Preview` and `Production` environments of the retired Vercel project are not used; move any value you still need into the two new environments before deleting them.)
3. **Secrets and variables → Actions → Variables:** repository variable `PRODUCTION_PROJECT_REF` (the production reference). The staging job refuses to run if its reference equals this.
4. Put **no** Supabase secret at repository level, so a `develop` run can never read production's.
5. Actions → General: workflow permissions "Read repository contents"; require approval for outside contributors' workflow runs. Recommended: protect `main` (pull request and CI checks required).

### Your laptop
Move the CLI link from production to staging, then production credentials are no longer needed locally:
```bash
pnpm exec supabase login
pnpm exec supabase unlink
pnpm exec supabase link --project-ref <staging reference>   # asks for the staging database password
cat supabase/.temp/project-ref                              # must print the staging reference
```
Assistants and scripts in this repository still never run `link`, `--linked` or hosted commands unless you approve it.

## Before production runs for the first time

**Completed 2026-11-19** (see "Production release 2026-11-19" below); kept as the record. Production already had a migration history, so step 4 was not needed.

Production was created from the legacy migrations by hand. **It has no migration history at all**: querying `supabase_migrations.schema_migrations` fails with `42P01: relation does not exist`. That means a populated database with no ledger, not an empty database. The baseline must therefore be **marked as applied, never run**, and the production job refuses to continue while the baseline is still listed as pending (the "Refuse to replay the baseline migration" step). **History is marked, never re-run.**

1. **Read-only: compare production's schema with the baseline.** Run the read-only inventory (`scripts/sql/schema-inventory.sql`) in the **production** SQL Editor (it starts with `BEGIN READ ONLY`, so it cannot write), export the result to a file **outside the repository**, and give the assistant the path. The same inventory is produced from the local database with `pnpm db:inventory <file>`; the assistant then compares the two offline. Do not mark the baseline applied until the two agree or every difference is understood.
2. **Review the differences** with the assistant. Objects only in production, objects only in the baseline and different function bodies or policies each have a separate decision (see "Comparison outcomes" below). Because the baseline has not been applied to any hosted project yet, it can still be amended before its first hosted run.
3. **Manual export (no backup exists on the free plan):** see the export gate in `docs/auth.md`. Do this immediately before the first production run.
   - **Then correct the legacy league totals** (data only; run once, in the production SQL Editor, after the export and before approving the production database job): `scripts/sql/reconcile-league-points.sql`. Around 13 June 2026, World Cup group-stage points were added to `user_profiles.points` outside the application, and never removed. They are also counted in `wc_leaderboard`. `20261123000000` stops while any league total differs from the graded predictions.
     - The script resets only accounts whose excess is explained by their group-stage points; it stops with nothing changed if any difference is not explained.
     - It lists each correction (account id, old, new, excess); export that list.
     - The production-shaped rehearsal (2026-11-19) corrected 84 accounts and 10,930 points; a second run corrects 0.
   - **Then clear invalid jersey numbers:** `scripts/sql/clear-invalid-jersey-numbers.sql` (same timing). `20261124000000` allows 0–99 and one number per team. The March admin API accepted any number, and the registration form never checked duplicates.
     - It clears to "not set" every number outside 0–99, and every number two people share on a team; you decided this on 2026-11-19. Each change is listed; export the list.
     - The rehearsal cleared 10 out-of-range numbers (100–102, 600) and 6 duplicates (13, 15, 55 in two Freshers registrations).
   - **Then convert legacy free-text play styles:** `scripts/sql/normalize-legacy-play-styles.sql` (same timing). `20261130000004` accepts catalog names only. Until 8 October 2026, play styles were typed as free text.
     - It maps the unambiguous names to the catalog; the goalkeeper leftovers become Deflector and the rest Technical (your decision, 2026-11-19).
     - It stops on any other name, and each change is listed.
     - The rehearsal converted 16 players.
   - **Back up first, and wait for it:** run Actions → "Database backup" on `main` (target `production`, a note naming the scripts) and wait for "Uploaded object verified: yes" before any of the scripts below (`docs/backups.md`). Production migrations take their own verified backup automatically before they can be approved.
   - **Preview each script first, as a dry run:** replace its `COMMIT;` line with a `DO` block that raises an error reporting the counts (`RAISE EXCEPTION 'DRY RUN, nothing kept: …'`). The whole script runs, including its guards and updates, and the error undoes everything. Changing `COMMIT` to `ROLLBACK` does not work in the SQL Editor: it runs the paste as one transaction, so the rollback also discards the temporary list before it is shown.
     - Proceed only if the counts match the rehearsal (84 accounts and 10,930 points; 16 jersey numbers: 10 out of range and 6 shared; 16 play styles), or every difference is understood. Production data may have changed since the archive of 2026-11-07.
     - Then run each script as is, and export its list: it is that script's rollback record.
   - **Rehearsal result** (2026-11-19, production-shaped local clone, after these three scripts): every pending migration applied (`20261117000000`–`20261130000007`). The account-matching report showed 58 contact emails kept as match keys: 22 ready to link and 36 waiting for an account. The RPC verification passed all 20 checks.
4. **Repair the history** (separate approval; history rows only, no schema change). The simplest way is `bash scripts/production-history-repair.sh`: it asks for the Session pooler connection string and the password with hidden input, fixes common problems (stray quotes, a password that needs percent-encoding, the `[YOUR-PASSWORD]` placeholder), verifies the target is the production project before changing anything, runs the two repairs below, and stops unless exactly the two new migrations remain pending. By hand, run from `backend/` with a production connection string kept in an environment variable (percent-encoded, never typed into a shared place and never `--linked`):
   ```bash
   # production has no row for the baseline: record it as already applied
   pnpm exec supabase migration repair --status applied 20261106000000 --db-url "$PRODUCTION_DB_URL"
   pnpm exec supabase migration repair --status applied 20261106180125 --db-url "$PRODUCTION_DB_URL"
   # production lists a version that has no local file: remove its history row only
   pnpm exec supabase migration repair --status reverted <version> --db-url "$PRODUCTION_DB_URL"
   pnpm exec supabase migration list --db-url "$PRODUCTION_DB_URL"   # local and remote columns now match, except 20261117000000 and 20261118000000
   ```
   Do not use `db pull` to bring old migrations into the repository: they would run on staging and collide with the baseline. The legacy files stay in `supabase/migrations_legacy/`.
5. `20261117000000_auth_college_domain_and_new_user_triggers.sql` and `20261118000000_restrict_captain_update_team_member.sql` are then the only pending production migrations, applied by the workflow (see "Migrations in this release").

### Comparison outcomes
| Result | What it means | Next gate |
|---|---|---|
| Identical, or cosmetic differences only | Production already equals the baseline | After the manual export, you mark `20261106000000` and `20261106180125` as applied (repair, history rows only); CI then applies only `20261117000000` and `20261118000000` |
| Production has extra objects | Hand-made additions not in the repository | Either absorb them into the baseline before its first hosted run (needs a local database rebuild, which removes local-only accounts unless exported first) or leave them and document them for later cleanup |
| The baseline has objects production lacks | Marking the baseline applied would be false | A small reconcile migration, reviewed first, applied through CI after the export |
| Different function bodies or policies | Behavioural drift | Review which is correct; nothing is changed automatically |
Also confirm migration `20261117000000` is safe against production's real `enforce_college_domain()`, `handle_new_user()` and `auth.users` triggers, which the inventory includes.

**Result of the comparison (production export vs local inventory):** production matched the baseline on every table, column, RLS flag, index, policy and view. Differences were cosmetic (three CHECK constraints printed differently by Postgres 17.11 and 17.6), production's two auth functions were exactly the baseline text, and the other differences came from the local stack or from the new auth migration. No baseline change and no reconcile migration is needed.

## Migrations in this release
| Migration | What it does | Rollback |
|---|---|---|
| `20261117000000_auth_college_domain_and_new_user_triggers` | Stricter case-insensitive college-domain check, an email-change guard, profile and default-role triggers on `auth.users` | `docs/rollback/auth-college-domain-rollback.sql` |
| `20261118000000_restrict_captain_update_team_member` | Closes an exposure found in production: the 7-argument `captain_update_team_member` ran as its owner, checked nothing about the caller, had no pinned `search_path`, and was executable by `anon` and `PUBLIC`, so anyone with the publishable key could overwrite any registration member (including the email). Afterwards a captain must be **assigned to the player's team and hold the captain role**, a dictator may update any team, everyone else is refused; captains cannot change the email, the `search_path` is pinned, and `anon`/`PUBLIC` lose EXECUTE on both overloads. **Safety guard:** the migration stops without changing anything if any assigned captain lacks the captain role (see below) | **Forward-only.** Do not restore the old definition, which reopens the exposure. If captains report problems, fix forward or revert the frontend change, not the function |

Until `20261118000000` reaches production, production is still exposed. The same merge deploys the matching frontend change (the team builder no longer sends or edits an email and no longer hides a rejected save behind a silent fallback), which also works with the old database function.

## Closing the team member function exposure: exact steps

The repository work is finished and tested locally. The steps below need you (GitHub settings, secrets, a file export, a production approval). Do them in order; each is a gate.

**Before anything: GitHub settings**
1. Environment `Database Production` → **Required reviewers**: add yourself. (Today it has branch restriction `main` and the right secrets, but no reviewer, so a push to `main` would apply to production unattended.)
2. `Database Preview` and `Database Production` already have the right branch rules, secrets (`SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`) and variable (`SUPABASE_PROJECT_REF`), and `PRODUCTION_PROJECT_REF` is set.

**Staging rehearsal (no production involved)**
3. Push `develop`. The workflow's `verify` job proves the migrations on an empty local database; the `Database Preview` job applies all four migrations and the seed to the staging project.
4. In the **staging** SQL Editor run `scripts/sql/verify-captain-rpc.sql` (read-only): every row must say `t`.
5. From any terminal: `node scripts/verify-rpc-closed.mjs <staging project URL> <staging publishable key>` (Project Settings → API; the publishable key is public) must print `RESULT: CLOSED`.
6. Optional, in the staging app: sign in as the seeded captain and save a player (works); the team builder shows the stored email read-only.

**Production: before the merge**
7. **See the exposure for yourself, harmlessly:** `node scripts/verify-rpc-closed.mjs <production URL> <production publishable key>`. It uses a random player id, so it changes nothing. Before the fix it should print `OPEN` for the 7-argument overload.
8. **Captain role audit (read-only; historical, done for the 2026-11-19 release; the script was retired with `team_registrations`):** run `scripts/sql/captain-role-audit.sql` in the **production** SQL Editor. It lists team entries whose assigned captain does not hold the captain role. Share only the count and the role values. If it returns **no rows**, go on to step 10.
9. **If it returns rows, resolve them deliberately** (the migration refuses to run otherwise, rather than locking a real captain out or granting roles automatically). For each person who really is the captain, assign the role, then re-run the audit until it is empty. Run this only after reviewing the list (one person per uuid; only a `default` role is changed, any other role needs a separate decision):
   ```sql
   UPDATE public.user_roles SET role = 'captain'
   WHERE user_id IN ('<captain_id from the audit>', '<another>') AND role = 'default';
   -- a person with no role row at all:
   -- INSERT INTO public.user_roles (user_id, role) VALUES ('<captain_id>', 'captain') ON CONFLICT (user_id) DO UPDATE SET role = 'captain' WHERE public.user_roles.role = 'default';
   ```
10. **Manual export, then the migration history repair**, exactly as in "Before production runs for the first time" above.
11. **Merge `develop` into `main`** through a pull request and approve the `Database Production` job. It prints a dry run (it must list `20261117000000` and `20261118000000` only; if it lists the baseline, the stop-guard fails the job and the history repair was not done).

**Production: verify the fix**
12. In the production SQL Editor run `scripts/sql/verify-captain-rpc.sql`: every row `t`.
13. Run the probe again: `node scripts/verify-rpc-closed.mjs <production URL> <production publishable key>` must now print `RESULT: CLOSED` (it said `OPEN` in step 7).
14. Sign in to the production app as a real captain and save a player (works); as a different user you cannot change another team's player.

**If the migration stops at the guard:** it changed nothing. The message gives a count; return to steps 8 and 9, then run the `Database deploy` workflow again.

## First run, in order (each step needs your approval)
1. Staging created empty, GitHub environments and secrets set, laptop relinked to staging.
2. **Push `develop`.** The `staging` job applies all four migrations and the seed. Check staging: `supabase_migrations.schema_migrations` lists four versions and the fixture rows exist.
3. Work through the staging checks in `docs/auth.md`.
4. Complete "Before production runs for the first time", and the captain role audit in "Closing the team member function exposure".
5. **Merge `develop` into `main`** through a pull request. The `production` job waits for your approval, prints a dry run in its summary, then applies only `20261117000000` and `20261118000000`. The same merge also triggers the Pages production build: the new frontend works with the old database triggers, and CAPTCHA stays off until you enable it, so set the Pages site key before enabling CAPTCHA (see `docs/auth.md`).

## Manual runs
Actions → *Database deploy* → Run workflow on `develop` or `main`. It defaults to a **dry run** that only prints pending migrations; untick the box to apply.

## Preview seed, refresh and reports
After the migrations, the `staging` job runs, in order: `scripts/preview-seed.sh seed` (the existing `supabase/seed.sql`, in its own transaction), `scripts/preview-seed.sh verify` (read-only checks: `scripts/sql/verify-preview.sql` and `scripts/sql/verify-captain-rpc.sql`, any `false` fails the job), and a public API probe (`scripts/verify-rpc-closed.mjs`, skipped and reported as skipped unless the `PREVIEW_PUBLISHABLE_KEY` variable is set in `Database Preview`; the publishable key is public by design). The script refuses unless the project reference differs from production's, equals the linked project, and the connection address is that project's pooler. The database password only reaches `psql` as `PGPASSWORD`.

- **Reading the result:** the run's summary shows `Seed: PASSED`, a row count per table, every check as PASS or FAIL, `Verification: PASSED (n checks)` and the probe result.
- **Refreshing fixtures:** run the workflow again on `develop` (push, or Run workflow with dry run unticked). Rows are never duplicated (fixed ids). Time-dependent match state is refreshed: the live matches and upcoming fixtures re-anchor to the run time, and fixture match scores are restored. Everything else keeps `ON CONFLICT DO NOTHING`, so a tester's edits to teams, players and so on survive. The local seed behaves the same way.
- **Production:** the `production` job contains no seed, `psql` or Preview step, and a test asserts that. Never use `supabase db reset --linked`: it would wipe the project.
- **Fixture accounts cannot sign in** (no password), so Preview tests that need a signed-in role use real accounts you create and assign yourself.

## If something fails
- **Staging job fails:** nothing in production is affected. Fix forward with a new migration. A paused project (resume it) or a network error from the runner (free-plan direct connections can be IPv6-only; tell the assistant to add the pooler connection) are the usual causes.
- **`FATAL: password authentication failed` at "Preview pending migrations" (or the production equivalent):** the *Link* and *Verify the linked project* steps passed, so the access token and project reference are right; the `SUPABASE_DB_PASSWORD` secret in that GitHub environment does not match the project's database password. Reset the database password in Supabase (Project Settings → Database), use a long alphanumeric one so no character needs URL-encoding, update the secret in the **same** environment (`Database Preview` for staging, `Database Production` for production), then re-run the failed job. Never paste the password anywhere else.
- **CI frontend tests crash on the runner but pass locally:** compare `.nvmrc` with your local Node. The tooling test `node-version.test.ts` checks that `.nvmrc` satisfies every installed dependency's Node requirement.
- **Production job fails:** each migration runs in a transaction, so a failing one changes nothing. Read the job log, fix forward with a new migration, and use `docs/rollback/` for the auth triggers if needed.
- **Seed refuses to run:** the seed aborts if the database has more than 20 accounts outside its own fixtures. That is the safeguard against seeding real data; it should never trigger on staging.
- **Rolling back:** database changes are forward-fix only, backed by your manual export. There is no automatic revert.

## Player identity and season rosters (2026-11-18)

- **What changes:** migrations `20261124000000_player_identity_rosters.sql` (expand) and `20261125000000_retire_team_bound_rosters.sql` (contract) turn players into reusable identities with season roster places and retire the Freshers member table. They also replace `captain_update_team_member` with `captain_update_roster_player`. The mapping is in `docs/decisions/SL-021-player-identity-mapping.md`.
- **Before the `main` release:** run `scripts/sql/roster-mapping-dryrun.sql` on a **local restore** of production. It must list no blockers. Review each linked member's replaced values. The migration stops by itself on any blocker and changes nothing.
- **Rehearsal (local only):** `pnpm db:rehearse-rosters --yes` rebuilds the local database from the pre-SL-021 schema, its seed and edge cases, applies both migrations and checks the result and the stop path, then resets normally.
- **The anonymous probe** (`scripts/verify-rpc-closed.mjs`) now checks `captain_update_roster_player` and the two retired overloads:
  - after these migrations it prints `roster player ... CLOSED`, and `RETIRED` for both old overloads;
  - before them, the roster function does not exist yet, so it reports `INCONCLUSIVE`.
- **The staging deploy's read-only check** `scripts/sql/verify-captain-rpc.sql` expects the new function and the old overloads gone.

## Production release 2026-11-19

The first release of the canonical schema to production, in the order performed:

1. Pull request #183 (`develop` into `main`). GitHub refused "Rebase and merge" for this 159-commit pull request although a local rebase replayed cleanly with an identical tree, and "require linear history" then blocked a merge commit; the owner disabled that rule and merged with a merge commit. For a large release, use a merge commit (or a squash, after which `develop` should be realigned with `main`).
2. A manual production backup, verified: `automated-prod/manual/20261119T201728Z-44606579026-1.dump.age` (Database backup run `44606579026`). It showed production already had a migration history (4 versions, latest `20261118000000`), so `scripts/production-history-repair.sh` was not needed.
3. The three pre-production data scripts, each first as a dry run (the whole script, ending in a deliberate error so nothing is kept), then for real, in the production SQL Editor: `reconcile-league-points.sql`, `clear-invalid-jersey-numbers.sql`, `normalize-legacy-play-styles.sql`. The owner keeps the result CSVs (the rollback record). They are not run again.
4. Database deploy run `44610257088` (dispatch on `main`, `dry_run: false`): pre-migration backup `automated-prod/pre-migration/20261119T203759Z-44610257088-1.dump.age` (restore test passed), confirmed 3 minutes old at approval, then all 19 pending migrations applied through `20261130000007_drop_contact_emails`. The automatic run for the merge push (`44605660405`) was cancelled because its backup predated the data scripts.

Still the owner's: check the live site against the new schema, and attest SL-080 C4.

## Roles and assignments (SL-024): release notes and clone rehearsal

Migrations `20261201000000_roles_and_assignments` and `20261201000001_retire_team_registrations`. Both go to production in one release, because the application code and the schema change together.

**Rehearsal on the production-shaped clone** (2026-11-20; `/Users/kevinmathew/sl-prod-clone`, ports 563xx only, restored from the scheduled production backup `automated-prod/scheduled/20261120T022815Z-44660969060-1.dump.age` with the read-only R2 profile and the offline key; refreshed because this migration changes every account's role rows):
- Before: 8 captain, 2 dictator and 49 default rows; 6 registrations; no admin rows.
- Both migrations applied, guards passed. After (`scripts/sql/role-migration-report.sql`): 8 captain and 2 dictator grants (every one kept), the 49 default rows gone, 6 captain assignments, 6 registrations kept whole as history, every registration has its assignment, 0 registration names differed from the team name.
- No captain's assignment is in a season that is no longer writable, so no captain grant lapses at the next season change. Two captain grants have no assignment (they could not act before either: no registration). The dictator can assign them or remove the grant.

**Staging** (2026-11-20): the Database deploy for `a6a05c9` applied both migrations and the verification SQL; `node scripts/staging-checks.mjs` passed all 37 checks, including a captain change and its refusal, a scorer allowed on the assigned match only, and captains and normal accounts refused match writes.

**Release steps** (the owner): the `develop` into `main` pull request merged with a merge commit; wait for the workflow's verified pre-migration backup; approve `Database Production`; then run `scripts/sql/role-migration-report.sql` read-only in the production SQL Editor and compare it with the clone numbers above (the counts can differ if accounts changed since the backup).

## Canonical match events (SL-022): release notes and clone rehearsal

Migrations `20261202000000_match_events` and `20261202000001_retire_legacy_match_events`, released with the application code that reads events (live route, grading, timeline, statistics). Events are the truth; the stored score is a cache the database recomputes from non-voided events, and clients can no longer write it. A walkover or forfeit is an awarded result set by a dictator with a reason. Grading is dictator-only and a match whose events changed after grading shows "Needs regrade".

**Rehearsal on the production-shaped clone** (2026-11-20; `/Users/kevinmathew/sl-prod-clone`, ports 563xx only, already at `20261201000001` with the production backup data; both migrations applied in their own transactions, guards passed):
- 76 goal rows kept with their ids and 37 further events created from the match JSON and score surplus: **113 events**, 15 of them unattributed goals (scorer unknown, in 5 matches), shown as "Unknown scorer" until a scorer attributes them.
- Report rows: 5 `unattributed_surplus`, 21 `unparsed_minute`, 3 `walkover_candidate` (completed matches with a score and no goals: a dictator may award them as walkovers), 201 `assist_snapshot` (the retired assists counter, kept for comparison).
- Every match score unchanged, every score equals its goal events, prediction points unchanged (64080), no graded prediction flagged for regrade.
- Local edge-case rehearsal: `pnpm db:rehearse-match-events --yes` (assist equal to the scorer, own goal with assist, non-numeric minute, score-only matches, JSON-only goal; and a blocker case, more goal rows than the score, which stops the migration with nothing changed).

**Release steps** (the owner): merge with a merge commit; wait for the verified pre-migration backup; approve `Database Production`; then read `match_event_migration_report` grouped by finding in the production SQL Editor and compare with the numbers above (they can differ if matches changed since the backup).

## Production release 2026-12-02: season setup, versioned rules and the toolchain

- **Staging evidence, 2026-11-27:** season lifecycle and published rules passed their real application walkthroughs. See [season lifecycle](walkthroughs/SL-040.md#ui-walkthrough-r10) and [versioned rules](walkthroughs/SL-044.md#ui-walkthrough-r10) for their served commits and scenarios.
- **Production, 2026-12-02:** [PR #199](https://github.com/IIITK-Football/super-league/pull/199) merged at 10:19 UTC as `4c53abe`. Cloudflare Pages and the production Worker builds passed.
- The [database deploy](https://github.com/IIITK-Football/super-league/actions/runs/46859965274) completed at 10:45 UTC. The pre-migration backup and restore test passed, `@kevinmatheuu` approved `Database Production`, and the production job applied all four migrations below without seeding.
- The first post-merge CI attempt could not bind a port for its local test database. The [rerun](https://github.com/IIITK-Football/super-league/actions/runs/46859965368) passed the full gate. The owner confirmed that production was running, that the read-only counts and synthetic division check returned the expected results, and that the standalone production backup was completed.

### Migrations (after `20261205000003`)
| Migration | What it does | Rollback |
|---|---|---|
| `20261206000000_division_season_lifecycle` | New divisions and seasons start hidden, current-season rules, section labels, the lifecycle functions and `section_flags` | Forward-only; additive for existing rows |
| `20261207000000_season_rules_versions` | Rules drafts and immutable versions; turns the rules the site shows today into version 1 and fails on any mismatch | Forward-only; older code ignores the tables |
| `20261207000001_retire_rules_md` | Drops `seasons.rules_md` after checking every text has a version | Add the column again and fill it from version 1 |
| `20261208000000_home_settings` | The home page settings and carousel order, written by dictators and audited | Forward-only and additive; until it is applied the home page shows its built-in video and the latest news |

### Public pages are unavailable between the deploy and the migrations
- The **new** Worker reads `section_flags`, so season pages fail until `20261206000000` is applied.
- The **current** site reads `rules_md`, so it breaks once `20261207000001` is applied.

Merging deploys the site and Worker at once, while the migrations wait for the backup and your approval. Pick a quiet time, and approve `Database Production` as soon as the backup passes and the new site and Worker builds are green.

### Steps (owner)
1. Before merging: confirm `NODE_VERSION` is `24` for the Pages project and production Worker. Confirm the production Worker build starts at the repository root, runs `node api/scripts/deploy-production.mjs`, and is watched for changes under `api/`. Confirm the production Pages `API` binding targets `super-league-api`.
2. Open the pull request from `develop` into `main`; the `gate` runs every test group. Merge it with a merge commit.
3. Wait for the verified production backup and the green Pages and Worker builds, then approve `Database Production`. Cancel any older waiting production run.
4. Check the public home, a season's matches, standings and rules for each division, and `/dictator` → Divisions & seasons → Rules. Check that home video, play-style icons, and share images use the production media bindings. A new production home starts with the built-in clip until the owner selects a production video. `home-v3` from the synthetic seed is for local and staging.
5. Run **Actions → Database backup** (production) once more: it is the first run of the scheduled backup on the new toolchain.

The pre-migration backup is also the first run on Node 24, pnpm 12 and the new action versions. If it fails, no migration runs: stop and fix forward.

### Also in this release
The Next.js runtime is removed, dependencies and tools are updated, and `.github/dependabot.yml` starts working once it is on `main`.

## Production release: phase 6 (registration, teaming, scorer, brackets, sign-in allowlists)

Registration opens with this release. Captain applications, teaming, the phone scorer workspace, stages and brackets,
the player's own card editor and dictator-managed sign-in allowlists ship together.

### Migrations (after `20261208000000`, all forward-only)
| Migration | What it does |
|---|---|
| `20261209000000`–`20261209000012` | Season registration: settings, numbered forms, applications, identity and contact details, the player match, one position, the funnel and the review queue |
| `20261212000000` | The match's scorer may award and correct the final result; `my_scorable_matches` |
| `20261212000001`–`20261212000003` | Captain requests, teaming (offers, join links, placement) and the funnel's teaming figures |
| `20261213000000` | Competition stages, bracket slots, the penalty rule (penalties only on a level score) |
| `20261220000000` | Sign-in access rules; the Auth triggers read them; seeded with `iiitkottayam.ac.in`, so sign-up is unchanged until a dictator adds a college |
| `20261220000001` | The audit history records a single allowed address as changed, never the address |

### Rehearsal on the production-shaped clone (2026-12-09)
`~/sl-prod-clone` (127.0.0.1:56322 only), holding the 2026-11-20 production backup data. An earlier rehearsal had
applied `20261202000000` and `20261202000001` without recording them; both were verified present (the event table and
report exist, the legacy goals table, assist counts and match columns are gone) and recorded on the clone only. Then
every pending migration from `20261203000000` to `20261220000000` (29) was applied, each in its own transaction with its
history row (`apply-pending`), with no failure. Row counts before and after were identical: 479 accounts, 201 players,
200 roster places, 18 teams and team entries, 29 matches, 113 match events, 394 predictions, 3 seasons, 3 divisions,
10 role grants. The allowlist held exactly the college domain. No match held penalties, so the penalty rule had nothing
to refuse. A fresh restore drill of the latest production backup needs the owner's read-only R2 token and age key
(owner step).

### Staging
Every phase 6 item passed its walkthrough on staging (served `d4a4031`, the allowlist `eba4e01`), Chromium and WebKit;
evidence in `~/sl-review/2026-12-09-phase6-staging`. Staging's seed refused to run once 23 walkthrough accounts had
piled up; they were deleted and walkthroughs now delete their own accounts.

### Steps (owner)
1. Optional, recommended: the restore drill of the latest production backup into the clone (`docs/backups.md`), then
   re-run the rehearsal.
2. Merge the release pull request with a merge commit.
3. Wait for the verified pre-migration backup and the green Pages and Worker builds; approve `Database Production`.
   Cancel any older waiting production run.
4. Check: the home page, a season's registration page signed out, `/dictator` → Sign-in access (one entry: the college
   domain), a division's standings and fixtures.
5. Open registration: choose the season in the dictator dashboard → Registration → Window (opens, closes, teaming
   close), hostels, the form (publish it), captain applications on if wanted; publish the rules.

## Production release: phase 7 (exports, fantasy, lineups, sharing, squad rules, partner feed, pools, registration link, media port)

The first-run notes for each feature are in its walkthrough under `docs/walkthroughs/`; this section is the release as a whole.

### Migrations (forward-only; production applies whichever of these it has not recorded)
| Migration | What it does |
|---|---|
| `20261220000001` | Sign-in access audit rows are private to the server |
| `20261222000000` | Season exports and their integrity checks |
| `20261223000000`, `20261223000001` | Division fantasy: archived predictions, fantasy settings per season |
| `20261223000100` | Match lineups and starting positions |
| `20261223000200` | Match sharing: the target rule, copy and pinned match |
| `20261223000300` | Squad composition rules and the scouting pool |
| `20261223000400` | The partner feed: read-only fixtures and results for other websites, with keys |
| `20261226000000` | "Registration link only" visibility for divisions and seasons |
| `20261227000000` | Pools and best-placed qualifiers (groups, entries, hand-set order) |
| `20261228000000` | The media port (`media_moves`, `media_rewrite_log`, dictator-only functions); it changes no stored address by itself |

### Rehearsal on the production-shaped clone (2026-12-10)
`/Users/kevinmathew/sl-prod-clone` (ports 563xx only) was at `20261220000000` (56 recorded). Applying the 11 pending migrations, each in one
transaction with its history row, succeeded (67 recorded, last `20261228000000`). Row counts before and after were identical: divisions 3,
seasons 3, teams 18, team entries 18, players 201, roster places 200, matches 29, match events 113, season player stats 55,
news 11, role grants 10. Every division and season stays `public`; the media port tables exist and are empty. The clone's players hold no portrait
addresses (it is sanitised), so the address rewrite itself is rehearsed on staging, not here.

### Staging
Pushes to `develop` applied each migration with the synthetic seed. The browser walkthroughs for every item above (exports, fantasy, lineups,
sharing, squad rules, legal pages, partner feed, pools, registration link, media port) are run against staging on the served commit and recorded
in each item's walkthrough.

### Release steps (the owner)
1. Merge the `develop` into `main` pull request with a merge commit.
2. Wait for the workflow's verified pre-migration backup, then approve `Database Production`.
3. After `main` deploys the Worker and site, in the dictator dashboard open **Club, Media** (`/dictator/club/media`): **1. Plan**, read the counts
   (missing files and anything unplaced are listed and never invented), **2. Copy and verify** until every move is verified (each copy is read back and
   its SHA-256 compared), then **3. Change addresses**. **Undo** restores every address exactly. The old buckets are only ever read.
4. Set the repository secret `R2_BUCKET_NAME` (used by the screenshot job) to `sl-prod-media-screenshots/screenshots`, so the sync lands under the folder the
   Worker reads.
5. Retire the old buckets only after a rollback window and your go-ahead; deleting any of them is a separate, final decision.

Every production bucket now has a custom domain: `media-<news|players|logos|video|playstyles|screenshots>.superleague.dpdns.org`. The old domains stay on the old
buckets, so old addresses keep working until retirement.

## Production release 2026-12-11: phase 7 follow-ups

What ships: the home video opens turned on phones and turns upright on scroll; a minimal loading screen (the division's logo
and a line filled by real progress) holds the opening until its first frame; dictators edit a division's slug, short name and
colour on **Club, Divisions**. Seeded divisions get synthetic emblems, but that is seed only: production never runs the seed.

### Migration (after `20261228000000`)
- `20261229000000_division_slug_edit`: replaces `update_division` so it also accepts `slug`. No table or data changes; the
  table's own checks still refuse a malformed (23514) or taken (23505) slug. Rollback: re-apply the previous function body
  from `20261206000000_division_season_lifecycle.sql`.

### Release steps (the owner)
1. Merge the `develop` into `main` pull request with a merge commit.
2. Wait for the workflow's verified pre-migration backup, then approve `Database Production` (cancel any older waiting run).
3. Smoke check after the site deploys: on **Club, Divisions** save a division's short name and colour; on a phone, the home page
   shows the division's logo and the loading line before the video. Renaming a slug moves the division's pages, and links
   shared with the old address stop working, so change one only when you mean it.

## Production release: phase 8 (the match centre)

What ships: the match story (goal detail, missed penalties, substitutions, half time, the timeline in chapters), the
shoot-out kick by kick, the match clock in seconds with periods, injury and extra time, the scorer recording a match from
one phone screen (offline queue and replay, account-bound scorer invitations), the quality sweep, registration link mode
turning the Registration section on, and teaming that can open while registration is still open.

Held back to phase 9 (owner, 2026-12-12), and not in this release: the match page rebuild with line-ups on the pitch
(SL-124), the match card as the squad FUT card (SL-126), links on every name (SL-127), the referee role (SL-125), the
screenshot credential rotation (SL-074) and the final legacy sweep (SL-102).

### Migrations (forward-only; production applies whichever of these it has not recorded)
| Migration | What it does |
|---|---|
| `20261230000000` | Offline scoring receipts (a queued action is applied once) and account-bound scorer invitations |
| `20261231000000` | Match events carry goal detail (penalty, free kick, header), missed penalties, substitutions and half time |
| `20261231000001` | Registration link mode turns the season's Registration section on |
| `20261231000002` | Shoot-out kicks are match events; the stored shoot-out totals follow them |
| `20261231000003` | The match clock: period, the instant it last started and the seconds played, injury and extra time |
| `20261231000004` | A season may open teaming at its own time (`teaming_opens_at`), blank meaning when registration closes |

### Rehearsal on the production-shaped clone (2026-12-12)
`/Users/kevinmathew/sl-prod-clone` (ports 563xx only) was at `20261228000000` (67 recorded). Applying `20261229000000` and the six above, each in one
transaction with its history row, succeeded (74 recorded, last `20261231000004`). Row counts are unchanged from the phase 7 rehearsal:
divisions 3, seasons 3, teams 18, team entries 18, players 201, roster places 200, matches 29, match events 113,
season player stats 55, role grants 10; every match keeps its score.

### Staging
Pushes to `develop` applied each migration with the synthetic seed, and each item's walkthrough records its staging run on the served commit.

### Release steps (the owner)
1. Merge the `develop` into `main` pull request with a merge commit.
2. Wait for the workflow's verified pre-migration backup, then approve `Database Production` (cancel any older waiting run).
3. Smoke check after the site deploys: on a phone, open a live match and see the clock tick in seconds; as a scorer, record a goal
   and a substitution from the one screen; on a season with teaming set to open early, see teaming open while registration is open.

## Production release: phase 9 (the match page, the referee, other colleges, the full FUT card)

What ships: the match page rebuild (timeline, line-ups on the pitch, table and head-to-head), the match card as the squad
FUT card scaled down, a link on every player, club and match name, the referee role (clock and cards from one phone
screen), sign-in access patterns such as `*.ac.in`, Google's account hint following the allowlist (One Tap also offers
the college domain last signed in on the device), and the full FUT card required at registration (positions, foot,
jersey, overall rating, play style, the six stats and a 500 × 500 PNG portrait), enforced by the server.

### Migrations (forward-only; production applies whichever of these it has not recorded)
| Migration | What it does |
|---|---|
| `20261231000005` | The referee role, referee assignments (a season or one match) and the referee's clock and card functions |
| `20261231000006` | Sign-in access domain rules may use `*` (`*.ac.in`); plain rules still match exactly |
| `20261231000007` | `signin_access_hint()`: the one plain allowed domain, or none, for Google's account hint |
| `20261231000008` | Registration refuses an incomplete FUT card; positions, foot and jersey are always asked; the card is applied to the player, or kept on an application in review and applied when it is linked; a player cannot clear a card part |

Existing players are not changed: one with an incomplete card is asked for the missing parts the next time they register.

### Rehearsal on the production-shaped clone (2026-12-13)
`/Users/kevinmathew/sl-prod-clone` (ports 563xx only) was at `20261231000004` (74 recorded). Applying the four above, each in one
transaction with its history row, succeeded (78 recorded, last `20261231000008`). Row counts are unchanged: divisions 3,
seasons 3, teams 18, team entries 18, players 201, roster places 200, matches 29, match events 113, season player stats 55,
role grants 10, applications 0, sign-in rules 1; the sum of all scores is unchanged (113). Sign-in behaves as before:
the one rule `iiitkottayam.ac.in` still allows that domain and refuses `iitm.ac.in` and `gmail.com`, and the hint is
`iiitkottayam.ac.in`, so Google keeps offering only college accounts until a pattern is added.

### Staging
Pushes to `develop` applied each migration with the synthetic seed. SL-124 to SL-127 record their staging runs; the
registration walkthrough (`scripts/ui-walkthrough/registration.mjs staging`) passed on staging at `dac18174` after
`20261231000008` deployed: 8 applicants registered and every stored card is complete; a 400 × 400 portrait and a submit
without a card were refused.

### Release steps (the owner)
1. Merge the `develop` into `main` pull request with a merge commit.
2. Wait for the workflow's verified pre-migration backup, then approve `Database Production` (cancel any older waiting run).
3. As a dictator, on **Sign-in access**, add `*.ac.in`.
4. Smoke check: sign in with a non-IIITK `.ac.in` Google account; start a registration and see every card question,
   including the portrait, asked before Register; as a referee on a phone, book a yellow.

## Production release: phase 10 (sharing, posters, team delete, news covers, the registration lock, Google verification)

What ships: short links and one link-preview system with automated or custom previews; fixture and result posters drawn in
the browser; deleting a team with no fixtures; a required 1024×512 news cover; "Played here before?" asked first at
registration, where Yes locks the form until a dictator links the player; and the Google site verification file.

### Migrations (forward-only; production applies whichever of these it has not recorded)
| Migration | What it does |
|---|---|
| `20261231001000` | A registered team with no fixtures can be deleted |
| `20261231001001` | Saving a news article requires a cover |
| `20261231003000` | Fixture poster columns, staleness triggers and the recorder |
| `20261231003001` | Link previews, short links and Share settings |
| `20261231003002` | A returning player's match request comes before the registration form |
| `20261231003003` | Result posters, stale posters never shown, a short link per poster version, the season's poster background |
| `20261231003004` | Live matches expire 150 minutes after kickoff and await result confirmation |
| `20261231003005` | Floodlight replaces Stadium and affected posters are marked stale |
| `20261231003006` | Registration recovery uses revisions and preserves valid answers |

### Rehearsal on the production-shaped clone (2026-12-13)
`/Users/kevinmathew/sl-prod-clone` (ports 563xx only) was at `20261231000008` (78 recorded). Applying the first six migrations, each in
one transaction with its history row, succeeded (84 recorded, last `20261231003003`). Row counts are unchanged: divisions 3,
seasons 3, teams 18, team entries 18, players 201, roster places 200, matches 29, match events 113, news 11, role grants 10,
applications 0, sign-in rules 1; the sum of all scores is unchanged (113). No existing match is marked stale or in need of a
poster. The last three migrations were also verified on the guarded local and staged databases.

### Offline restore and full rehearsal

The [December 12 pre-migration backup](https://github.com/IIITK-Football/super-league/actions/runs/48965480558/attempts/3)
was decrypted offline and restored with sanitization into the dedicated local clone on port 56352. The encrypted
checksum and all 64 table counts matched the manifest, as did the migration count (73) and latest version. The rehearsal applied all 14 pending
migrations through `20261231003006` (87 versions). Every original table count, match score, role grant and registration
application identity was unchanged. No expired LIVE matches or Stadium settings remained. This is a restore of the
December 12 backup, with the pending migrations rehearsed on the restored data.

### Release steps (the owner)
1. Run the [restore drill](backups.md#restore-drill-owner-local-only-monthly-and-before-every-production-cutover) with the owner's read-only backup access and offline age key. Rehearse the remaining migrations on that isolated clone and review the results before merging.
2. When the required `gate` check is green, merge [PR #218](https://github.com/IIITK-Football/super-league/pull/218) with a merge commit.
3. Wait for the verified pre-migration backup and green Pages and Worker builds, then approve `Database Production` for the current run. Cancel older waiting runs. Verify the job reaches `20261231003006` without seeding.
4. Google sign-in for other colleges:
   - Search Console: use the production URL-prefix property `https://super-league.pages.dev/`, choose the HTML file
     method and press Verify. The production release contains the matching Pages verification endpoint. Staging is
     behind Cloudflare Access and serves the file to authenticated requests.
   - Google Cloud, Google Auth Platform, the production client's project: **Audience**, Make external, then Publish app;
     **Branding**, home page, `/privacy`, `/terms` and authorised domain, then Verify branding. When the status is
     **Ready to publish**, select **Publish branding**.
   - As a dictator, on **Sign-in access**, add `*.ac.in` (keep `iiitkottayam.ac.in`).
5. Review post-release counts and references against the rehearsal. Smoke-check that a non-IIITK `.ac.in` Google account signs
   in, a `gmail.com` account sees the organisers message, returning-player registration locks for review, and a fixture's short
   link shows its poster in WhatsApp.
6. Complete the [credential review](plans/SL-074.md), then review the [legacy retirement evidence](plans/SL-102.md) and confirm the rollback window before approving removal of any old media fallbacks.

## Staging release fixes

The follow-up migrations add a 150-minute deadline from kickoff, Floodlight as the default share artwork, and revision-checked
registration recovery. They run through the existing database deployment workflow. The Worker’s scheduled handler repeats the
clock sweep every minute. A scorer confirms the result after expiry.

After the staging Pages Function is deployed, the owner adds Cloudflare Access public path overrides for
`/s/*`, `/j/*`, and `/share/floodlight-1200x630.jpg` on `develop.super-league.pages.dev`. Verify those paths without a session.
A browser following a share link reaches the protected match, article, registration, or `/join/` page. Remove the three overrides
to restore full staging protection. The crawler check and a fresh WhatsApp share are separate release checks.

## Home video CDN cutover

The custom video domain requires Cloudflare CDN caching for both HLS playlists and segments. The Worker already
caches video at the edge and serves it until the custom domain passes the checks below.

1. In the `superleague.dpdns.org` Cloudflare zone, create a Cache Rule with this expression:

   ```text
   (http.host eq "media-video.superleague.dpdns.org"
    and starts_with(http.request.uri.path, "/video/home-v")
    and (ends_with(http.request.uri.path, ".m3u8") or ends_with(http.request.uri.path, ".ts")))
   ```

   Select **Eligible for cache**. Set Edge TTL to **Ignore cache-control header and use this TTL**, one year. Set
   status-code TTL for 400–599 to **No store** and browser TTL to **Respect origin**. Publish every new clip in a new
   `home-v<N>` folder. To verify the rule on staging first, use `stg-media-video.superleague.dpdns.org` in the expression,
   `https://develop.super-league.pages.dev` as the origin, and a clip in the staging bucket.
   [Cloudflare Cache Rules settings](https://developers.cloudflare.com/cache/how-to/cache-rules/settings/)
2. Verify the active production clip is present under `video/` in `sl-prod-media-video`. Send two identical GETs to its
   master playlist, a variant playlist, and a segment with `Origin: https://super-league.pages.dev`. Check for HTTP 200,
   `CF-Cache-Status: HIT` on the repeat, and `Access-Control-Allow-Origin: https://super-league.pages.dev`.
   Check that the playlists reference files within the clip's folder and that the browser can play and seek on a phone.
3. Once those checks pass, enable `MEDIA_BASE_VIDEO` in the production section of `api/wrangler.jsonc` through the
   normal release workflow. Verify the home page loads the playlist and segments from the custom domain. To roll back,
   remove the variable so the site uses the Worker path again.

## Rebuilding staging

Staging holds only synthetic data, and the seed only adds rows, so a changed seed (new names, images or divisions) does not
reach rows that already exist. To rebuild it: GitHub, Actions, **Database deploy**, **Run workflow**, branch `develop`, tick
`rebuild_staging` (it applies even if `dry_run` is left on). The staging job drops and re-applies the staging schema (`supabase db reset --linked
--no-seed`), then runs the guarded seed and its checks. The step runs only in the staging job, only for a manual run of
`develop`, and only after the production refusal and the linked-project check; production is never reset or seeded. Afterwards
run `node scripts/test-accounts.mjs staging` (accounts are wiped) and `node scripts/media-fixtures.mjs staging --apply` (points the
home page at the uploaded video again; the media itself stays in R2).

