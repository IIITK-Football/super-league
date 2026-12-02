# Current checkpoint

The live relay checkpoint shared by Claude (main checkout, `develop`) and Codex (`../super-league-codex`,
`codex/work`). The agent that stops rewrites this file last, after committing its work. See `AGENTS.md` for the
handoff steps.

## Current status (2026-12-02)

Phase 5 is complete. `791194f` closes SL-112. The gate from `9fd7a7f` passed all 13 active groups, including 639 pgTAP checks. `aaa34cd` aligns the earlier role walkthrough with the new workspace behavior. Both branches were synchronized at `aaa34cd` before this handoff update. No tracked implementation files are in flight.

### Start here

1. Read [SL-045](../../backlog/items/SL-045.md), then the [registration schema walkthrough](../walkthroughs/SL-042.md), [season setup walkthrough](../walkthroughs/SL-044.md), and [design rules](../design/DESIGN.md). Review the applicant and dictator screens before building. Phase 6 is unblocked and SL-045 has not started. Record its start with `pnpm work start SL-045` when implementation begins.
2. Inspect the existing registration schema, rules versions, and account-linking functions before choosing migrations or API changes. The first slice should exercise one real applicant flow through the UI and database. Carry forward private identity review, atomic first-time player creation, same-entry edits, rules-version acknowledgment, and capacity and waitlist ordering under concurrent reviews. The backlog item defines the full acceptance scenarios.

### Phase 5 evidence and working state

- `cdb8763` implements Test mode and moves scorer Live Matches to `/workspaces/scorer/live`. `/dictator` is dictator-only. Normal user uses fan42 to keep fan02 available for the player-linking fixtures. `f1c6d0b` adds the fixed fixture lookup to the role audit.
- `9a1f5d4` records the owner attestation and ten passing Chromium steps each on local `cdb8763` and staging `d90417c`. The approved staging seed deployment succeeded without a rebuild. The staging Access service token worked from Keychain and the anonymous persona request was refused. See the [SL-112 walkthrough](../walkthroughs/SL-112.md).
- Both Test mode routes check the server-side flag, environment and exact Supabase endpoint before calling Supabase. A separate deploy check rejects the flag in the production configuration. The 25 focused route, deploy and key-usage tests passed on rerun. Live production routing and its Pages-to-Worker binding were outside verification.
- Local Supabase on 54322 is seeded. The six password-based test accounts were restored after the phase gate. For clean pgTAP, use the guarded reset of the synthetic local database, run the tests, then restore those accounts with `node scripts/test-accounts.mjs local`. Use Node 24 and pnpm 12.23.0. The Codex shell used the session launcher at `/tmp/sl-phase5-bin` because they were absent from its default PATH.
- The separate frontend ESLint check reported prop-validation and unused-code errors in touched files. The required phase and backlog gates passed. Existing untracked `.pnpm-store/` and `backend/` were left in place.

## Prior status (2026-12-02: Codex close-out checks)

- PR #199 release gate failed because five frontend test suites initialized the Supabase client with no local environment. 2485c85 mocks the client at the test boundary. With both Vite variables empty, all 448 runnable frontend tests passed (20 skipped). Strict file and backlog checks passed.

- `de7249c` started SL-034, SL-082, SL-081 and SL-101. `8aa431d` records the evidence and corrects the contributor docs.
- **SL-034 done (`1e964df`):** `api-services` and `config` passed. Reused the recorded rollback, active-flow parity, and post-move staging routing. The owner confirmed production was already routed and working and directed close-out. The walkthrough records the early Vercel retirement.
- **SL-082 done (`acdfb3f`):** local Vite, Worker, and seeded Supabase smoke passed. Loaded 68 synthetic media objects and passed all seven home playback checks. `tooling` and `config` passed on a clean tracked tree.
- **SL-081 done (a9139eb):** the owner applied Contributor review, ruleset 28560252. GitHub verified one code-owner approval, stale review dismissal and Kevin-only bypass on develop, and write access or higher for all three owners. The tooling group passed.
- **SL-101 done (a2ce5aa):** PR #199 deployed `4c53abe` on 2026-12-02. Verified pre-migration backup and restore, four migrations without seeding, and green main CI. The owner confirmed the production counts, seed-separation check, and standalone backup. The local database and tooling groups passed after a guarded reset, then the six local test accounts were recreated.
- Local Supabase checked on port 54322, with `home-v3` restored from the local synthetic fixture script. Backlog validation passed. Staging and production were not exercised this session. There are no tracked files in flight.

**Then next:** SL-112 remained paused at the owner’s request. It is the sole open Phase 5 item and the phase gate still blocks SL-045. Backlog order is unchanged.

## Prior checkpoint (2026-12-02: Claude stopped, handing to Codex)

Everything below is committed and pushed to `develop`. `main` and production were not touched. `pnpm work status`: Phase 5 is
open only for SL-034, SL-081, SL-082, SL-101 (close-outs) and SL-112 (paused).

**Done this session**
- **SL-071** media storage: every bucket the site serves is read through an R2 binding (`R2_VIDEO`, `R2_PLAYSTYLES`, `R2_SCREENSHOT`,
  `R2_FRESHER`); `backup` is deliberately unbound; no bucket host in code or the frontend. Inventory in `docs/storage.md`. Also fixed a
  500 when a team whose stored short name predates the 2 to 5 character rule changed its logo.
- **SL-110** one backend: handlers `api/src/handlers/*.ts`, shared code `api/src/lib`, tests `api/test/<group>/` (flat API tests in
  `api/test/api-services/`), the Supabase project at `supabase/` (project id stays `backend`: it names the Docker containers and
  volumes), `backend/` removed. Run the Supabase CLI and `pnpm db:*` from the repository root. Staging-check secrets are
  `.env.staging.local` at the root (template `.env.example`).
- **SL-111** fictional seed: divisions Harbor League (`harbor-league`, league), Ridge Cup, Summit Trophy; real slugs gone from the
  API, scripts, seed and non-test frontend code (scan test). The one exception is the bracket presentation in `ScheduleMatches.jsx`
  and `standingsConfig.js` until SL-054. The default division is the first public division by sort order; a stored division that no
  longer exists falls back to it. The legacy video stream names and the `freshers`-named upload route are gone (`/admin/player-image`).
- **SL-106** synthetic media: `scripts/media-fixtures.mjs local|staging [--apply]` draws images and a football-scene home video in code
  (no AI generation, no production media), stored as a portrait file turned on its side, as the page expects. Folder `home-v3` in both
  environments. Walkthrough `scripts/ui-walkthrough/home-video.mjs`.
- **SL-109** division logo: dictator-only `POST/DELETE /api/admin/divisions/:id/logo`, a Logo section in Divisions & seasons, PNG only.
  Walkthrough `scripts/ui-walkthrough/division-logo.mjs` passes on local and staging.
- **Seed art:** varied generated SVG news covers, transparent portrait cut-outs, crests (the code shrinks to fit), reused by index.
- **Workflow option:** Database deploy has a manual `rebuild_staging` input (develop only, staging job only) that wipes, re-migrates
  and reseeds staging. The seed only inserts, so a changed seed reaches existing rows only through a rebuild.
- **Local dev address:** Vite now binds `127.0.0.1:5173` (the documented address); `localhost` works too.
- A home-page API test used to blank `home_settings`; it now restores what it found. The seed sets the home video to `home-v3`, so a
  reset or rebuild keeps it.

**Paused:** SL-112, a Test mode role switcher (owner: "we will do later"). Planned and marked started, **no code written**. Plan:
`docs/plans/SL-112.md` (dev-only Worker routes `GET /api/dev/personas` and `POST /api/dev/session` gated by `SL_DEV_LOGIN`, the
environment and the Supabase project; a Test mode pill; pure scorer and editor seed accounts; production refused by config and a
deploy check).

## Local and staging state

- **Local:** Supabase on 54322 was reset last and the six test accounts recreated (`~/sl-test-accounts/local.txt`). Those accounts make
  2 or 3 pgTAP assertions fail (no passwords, role counts) until the next reset: to run pgTAP green, `bash scripts/local-db.sh reset --yes`,
  `bash scripts/local-db.sh test`, then `node scripts/test-accounts.mjs local`. Local R2 (under `api/.wrangler`) holds the fixtures. The
  Worker (8787) and Vite (5173) were started from Claude's session and may be gone: `pnpm --dir api dev`, `pnpm dev:frontend`.
- **Staging:** rebuilt and reseeded; only the three fictional divisions; home page plays `home-v3` (checked 7/7); test accounts in
  `~/sl-test-accounts/staging.txt`. It still has the seed from before the crest-size fix and the home-video seed line: the next rebuild
  (Actions, Database deploy, Run workflow, tick `rebuild_staging`) brings them, then `node scripts/test-accounts.mjs staging`.
- Never reuse a video folder name (browsers cache segments for a year): the next clip takes the next `home-vN`.

## Prior next step

Take the next open item in `backlog/phases.md`: the Phase 5 close-outs **SL-034** (retire the Next.js backend after verified parity;
much is done by SL-110, verify and close), **SL-082** (reconcile contributor setup after the cutover: check `CONTRIBUTING.md`, the
READMEs and `docs/local-development.md` against the new layout), **SL-081** (CODEOWNERS and branch review requirements: the GitHub side
is the owner's) and **SL-101** (data migration and staged release: production steps are the owner's). Then Phase 6: SL-045, SL-050,
SL-054. SL-112 only when the owner says so.

Workflow reminders: `pnpm work start SL-xxx` edits the item file, so **commit that before `pnpm work done`**; if `pnpm work check` says
the evidence was not recorded on a clean tree, commit and run `pnpm work rerecord SL-xxx`. The walkthrough rule lines must be exactly
`pass` or `n/a: reason`. Stage files by name (`git add -A` on `.github` would sweep in the untracked `agents`, `hooks`, `skills`).

**Not verified:** CI results for the latest pushes (the owner prefers no polling), the home intro motion on a real device after the
video became a portrait file (the owner asked whether the first rotate-then-settle is gone), crests and logos in Safari, signed-in
screens on a real phone, and the real designers' division logos. Public season pages and the season setup release are unchanged
(production untouched).

## Owner preferences (this session)

- No AI image or video generation; assets drawn or encoded by code are fine. Keep output short, work inline, no subagents, no CI polling.
- Staging and local hold only synthetic content: no production media, no real league or team names (only the play-style icons are shared).
- Do not repeat long scripted iterations on media; ask before heavy rework.

## Owner actions

- Optional: a staging rebuild (above) for the crest and home-video seed changes.
- Delete the git-ignored leftovers in `backend/` (`.env.local`, `node_modules`, `.next`, `tsconfig.tsbuildinfo`) after checking `.env.local`.
- `tests/gate-exemptions.json` still lists exemptions for files that no longer exist (owner-protected; left alone).
- Try the home video on an iPhone; confirm fair-play weighting (yellow 1, red 3) before a product page uses it.
- Season setup release, on your go-ahead only: follow "Next release" in [`docs/release.md`](../release.md). Check Dependabot and the many dependency alerts on `main` after it.

## Codex worktree

`../super-league-codex` (`codex/work`). It was at `9fd7a7f`, an ancestor of `develop`, so syncing is a fast-forward. It held a stray
uncommitted edit (an editor command pasted into the `CONTRIBUTING.md` heading), which the sync step set aside in a git stash
(`git stash list` in that worktree to recover or drop it). The repository layout changed, so move any git-ignored files it kept:
`backend/supabase/.env` to `supabase/.env`, `backend/.env.staging.local` to `.env.staging.local`, then `pnpm install`.

## What SL-090 left behind

- `frontend/src/design/tokens.css` (the one token set), `frontend/src/components/ui/` (primitives), `/design` (public, unlinked, noindex review page). Rules: [`docs/design/DESIGN.md`](../design/DESIGN.md), [`PRODUCT.md`](../design/PRODUCT.md), [`sbb-research.md`](../design/sbb-research.md). Walkthrough: [`docs/walkthroughs/SL-090.md`](../walkthroughs/SL-090.md).

## Working with the owner on design (read before any visual work)

- The reference is the owner's mockup (`~/repos/super-league-mockup-workshop/`): black, few colours, restraint. Current: near-black cards, faint grey hover with a 1px accent line, ice blue `#99d9d9`, light grey header with a violet selected division.
- Rejected: invented palette, font and shape variants, a volt green, mint hover, tinted greys, filler explanatory copy, a glass play button, animated-image video placeholders, reworked opening scroll, slants and wipes.
- What worked: rendering a few options onto the real page for the owner to pick, then changing only that. Check 320 to 390 px for sideways scroll or overlap before reporting.
- Home video: one stitched HLS file stored as a portrait file holding a sideways scene (the page turns it -90 degrees), on every division, opening at rotating dictator timestamps. hls.js everywhere it is supported.

## Carry into later items

- **SL-050 (scorer).** The `/design` scorer is appearance only and gets own goals and cards wrong. An unfinished rewrite built to `POST /admin/matches/live` may be in `git stash` on the owner's machine ("design: scorer rebuilt to the live match API"). Rules: one-tap goal with scorer and assist added later; an own goal is recorded on the player's own team and counts for the other; assists only on goals and never the scorer; a card needs a player; minute 0 to 150, added time 0 to 30; the event version on corrections and a reason on removal; clock, half time and penalties. GitHub issue #198 describes the workspace for a contributor.
- **SL-054 (brackets).** Replaces the slug-keyed bracket presentation that SL-111 left as its one exception.
- A new type size must also be added to `frontend/src/utils/cn.js`. `useApi` reports `failure`, not `error`; `fetchApi` now sends file uploads without a JSON content type.

## Held back on purpose

- **Supabase CLI stays on 2.x** (2.122.1): version 3 changes `init` and `db push` defaults that the backup script, `db-deploy.yml` and the guard depend on.
- **ESLint stays on 9**: `eslint-plugin-react` supports no later major.
- A staging browser connection stall from the owner's machine can make scripts slow or fail once; the fixture upload retries.

## In flight

Untracked `.github/agents`, `.github/hooks`, `.github/skills` and `.pnpm-store/` predate this work and were left alone. A contributor pull request (#197, site revamp) is open: check it against `docs/design/DESIGN.md` before any of it is taken. Contributor prototypes: #185 for SL-050, #186 for SL-053, #187 (design system, done).

## Remaining order

1. Phase 6 follows SL-045, SL-050, then SL-054.
2. Phase 7 follows SL-053, SL-104, then SL-043. Phase 8 is SL-061.
3. Phase 9 is SL-099. Phase 10 covers extensions and deferred items, with SL-102 last.
