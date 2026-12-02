# Current checkpoint

The live relay checkpoint shared by Claude (main checkout, `develop`) and Codex (`../super-league-codex`,
`codex/work`). The agent that stops rewrites this file last, after committing its work. See `AGENTS.md` for the
handoff steps.

## Status

- 2026-12-02: Claude stopped. Everything is committed and pushed to `develop` (head before this note: `7777b2d`). `main`
  and production were not touched.
- Owner design round after testing feedback, built outside a backlog item: black ground with an ice blue accent and a
  violet selected division, bigger headings and leader figures that count up, no sideways scrolling on public pages,
  leaders link to their player, the account cell goes straight to sign-in or the card editor with the other parts as
  pills, and the full player view is back with a larger card. `docs/design/DESIGN.md` records the rules.
- Tried and rejected: reworking the home opening scroll (restored as it was), other palettes and tints, slanted shapes,
  wipe transitions and lines drawn by the scroll.
- Players editing their own name, rating, attributes and play style stays in SL-104, in its order (owner, 2026-12-02).

## SL-071 and SL-110 done (2026-12-02)

**SL-071:** media is read through bindings only (video, play-style icons, share images, older portraits; `backup` unbound), no bucket
host in code. Staging and local hold only synthetic content (owner rule): `sl-staging-playstyles` has the 34 icons; `sl-staging-screenshot`
and `-fresher-images` are empty on purpose; **`sl-staging-intro` already holds a `home-v1` video (4.9 MB segment) that was not placed
this session. If it is a production clip, SL-106 replaces it with a synthetic one.**

**SL-110:** one backend. Handlers are `api/src/handlers/*.ts`, shared code `api/src/lib`, tests `api/test/<group>/` (flat API tests are in
`api/test/api-services/`), the Supabase project is `supabase/` at the root, and `backend/` is gone. Run the Supabase CLI and
`pnpm db:*` from the repository root. The staging-check secrets file is now `.env.staging.local` at the root (template `.env.example`).
The Supabase `project_id` stays `backend` (container and volume names). API suite 1060, frontend 429, pgTAP 637. Local DB was reset
once (guarded) and the six test accounts recreated (`~/sl-test-accounts/local.txt`; they make pgTAP's "no passwords" test fail until the
next reset, as before).

**Owner:** the checkout still has git-ignored leftovers in `backend/` (`.env.local`, `node_modules`, `.next`, `tsconfig.tsbuildinfo`);
delete after checking. The Codex worktree needs `git merge --ff-only develop`, then to move its `supabase/.env` and
`.env.staging.local`. `tests/gate-exemptions.json` has stale `backend/*` entries (owner-protected; left alone).

**SL-111 and SL-106 (2026-12-02):** SL-106 is done: synthetic media for local and staging (`scripts/media-fixtures.mjs`, folder `home-v3` in both,
walkthrough `scripts/ui-walkthrough/home-video.mjs`). SL-111 is built and pushed (fictional seed divisions Harbor League, Ridge Cup, Summit
Trophy; varied generated art; real slugs gone from the API, scripts and seed; a scan test; the bracket presentation in `ScheduleMatches.jsx` and
`standingsConfig.js` is the one exception until SL-054) but **not done**: the seed only inserts, so staging still holds the old real-named
divisions beside the new ones. **Owner:** run `~/sl-owner-steps/staging-rebuild.md`, then I run the staging checks and `pnpm work done SL-111`.
Never reuse a video folder name (browsers cache segments for a year): take the next `home-vN`.

**SL-111 is done** (staging rebuilt; the one-click `rebuild_staging` option in the Database deploy workflow wipes and reseeds staging). **SL-112 (Test mode
account switcher for local and staging) is planned and started, not built:** the plan is `docs/plans/SL-112.md` (dev-only Worker routes
`GET /api/dev/personas` and `POST /api/dev/session` gated by `SL_DEV_LOGIN`, environment and Supabase project; a Test mode pill in the site;
pure scorer and editor seed accounts). The owner paused it on 2026-12-02 ("we will do later"); no code was written.

**Next:** the rest of Phase 5 in `backlog/phases.md` (SL-095, SL-091, SL-097, SL-092 need the owner's references first).

## Exact next step

Start SL-111, then continue `backlog/phases.md` order. SL-109 (optional division logos) was added in Phase 5. The scorer
workspace is described in GitHub issue #198 for a contributor. A contributor pull request (#197, site revamp) is open:
check it against `docs/design/DESIGN.md` before any of it is taken.

Not verified: CI and the staging deploy for the pushes of 2026-12-01 and 02, signed-in screens in a real browser, a real
phone, a player with a portrait, play style or several seasons, the changed-file test mapping, and the real home video
(`home-v3`). The owner's earlier pending steps are in [the redesign handoff](2026-11-30-redesign-owner-steps.md).

Test accounts: `node scripts/test-accounts.mjs local|staging` writes passwords to `~/sl-test-accounts/`. Run local again
after a database reset.

## What SL-090 left behind

- `frontend/src/design/tokens.css` (the one token set), `frontend/src/components/ui/` (primitives), `/design` (public, unlinked, noindex review page: division page on real data, parts, example scorer). Existing pages are **not** restyled; each adopts the system in its own item.
- Rules: [`docs/design/DESIGN.md`](../design/DESIGN.md), [`PRODUCT.md`](../design/PRODUCT.md), [`sbb-research.md`](../design/sbb-research.md). Walkthrough: [`docs/walkthroughs/SL-090.md`](../walkthroughs/SL-090.md).
- Verified: 374 frontend tests (20 local-only skipped, not rerun), the site build, the changed-file mapping against `9fd7a7f`, and Chromium walkthroughs locally (`7d50b20`) and on staging (`a1d3d88`). Later commits change documents and records only.

## Working with the owner on design (read before any visual work)

- The reference is the owner's mockup (`~/repos/super-league-mockup-workshop/`): black, few colours, restraint, the project's own values. Current: near-black cards, faint grey hover with a 1px accent line, ice blue `#99d9d9`, light grey header with a violet selected division.
- Rejected: invented palette, font and shape variants ("reek of AI"), a volt green, mint hover, tinted greys, filler explanatory copy, a glass play button, animated-image video placeholders.
- What worked: rendering a few options onto the real page for the owner to pick, then changing only that.
- Home video: one stitched HLS file stored sideways, on every division, opening at rotating dictator timestamps; never gated on a section switch. hls.js everywhere it is supported. Safari's own start button is enough in Low Power Mode.

## Carry into later items

- **SL-050 (scorer).** The `/design` scorer is appearance only and gets own goals and cards wrong. An unfinished rewrite built to `POST /admin/matches/live` is in `git stash` on the owner's machine ("design: scorer rebuilt to the live match API", one failing test: the label "Scorer" matches two elements). Rules: one-tap goal with scorer and assist added later; an own goal is recorded on the player's own team and counts for the other; assists only on goals and never the scorer; a card needs a player; minute 0 to 150, added time 0 to 30; the event version on corrections and a reason on removal; clock, half time and penalties.
- **SL-060 (home video).** Built; the placeholder clip is in `pages/home/footage.js` until a video is published.
- **SL-098 (tablet navigation).** Cause found: `frontend/src/pages/KnockoutBracket.css` hides every `nav` on landscape screens up to 950px wide, including the new division bar.
- A new type size must also be added to `frontend/src/utils/cn.js`. `useApi` reports `failure`, not `error`.

## Owner actions

- Try the home video on an iPhone; real Safari was never verified by the agent.
- Confirm fair-play weighting (yellow 1, red 3) before a product page uses it.
- Season setup release, on your go-ahead only: follow “Next release” in [`docs/release.md`](../release.md). Public season pages are unavailable between the deploy and the production migrations. Confirm `NODE_VERSION` is 24 in Cloudflare first, and check Dependabot's first run afterwards. GitHub reports many dependency alerts on `main`; check them after the release.

## Held back on purpose

- **Supabase CLI stays on 2.x** (2.122.1). Version 3 `init` writes `config.jsonc`, but the restore test in `scripts/backup/database-backup.sh` edits `config.toml`; `db push` also targets the local stack by default and needs `--remote` and `--yes`, and the project guard does not know `--remote`. An upgrade needs the backup script, `db-deploy.yml` and the guard changed together, with the restore test proven in CI.
- **ESLint stays on 9**: `eslint-plugin-react` supports no later major.
- A staging browser connection stall from the owner's machine made the `divisions` walkthrough slow at times; it allows 40 s on staging (cause unconfirmed, not the app).

## Local toolchain and database

Node 24.15 or later (`.nvmrc`) and pnpm 12; Docker through `colima start`. Local Supabase on 54322 was left running; the Worker, Vite and mockup servers were stopped. To review the app: `bash scripts/local-db.sh start`, `pnpm --dir api dev`, then `pnpm dev:frontend`.

## In flight

Untracked `.github/agents`, `.github/hooks`, `.github/skills`, `.pnpm-store/` and `supabase/` predate this work and were left alone. The Codex worktree has not been synced since; start with `git merge --ff-only develop`.

## Contributor prototypes to read when their item comes up

- #185 → SL-050 phone scorer.
- #186 → SL-053 lineups.
- #187 → SL-090 design system (done; reference only).

## Remaining order

Reordered by the owner on 2026-11-30 (see `backlog/phases.md`).

1. Phase 5: SL-098, SL-071, SL-106, SL-060, SL-095, SL-091, SL-097, SL-092; close-outs SL-034, SL-081, SL-082, SL-101.
2. Phase 6: SL-045, SL-050, SL-054. Phase 7: SL-053, SL-104, SL-043. Phase 8: SL-061.
3. Phase 9: SL-099. Phase 10: extensions, deferred items, SL-102 last.

The visual work in SL-095, SL-091 and SL-097 needs the owner's references and real media first.
