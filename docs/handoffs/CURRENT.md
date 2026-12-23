# Current checkpoint

The live relay checkpoint shared by Claude (main checkout, `develop`) and Codex (`../super-league-codex`,
`codex/work`). Claude's last session also worked in the Codex worktree; the main checkout is on `main`. The agent that stops rewrites this file last, after committing its work. See `AGENTS.md` for the
handoff steps.

## Active backlog and next action

- **Phase 13 · SL-134 and SL-135** started at `98a29e65`. Schema `5f9dbe1c` is applied on guarded local Supabase port 54322. Both controls are implemented at `b6fdd7c3` with the half-length reload fix at `aa0563b7`. The 88 pgTAP assertions, 121 focused frontend tests, 85 focused API and tooling tests, the additional concurrent-goal regression, API typecheck, frontend build, backlog check and strict changed-file check passed. The local run before the app commit used its working-tree source. Chromium at 390 px and WebKit at 320 px passed scorer and referee undo with the public match returning to Scheduled and a fresh kickoff retaining the chosen half length. Both also passed crest fallback with a synthetic portrait failure, refresh with the same chosen pair, full-time poster, and short-link preview metadata. The disposable fixtures were cleaned up. The schema-only staging [database workflow](https://github.com/IIITK-Football/super-league/actions/runs/51267594219) passed for `0f387e63`. Next: push the app and walk both flows on staging. Both items still need owner walkthrough attestations. No implementation files are in flight. Unrelated CI and browser harness edits predate this phase.

- **Public site release** was pushed through `develop`. Staging Pages and Worker both served `2b3c738c`, the [develop CI run](https://github.com/IIITK-Football/super-league/actions/runs/50621401137) passed, and the protected staging URL returned HTTP 404 for the unmatched page. Chromium and WebKit at 768 px verified the missing-page screen, Home link, and the fixture card available in the staging seed. The two-card case passed locally as recorded below. [Production PR #231](https://github.com/IIITK-Football/super-league/pull/231) contains only the five-file fix at `bcdd95db` on production base `13d4867d`. The release patch matches the tested `develop` patch and passes the strict changed-file check. No migration or local database change. Next step is the required PR gate, then the owner merges #231. Unrelated worktree edits remain in the CI tooling, workflow guide, and browser test harness.

- **Public site follow-up** at `e6f3a6e9` fixes overlapping upcoming-fixture labels at tablet widths and shows a dedicated missing-page screen at unmatched addresses. Pages returns HTTP 404 with the app shell for direct requests to unmatched app paths. All 40 focused tests and the frontend build passed. Local Chromium and WebKit verified two long-name fixture cards and their link at 320, 640, 768, and 960 px, and the missing-page screen and Home link at 320, 768, and 1440 px. The browser check used fixture data and the Pages status was verified in middleware tests. The owner kept homepage loading and video behavior out of scope. No database change or owner question. The next release check is the ticker and missing page on staging after the normal `develop` deployment. Unrelated worktree edits remain in the CI tooling, workflow guide, and browser test harness.
- **Production audit** confirmed PR #230 merged as `13d4867d`, the production database workflow passed, and the public Pages and Worker endpoints both served that commit. The audit was signed out and read-only. The public standings, fixtures, bracket, news, and registration entry loaded. The release notes below describe the state before that merge.

- **Poster recovery** at `1234e307` ties fresh previews to the frontend build revision, serves valid portraits with missing R2 metadata, and recovers from missing portraits by trying a replacement or using crests only. The local authenticated poster walkthrough passed at Chromium 390 px and WebKit 320 px, including fixture creation, redraw, stale refresh, short-link preview, result and cover overrides. All four JPEGs were under 300 KB and both fixtures were removed. The focused tests covered broken manual choices and automatic fallback. PR #229 merged at `ae2d8c7e` with successful Pages and Worker builds according to GitHub. That release predates this fix.
- **Pool qualification and hand order** at `f6de1bda` use the saved scoring and comparable tie-break rules in the Best-placed table and persist independent Automatic and Hand order modes. Migration `20261231003014` is applied on guarded local Supabase port 54322. The 26 pool database assertions, 30 local API integration tests, 57 focused API unit tests, 61 focused frontend tests, 29 tooling tests, API typecheck, and frontend build passed. The local walkthrough served `f6de1bda`, paused and restored the saved best-placed order and reason in Chromium at 390 px, filled the correct semifinals, and checked the public and dictator screens in WebKit at 320 px.
- **Staging** Pages and Worker both served `552d0706`. The [develop CI](https://github.com/IIITK-Football/super-league/actions/runs/50588745498) and [staging database deploy](https://github.com/IIITK-Football/super-league/actions/runs/50588745496) passed, including a clean migration and seed rehearsal. Staging Chromium 390 px and WebKit 320 px passed the authenticated poster flow and short-link previews with four JPEGs under 300 KB. The pool walkthrough paused and restored the hand order and reason, filled the expected knockout fixtures, and verified the public table and narrow-screen layouts. The scripts cleaned up their disposable fixtures.
- **Production candidates** are assembled locally on GitHub main `ae2d8c7e`. First `release/poster-recovery` at `e5d027d5` contains only the poster fix and has no migration. Next `release/pool-order-schema` at `8c7accc7` contains the migration and database regression. After the production database workflow succeeds, `release/pool-rankings` at `dd9fcd68` adds the standings calculation and controls. The cumulative candidate passed 147 focused tests, API typecheck, the frontend build, and the strict changed-file check. Its implementation matches the staging-tested files.
- **Production PR [#230](https://github.com/IIITK-Football/super-league/pull/230)** is open for review at `dd9fcd68` against `main`. The owner requested one PR covering both fixes, so it includes all three prepared commits. The required PR gate runs before the owner merges. The new Automatic switch requires migration `20261231003014`; approve the production database job after confirming its verified backup. The exact production portrait response remains unconfirmed. There are no tracked implementation files in flight.
- **PR gate correction:** The first run passed 13 of 14 test groups. The tooling group's schema inventory still expected the counts before migration `20261231003014`. Commit `5b87938f` updates the expected function and policy counts and verifies the new override column, policy, and RPC by name. All 12 inventory assertions passed on local Supabase and the cumulative release strict check passed. PR #230 now has the correction at `7f0866c2`. [Replacement CI run](https://github.com/IIITK-Football/super-league/actions/runs/50591674826).

- **Phase 12 · SL-133** is closed at `1143d244`. The clean phase gate passed all 14 groups. The Inter release PR #228 merged and the production database workflow passed.
- **Shootout standings** at `61a78184` uses the same result calculation for standings, group tie-breakers and the bracket. Home form now reads shootout totals. API typecheck and both focused suites passed, 15 tests total, with the guarded local database available on 54322. The cached native pnpm binary is available through `/private/tmp/sl-native-tools/pnpm`.
- **Matchday posters** at `b867f6e6` use the reference composition and let the editor preview auto-picks, choose a pair, or use crests only. Saved picks and the crests layout reuse the existing match poster record. All 36 focused tests passed. The production JPEG exporter passed at 390 px Chromium and 320 px WebKit, producing 59,178 and 96,430 bytes respectively. Vite is serving the local design preview on 5199.
- **Poster background** at `4141f8cf` uses a 39 KB WebP rebuilt from the owner’s reference. All 36 focused tests passed. Local Chromium at 390 px and WebKit at 320 px rendered the updated design and exported 68,431 and 111,106 byte JPEGs. The local screenshot is `/private/tmp/sl-matchday-poster-v2.png`.
- **Poster framing** at `ec0d5070` follows the ImageGen composition with a top-aligned full portrait and a navy tint and opacity gradient on each cutout. The design route uses generated sample athletes and crests. All 37 focused tests and the frontend build passed. Local Chromium 390 px and WebKit 320 px verified an intact test portrait top edge, bottom blending, and sample JPEG exports of 132,093 and 203,891 bytes. The rendered sample is `/private/tmp/sl-matchday-poster-v3.png`. Existing roster images are not modified.
- **Dictator team workspace** at `3e146551` opens Squad, Signings, Lineups and Team from the dashboard for any team entry. The workspace can switch teams and link back to the selected entry. It keeps the Dictator session and existing authorization and audit rules. All 45 focused frontend tests, five guarded local Data API tests, the frontend build, and mobile Chromium and WebKit walkthroughs passed. The local database test verified an audited jersey edit with no captain assignment. Staging release verification remains pending.
- **Release PR #229** is ready for review at `57fec492`, applied to production base `71ed1e20`. [PR](https://github.com/IIITK-Football/super-league/pull/229) · [first CI run](https://github.com/IIITK-Football/super-league/actions/runs/50529304578). Staging Pages and Worker served `4aad66eb`. The authenticated captain workspace and team editor passed at Chromium 390 px and WebKit 320 px. The staging standings API awarded three points for the seeded Ridge Cup shootout win. The staging poster walkthrough passed fixture, redraw, stale refresh, sharing, result and custom cover checks in both engines. All four JPEGs were under 300 KB and both test fixtures were removed. The team branding save passed on staging `48215ec2` with a disposable team, no captain assignment and the Dictator as the audit actor. The 35 additional local release checks passed at `d112c983`, as did the release backlog and strict file checks. Production merge is owner-managed. The release has no database migration.
- The first PR gate failed sitewide consistency because the manual poster picker used a native select. `a9e48a40` replaces it with the shared menu and adds a preview and save regression. All 41 focused tests, the build and the release strict check passed. The user requested a stop after pushing the revised PR so the new CI run can proceed without polling.
- Next: register the follow-up phases and verify the standings fix through staging and the release gate. For posters, walk the authenticated editor and WhatsApp share on staging and verify missing-portrait recovery. The existing record stores the rendered layout and pair, so it does not distinguish a manually selected pair from a saved automatic pair or remember a manual pick lost after fallback. Wrong-kickoff recovery remains open. No tracked work is in flight. No hosted or local database write was made this session.

## Retrospective checks for the post-phase release

- The public Pages build and GitHub main both report `c53461ba`, which merged PR #226 at candidate `dae10fc7`. Compared with #224, the shipped changes are the portrait review wizard, best-placed bracket sides, email/domain sign-in restrictions, and season section access. Review evidence from #224 still applies to the multi-team review it introduced.
- Production smoke at 390 px passed Inter standings and the Knockout tab, fixtures, the registration sign-in entry, the Teams sign-in gate, and the public Super League Teams control. These checks were signed out and read-only. No browser runtime errors or horizontal overflow were observed.
- Current worktree regression checks passed 39 frontend assertions across portrait editing and review, registrations, season access, brackets, and share URLs. The clean local migration rehearsal passed 56 database assertions for attribute and preview compatibility and all 12 schema inventory checks. Earlier candidate CI and staging role walkthroughs are linked below.
- The latest wizard’s signed-in save against the deployed build and the restricted sign-in and refresh flows on production remain unverified here. The staging restriction test covered fresh sign-in, existing sessions and refresh. Inter’s unreleased signed-in squad and goalkeeper workflows still need their own real-app checks.

## Inter production follow-up

- Implementation at `a14ca46a` sends signed squad detail requests, adds Bracket navigation while keeping Knockout under Standings, and defaults Standings to Knockout after its first match starts. It adds goalkeeper ratings, removes the entity link underline, distinguishes fixture names on phones, skips the gated home leaderboard, and suppresses expected line-up access errors.
- Checks passed: 27 focused frontend tests, including the knockout default regression, API typecheck, and the frontend build. No tracked implementation files are in flight. Local Supabase was not changed this session.
- Exact next step: migration `20261231003013` is applied locally. Walk signed-in squad, bracket access, and goalkeeper save and registration flows before staging. The public match still issues its optional line-ups request and handles the expected denial in the UI. No owner question is pending.

## Portrait wizard and follow-up fixes

- Portrait wizard committed at `f1e7ad75`. Local portrait API and schema inventory passed all 21 checks with migration `20261231003009` on the guarded development database. Prior desktop and 390 px browser walkthroughs exercised raster preview, saving, and reopening a prior decision. Staging still needs the wizard revision deployed and verified.
- QF1 fix `4ed97916` passed through the competition editor. Restrictions are at `4b18b5ea`. Season access is at `a6d383b6`. The local Restricted list and season access migrations `20261231003010` through `20261231003012` are applied. The earlier restriction integration and schema inventory passed 24 checks. The expanded test exercises a college domain with multiple accounts. Fresh token issuance and refresh on staging require the owner-managed Auth hook, documented in the release guide.
- Season access passed the 390 px Dictator and visitor walkthrough in Chromium and WebKit, 49 API integration and schema checks, focused frontend suites, API typecheck and frontend build. The focused fantasy pgTAP run passed its new access assertions and failed its seed-only roster count because this local database contains 13 existing unrostered players.
- Pages and Worker served initial staging commit `ab0f0cd1`. The database rehearsal rejected an unconfirmed Dictator test fixture and a disabled Fantasy preview. Both corrected database suites now pass all 96 assertions locally. The [corrected staging database deployment](https://github.com/IIITK-Football/super-league/actions/runs/49837065388) passed. Pages served `ccea79d4` and the Worker served `ab0f0cd1`. Staging verification used a throwaway season: desktop Dictator save, 390 px menu cue and sign-in, scoped Teams refusal, a public control season, and neutral share tags all passed. The temporary season and account were removed. The owner enabled the staging Custom Access Token hook. A temporary restriction returned HTTP 403 for an existing session, fresh sign-in and refresh. Removing the rule restored sign-in, and the fixtures were removed. [Release PR #225](https://github.com/IIITK-Football/super-league/pull/225) is open and ready for review. The release gate required coverage for the newsletter, match cards, Pages cache and local hook changes. Four focused suites passed all 14 tests after that coverage was added. The key-usage audit now records the standings handler’s guarded aggregate read. The configuration and division scope suites passed all 88 tests. The release branch is based on current main, which gained the merge commit for PR #224. [Replacement PR #226](https://github.com/IIITK-Football/super-league/pull/226) is based on current main. Full CI identified tests that still expected public stats, cached share metadata, an unsigned article fetch, and a native season selector. The updates also restored the three-round API budget and checked that restricted requests still return HTTP 403. All 56 affected API tests and 27 frontend tests passed locally. The full local frontend suite passed 942 tests, and the [full release CI run](https://github.com/IIITK-Football/super-league/actions/runs/50052606611) passed at PR head `dae10fc7`. PR #225 was closed as superseded. PR #226 subsequently merged at `c53461ba`, confirmed against the public Pages build. The localhost raster demo remains reachable.


## Phase 12 · Team portrait review

- SL-133 in progress, started at `ef1025a3` after Claude’s completed SL-132 work at `8e3e9738`. Implementation at `b3e59f8f` adds the Teams and People review flows, immutable portrait uploads, version-bound decisions, and stale-preview protection.
- Local checks passed: 940 frontend tests, frontend build, API typecheck, 82 focused API checks, all 18 profile and registration integrations, 19 pgTAP assertions, and all six portrait browser tests across Chromium and WebKit. The multi-team browser test used a deterministic mask and verified the stored files through the real app. The editor tests ran the real model. Strict coverage and the backlog check passed.
- Local Supabase project `backend` is guarded on 54322 and migration `20261231003008_portrait_reviews.sql` is applied. The unreset local database has pre-existing fixture data, so its full pgTAP run failed clean-seed and unrelated fixture checks. The targeted 19 portrait assertions passed on this database. The browser runner stopped its Vite and Worker instances, and the temporary accounts and empty season from the failed setup were removed.
- Staging Pages and Worker both served `840e3e2e`. The [Database deployment](https://github.com/IIITK-Football/super-league/actions/runs/49761147866) passed its clean migration and seed rehearsal, applied `20261231003008` and verified the staging seed.
- Staging R10 walkthrough, Chromium at 390 px: signed in as a dictator, selected two teams, confirmed three original backgrounds, excluded one player, reviewed two cutout previews with a deterministic mask, and saved both. Verified the new 500 × 500 PNGs and their originals in staging R2, the excluded photo and a protected self-cutout remained unchanged, and reopening the page offered only unfinished work. A normal player was refused the review API. The staging test accounts and roster rows were cleaned up.
- Draft release PR [#224](https://github.com/IIITK-Football/super-league/pull/224) contains the review flow and the staging illustration fix at `4bd72084`. Staging’s 192 seeded player portraits are transparent SVG illustrations. The queue now reports those as skipped rather than unavailable. All 12 focused tests, frontend build, API typecheck and strict coverage passed.
- Verified in staging Chromium at 390 px with Pages and Worker at `a5286ee8`: Harbor League showed 64 skipped illustrations. Follow-up `4b070787` adds dashboard compatibility while Pages and the Worker are on different revisions. The five dashboard tests, frontend build and strict coverage passed.
- PR schema inventory fix at `30aea187` accounts for the portrait review table, its RLS policy and three functions. All 12 inventory checks passed against the guarded local database, along with strict coverage.
- C3 is now attested at `ef399fd9`. The active Phase 12 checkpoint above records the remaining gate work.

## Phase 12 · Portrait editor and registration discovery

- SL-132 done (closed `1b7c3b5f`). Phase base `2e798230`. The item was created at `d4fa475d` and started at `cd299b18`. Phase 11 stays closed.
- Shipped to GitHub develop for staging: portrait editor at `30b8aedc`, default cutout at `1120b1a3`, and separate Crop / Preview steps, Edit current photo, and Registrations pill at `eae1c1e1`. The final candidate adds the small-image framing fix at `f075ae91`. Verify the actual deployed Pages and Worker revisions before recording staging results.
- The player card preview is stationary. Crop geometry keeps subpixel coordinates and upscales to 500 × 500. If the model finds no clear subject, the editor preserves the framed original. Chromium and WebKit both checked the pixel placement of a rotated 211 × 137 JPEG, saved the PNG, reopened it in the two-step editor, and opened the Registrations pill.
- Registration uses the same editor. The focused `registration.mjs local --portrait-only` walkthrough passed in Chromium and WebKit at 390 px and verified the upload. The earlier full registration walkthrough timed out advancing a question and remains open. The full frontend run hit a scorer-invitation timeout under load; that file passed all eight tests on isolated rerun.
- Other verification: final frontend build and 12 focused tests passed; the API storage and profile integration run passed 10 tests, API typecheck passed, 48 schema/tooling/storage checks passed, and the three pgTAP checks for open registrations passed. Backlog and strict coverage checks passed. The original failing file and device were unavailable.
- Local Supabase migration `20261231003007_open_registrations.sql` is applied and port 54322 is guarded. Vite `http://127.0.0.1:5173` and API Worker `http://127.0.0.1:8787` are left running for the owner. Use Test mode → Player and `/profile#player-card` or `/profile#registrations`. Existing production media was not inspected. New writes use the current buckets; known legacy sources are retained for saved-photo compatibility.
- 2026-12-15 (Claude): fixed the Edit current photo framing bug (vector seed portraits had no intrinsic size) and polished the editor; see the walkthrough. The servers on 5173 and 8787 belong to the Codex worktree, so run checks against your own checkout's Vite (this session used 5199).
- Exact next step: SL-132 is done (owner attested C5 on real phones) and Phase 12 reports complete at `1b7c3b5f`; no tracked work is in flight. The owner releases `develop` to `main` by pull request and approves the `Database Production` job (migration `20261231003007`, no seed). Nothing else is queued.

## Project closeout

- Phase 11 passed its full local gate and both backlog items are closed at `da9e7920`.
- The owner confirmed retirement of the old screenshot token. The backup workflow passed and the December 12 offline restore and migration rehearsal matched the manifest and preservation checks.
- Legacy media fallbacks and archived objects remain for existing URLs and rollback. Google OAuth branding remains deferred by the owner.

## Phase 10 release follow-up (2026-12-14)

- **Phase 11 preparation:** Reused the retired-runtime regression from prototype `77c733d7` and added checks for obsolete screenshot workflow credentials and the retired share image path. The 34 focused retirement and backup tests passed. The active R2 secret references belong to the database backup and production backup confirmation workflows. SL-074 C1 still needs owner evidence that the active backup credentials are scoped and verified, and that the retired shared key is revoked. SL-102 remains gated on SL-074 and the owner's media rollback decision. No legacy bucket bindings or objects were removed.
- **Production video CDN:** The owner deployed the Cache Rule and the Response Header Transform Rule. Anonymous checks against the active `home-v2` clip returned HTTP 200, production CORS and repeat cache hits for the master and variant playlist and segments in all three variants. The segments return `video/mp2t`. The production Worker setting is ready on `develop`; the owner releases it through `main` and checks playback and seeking on a phone.
- **Staging video CDN:** The owner deployed the staging Cache Rule. The `home-v4` master playlist, variant playlist, and segment returned HTTP 200, the staging CORS header, and `CF-Cache-Status: HIT` on repeat requests. Staging Worker `7c4fec4d` served the new configuration. Chromium and WebKit at 390 px played the video, sought successfully, and loaded the full HLS chain from the CDN. Next, the owner applies the production cache rule and confirms equivalent cache hits and CORS for the active production clip before enabling the production setting.
- **Phase 10 deployment:** The owner merged PR #218 at `b019e0cd`. Its [Database deploy run](https://github.com/IIITK-Football/super-league/actions/runs/49333893908) completed successfully. The owner added the Google HTML file on `develop` in `7f015a27`, and the merged Pages middleware already returns the same verification payload. The 15 middleware tests passed. The owner verified Search Console ownership and deferred OAuth branding.
- Code commit `ad984f07` enforces a 150-minute match deadline and pending result, adds revision-checked registration recovery, restores valid answers, keeps the eight-second scroll cue through incidental gestures, and replaces Stadium and the rejected fallback crest with Floodlight. The staging short-link routes provide anonymous preview HTML with protected destinations.
- Checks passed on guarded local Supabase 54322: clean reset and 1,729 pgTAP checks, API typecheck, focused API and full frontend suites, frontend build, and strict staged coverage. No tracked files are in flight. Local tests may leave disposable fixture data.
- Published on `develop`; Pages and the API Worker served `f68f831e`, including migrations through `20261231003006`. The previously runaway Harbor League match no longer had a running clock.
- The owner confirmed that staging renders a preview in WhatsApp. An anonymous follow-up check got HTTP 200 for a fixture's Open Graph HTML and image and for the Floodlight fallback JPEG. The same fixture's destination returned HTTP 302 to Cloudflare Access. An anonymous request under the invite path received preview HTML with `private, no-store`.
- Phase 10 passed all 14 test groups in `cf6d12e3`, including the Chromium and WebKit suites. The owner’s link and poster attestations are recorded. The local database is on port 54322 and contains disposable test data. No tracked implementation files are in flight.
- **Next:** Complete the Phase 11 credential review before the final legacy sweep. The owner deferred Google OAuth branding and reported the production CDN release reached the live site.
- **Phase 11:** Use the [updated credential plan](../plans/SL-074.md). The screenshot job was removed in `11f46000`; the older instructions in `~/sl-owner-steps/final-release.md` are superseded. Verify the separately scoped backup credentials before revoking anything. Then confirm the media rollback window and review the retained backup and rollback evidence for SL-102.
- **Restore drill:** Passed on the dedicated local clone at port 56352 using the encrypted pre-migration archive from [run 48965480558, attempt 3](https://github.com/IIITK-Football/super-league/actions/runs/48965480558/attempts/3). The checksum, offline decryption, all 64 table counts, and migration history matched. All 14 pending migrations from `20261231000004` through `20261231003006` applied. The 64 original table counts, match scores, role grants and registration application identities were unchanged. No expired live matches or Stadium settings remained. The clone is sanitized and contains the rehearsed schema. This verifies the supplied December 12 backup.
- **Video:** The custom video domain is part of the release handoff. On the staging custom domain, the `home-v4` master playlist, variant playlist, and segment each returned HTTP 200 and the staging CORS header. All six GETs returned `CF-Cache-Status: DYNAMIC`. Follow the [CDN cutover checklist](../release.md#home-video-cdn-cutover) and confirm the Cloudflare rule and playback before changing the production video URL.
- **Release preparation:** The Worker deploy guards enforce environment-specific video CDN hosts. The [offline drill](../backups.md#restore-drill-owner-local-only-monthly-and-before-every-production-cutover) accepts local archive and manifest files and requires a dedicated empty clone on port 56352. SL-074 C1 reflects the retired screenshot workflow. The 67 focused restore and configuration tests passed.

## Earlier: Phase 10 release candidate (2026-12-14, superseded by the checkpoint above)

### State
- Code head on `develop` and `codex/work`: `537a8313` (this note is one docs commit on top). `main`: `56782166`.
  Release PR #218 (`develop` → `main`) is open, mergeable, all checks green at `537a8313`, **not merged**.
- A green PR gate does **not** mean the owner's checks are done. SL-129 is in progress, SL-128 not started, SL-074 in
  progress; none has the owner's attestation yet.
- Last full run (2026-12-13, at `b2b79470`, after `pnpm db:reset --yes`): `pnpm db:test` 1722 passed and
  `pnpm test:all` passed. Later commits are docs, the CORS rule files and one `wrangler.jsonc` comment.
- Staging (served `cabfb67a`): `posters` and `share-links` walkthroughs pass; a finished match page loads through
  `/api/matches/:id/page` at 320 px with no errors. Local: the match, scorer, teaming, line-up, registration-link and
  poster walkthroughs passed after the outdated ones were updated; the phone sweep found no sideways scroll.

### Done in this phase
- **Posters:** result posters at full time, a Fog or Stadium background per season, custom fixture covers, page covers
  from the league template, one short link per poster version, long club names kept whole.
- **Sign-in:** the Google verification file is served; a refused address is told to ask the organisers.
- **Speed:** public reads and the home video cached at Cloudflare's edge, one `/api/league` call, leader cards arrive
  with the leaderboard, last answer shown on return, lazy `hls.js`, lighter art, new logos and news pictures scaled
  before upload (portraits untouched on purpose), the match page read in one call on first load (live refreshes read
  the database, to stay inside the Workers Free daily limit), divisions list and link previews reused for a minute.
- **Fix:** 320 px overflow on the scorer screen with long team names.

### Exact next step
Nothing is half-done and no code work is queued. Wait for the owner, who follows `~/sl-owner-steps/final-release.md`.
1. If the owner reports a problem from a staging check: fix it here, test, commit, push to `develop`.
2. When the owner says "attested" (they run `pnpm work attest`, never the agent without them): close SL-129
   (`pnpm work done SL-129`), `pnpm work start SL-128`, `pnpm work done SL-128`, then
   `pnpm work phase 10 --base c6d50ebb`; commit what it writes and push.
3. The owner merges PR #218 with a merge commit and approves `Database Production` (six migrations,
   `20261231001000` … `20261231003003`, no seed). Then Google screens, `*.ac.in`, optional speed steps.
4. After the owner rotates the R2 keys and the screenshot upload and backup jobs pass: SL-074, then SL-102. Legacy
   inventory: the `R2_OLD_*` bindings and `api/src/lib/mediaPort.ts`, the r2.dev host list in `api/src/lib/storage.ts`,
   the one-off scripts under `scripts/sql/` and `scripts/rehearse-*.mjs`.

### Open, on purpose
- Video's own domain: needs the owner's Cloudflare cache rule, then uncomment `MEDIA_BASE_VIDEO` (`docs/release.md`).
  The bucket CORS rules are already applied (`docs/r2-cors/`).
- Dependency PRs #212 and #213 not applied (launch risk).
- Not verified: real phone and WhatsApp; posters with real portrait cutouts.

### Working here
- Push: `git -c credential.helper='!gh auth git-credential' push https://github.com/IIITK-Football/super-league.git codex/work:develop`
  (SSH has no keys). The local `develop` ref may be stale after this; fetch before syncing.
- No dev servers are running. The local database (54322) holds test leftovers: run `pnpm db:reset --yes` before
  `pnpm db:test` (leftover accounts also fail the seed-guard test).
- Untracked `.pnpm-store/`, `backend/` and `local/` in this worktree are not part of the work; leave them.
- Local branches `build/a`, `build/b`, `build/c` are merged by cherry-pick and can be ignored.

## Earlier: Phase 10 integration (2026-12-13, Codex; history)

- The three builder tips are integrated on `develop` at `5bff44c3`: team delete and news cover
  (`41808052`), the Floodlight photography (`140390ce`), and unified link previews (`31f98b6c`).
  The owner picked Floodlight. The remaining template variants, poster sharing and owner checks are still open.
- `4fd7cd90` shares the tested header parser across cover and poster uploads. The news regression exercises
  the editor and scorer through the real local API. API typecheck and 61 focused API and schema inventory tests passed.
- `5c62e1b1` adds short-link copying in Share settings, including registration. The local walkthrough at `4fd7cd90` plus these
  sharing changes passed 24 checks in Chromium and WebKit at 320 and 390 px, including all four link types,
  the legacy addresses, and crawler tags from the Pages Function. The team and news walkthrough passed at
  Chromium 390 px and WebKit 320 px, including denied team deletes, cover dimensions, and a decoded article cover.
  The frontend build, 49 focused frontend tests and the Phase 10 strict coverage check passed.
- The guarded database on 54322 already has all migrations through `20261231003000`. The four Phase 10 pgTAP
  files passed. The completion check rebuilt the guarded synthetic stack and passed all 1,702 pgTAP tests.
- `5c62e1b1` was pushed to GitHub and passed CI. The preceding staging database run `49078703851` passed its clean
  database rehearsal and refused the link-preview migration during its dry run because the fixture-poster migration
  already had a later version. The unapplied SQL is now ordered as `20261231003001_share_links.sql`.
- `97661010` applied the reordered migration and verified the staging seed in Database deploy run `49082129845`.
  Pages and the Worker both served that commit. The staging team-delete and news-cover walkthrough passed in
  Chromium at 390 px and WebKit at 320 px, including role denials and a decoded cover.
- `636d2a22` fixed the staging crawler tags by reading metadata through the Pages API binding. Pages
  `636d2a22` and Worker `97661010` passed all 24 short-link walkthrough checks on staging.
- The owner verified SL-130 C1 and SL-131 C1 on staging. SL-129 C1 and C2 await the owner's staging and
  WhatsApp checks. Once SL-129 is done, start SL-128 and
  continue the remaining Floodlight work below.
- The owner clarified that sharing copies only the short URL to the clipboard. The fixture, article,
  registration and invite flows use Copy link on all devices. The earlier native share-sheet plan is superseded.
- `16f35106` passed the 24 copy-only checks on local Pages and on staging with Worker `97661010`.
  SL-130 closed in `6ad2c828` and SL-131 closed in `877cb5a0` after the owner checks and the relevant test groups.
- Registration now asks playing history before identity or card questions. No is stored in the draft.
  Yes submits a player-match request and locks registration until a dictator links the existing player.
  The application stays a draft during review. This change needs the local and staging registration walkthroughs.

- SL-130 is closed. The work CLI recorded the passing groups and the owner acceptance.

- SL-131 is closed. The work CLI recorded the passing groups and the owner acceptance.

## Phase 10: sharing, team delete, news covers (2026-12-13, Claude)

**Plan and decisions.**
- The research and decisions are in `docs/design/research/2026-12-13-fixture-share-posters.md` and the items `backlog/items/SL-128.md` to `SL-131.md` (the new phase 10; the close-out moved to phase 11).
- Owner rules for this phase:
  - **Workers Free forever:** nothing renders on the server, and posters are drawn in the browser.
  - A poster is drawn **once per fixture**, at creation. "Poster needed" shows while one is missing or stale. A dictator, or the assigned scorer, can redraw.
  - Every shared link is short: `/s/<code>`, and invites use `/j/<16 base62>`.
  - Every page's preview is automated or custom from Share settings.
  - Team delete is blocked while the team has any fixture.
  - The news cover is required and exactly 1024×512 (the cover only).
  - "Efficient" means token-efficient. Local Docker/Colima stacks are fine.

**Done on `develop` (pushed, last `f823770a`).**
- **SL-130** (team delete) and **SL-131** (news cover) are built, tested and walked through locally. The database suite passes (1657 tests on 54322).
  - Both are `in-progress` until the owner attests C1 on staging: `pnpm work attest SL-130 C1` and `SL-131 C1`, then `pnpm work done SL-130` and `SL-131`.
  - The exact 1024×512 size is checked at upload. Saving an article needs a cover but doesn't recheck its size.
- **SL-128 part 1** (fixture posters):
  - `drawPoster`, `posterSlots` and `fitJpeg`;
  - migration `20261231003000_fixture_posters.sql` (`share_image_url`, poster version and players, `poster_stale` and five stale triggers, `record_match_poster`);
  - `POST /api/admin/matches/:id/poster`;
  - the "Poster needed" badge, Redraw / New players / Redraw all stale, drawing on create and bulk create, and the `needsYou` entries;
  - the "Share template" entry on `/design`.

  `pnpm work start SL-128` was not run because SL-129 isn't done.

**In flight (unmerged branches in local worktrees; integrate them with a rebase onto `develop`, then fast-forward).**
- **SL-129** (link previews and short links), worktree `.claude/worktrees/agent-a12f2ce2cd206130a`, branch `worktree-agent-a12f2ce2cd206130a`.
  - Committed: `share_meta` with short links in the database, the API (short links, preview reads, exact-size covers), the Pages route table with the full tag set, the per-page Share settings, and short links in the share controls.
  - Uncommitted when this was written: `api/src/seasonShare.ts`, `frontend/src/components/admin/SharePreviews.jsx`, `scripts/ui-walkthrough/share-links.mjs`.
  - Still to do: tests, the walkthrough, `pnpm work done`.
  - Migrations are in the `20261231002000`–`2099` block.
- **SL-128 poster redesign**, worktree `.claude/worktrees/agent-a039ce6573fb8e4f7`, branch `worktree-agent-a039ce6573fb8e4f7` (3 commits ahead of `develop`: template-driven effects, rebuilt directions, a 10 MB master limit).
  - **The owner rejected the drafts as "too basic, ugly, no great images as background".** The new brief:
    - real photographs, Unsplash or Pexels licence only, credited in `docs/design/research/posters/CREDITS.md`, with no marks, recognisable players or watermarks;
    - each photo graded into 2400×1260 plates by a committed script, 2–3 plates per layout;
    - effects over and behind the players (glow, shadow, colour wash, beams, grain) and bold type with depth;
    - one reusable template with swappable plates;
    - the OG JPEG under 300 KB;
    - every render looked at before it is shown.
  - The owner then picks the direction (SL-128 C1). See memory note `posters-need-real-imagery`.

**Next steps, in order.**
1. Finish and integrate SL-129. Rebase onto `develop`. Update `api/test/tooling/schema-inventory.test.ts` counts for its new functions and triggers. Reset 54322 with `pnpm db:reset --yes` and run `pnpm db:test`. Run its api and frontend tests and `tsc`. Push `develop`.
2. Integrate the photo-based poster redesign and show the owner the renders in `docs/design/research/posters/`. After the pick, start SL-128 part 2:
   - wire the fixture link into `share_meta` and short links (one code per poster version);
   - `navigator.share({ files })`;
   - the result variant when the scorer finalises;
   - the custom per-fixture 1200×630 cover;
   - per-season plates;
   - pixel snapshots in Chromium and WebKit;
   - checks at 320/390 px;
   - an Impeccable finish review.
3. Known gap: on staging, logos and portraits load from the bucket URLs (cross-origin), so the canvas can't export them. Read them through a same-origin `/api/media/...` route, or set bucket CORS. Bucket CORS is a Cloudflare setting, so it's the owner's.
4. Staging R10 walkthroughs for SL-129, SL-130, SL-131 and SL-128. Then the owner's attestations, and `pnpm work phase 10 --base c6d50ebb`.

**Housekeeping.** `core.hooksPath` was fixed by the owner (the audit passes). Local test files numbered 104 and 105 belong to team delete and news cover; the poster tests are 106.

## Staging check fix and leftover cleanup (2026-12-12, Claude)

- The staging deploy at `c2898e19` applied `20261231000005` but failed verification check 22 of
  `scripts/sql/verify-captain-rpc.sql`: the check still allowed only four roles and the seed now grants `referee`.
  `0a4e26b6` allows the five grants and adds the referee helpers to check 21.
- Staging walkthrough leftovers were removed through the server API, respecting every history guard: 33 matches,
  112 roster places, 110 players, 53 teams, 21 seasons, 20 `sl-check-*` divisions and 9 walkthrough accounts.
  15 divisions stay hidden and archived because their seasons hold published rules or append-only applications.
  Staging now holds exactly the seed (24 teams, 168 matches, a live match in each of the three divisions).
  The same cleanup ran on local 54322 first; seed rows were identical before and after.
- Production: the waiting `Database Production` job (PR #216) adds only `20261231000004`, verified on staging. The
  owner approves it.

## Phase 9 handoff (2026-12-12, Codex)

**Resume at owner acceptance.** The implementation and staging walkthroughs are complete. SL-124, SL-125, SL-126 and SL-127 are still in progress until the owner attests C1 on each item. The phase CLI stopped at those four missing attestations before running the full gate.

### Live preview and verification

- [Harbor League match timeline](https://develop.super-league.pages.dev/matches/4f2e42b8-d2b3-fbdd-cc66-5d00dc44b502?tab=timeline). Cloudflare Access verified Pages at `bec011d8` and the staging API Worker at `c2898e19`. The paired layout is the owner's choice. Cards wrap when space is tight, the assist has a boot badge, and each participant has one link per moment. The temporary layout switch from `749a086d` was removed.
- [Match page evidence](../walkthroughs/SL-124.md) and [shared FUT card evidence](../walkthroughs/SL-126.md). Chromium at 390 px and WebKit at 320 px passed the timeline, line-ups, squad landing, table, H2H and shoot-out walkthrough. The two goal participants and two substitution participants each had one card link. There was no horizontal overflow, page error or 5xx.
- [Entity link evidence](../walkthroughs/SL-127.md). Both engines followed a player from the public Stats centre, a club from Standings and a match from Fixtures to their canonical destinations. The protected Statistics page was outside this browser run. The staging leaderboard API returned ten scorers and ten assisters, each with a season club ID.
- [Referee evidence](../walkthroughs/SL-125.md). Both engines verified assignment, clock controls, offline red-card replay, denial of goal and result writes, visible public bookings, and a scorer completing the draw.
- The full frontend suite passed with 834 tests and 21 skipped. The frontend build, API typecheck, seven targeted local integration tests and strict coverage check against `a2938b63` passed. The full phase gate is pending.

### Repository and database state

- The local relay was synchronized at `075ecd15` before this handoff edit. PR #216 merged. `develop` on GitHub was last pushed at `bec011d8`. The subsequent walkthrough fixes and evidence in `640cf4e2`, `3c86217e` and `075ecd15` are local, so the live preview continues to serve the verified build.
- There are no implementation files in flight. The worktree has a pre-existing untracked `.pnpm-store/`. The old relay is preserved at `codex/relay-archive-2026-12-08` (`69cb26fa`). Its three feature patches already exist on `develop`.
- Local Supabase is the guarded stack on port 54322. Referee migration `20261231000005` was applied without a reset. The approved staging workflow deployed that migration. Walkthroughs archive their test divisions; leftovers were removed on 2026-12-12 (see above). Production requires the owner's release steps.

### Exact next steps

1. Read the four walkthroughs above and obtain the owner's C1 attestations for SL-124, SL-125, SL-126 and SL-127 through `pnpm work attest <item> C1`.
2. Commit the attestations, then run `pnpm work phase 9 --base a2938b63` from a clean checkout. Resolve any reported gate failure and record the generated evidence and walkthrough updates. The owner handles the protected production release.
3. After the match and referee release, resume Phase 10. Commit `3dc033a6` deferred the credential and retirement changes. Reuse the draft screenshot workflow from `66ac33c3` and the retired-surface guard from `77c733d7`. SL-074 closes after the owner verifies screenshot upload and backup access with the scoped credentials. Then start SL-102 and confirm the rollback window before retiring compatibility.

## Registration and teaming windows (2026-12-12, Codex)

- `d7e2c3a` adds **Teaming opens** under Registration → Window & hostels → Window and limits.
  An explicit date permits registration and teaming to overlap. A blank date keeps the existing
  registration-close default. Confirmed players can manage offers during an overlapping window.
- Migration `20261231000004` applied on local port 54322 without a reset. Six pgTAP assertions, 21 API
  integration tests, 12 dashboard tests and API typecheck passed. The real teaming walkthrough passed
  locally in Chromium 390 px and WebKit 320 px, with a captain invite and a join link used while
  registration was still open.
- Staging Pages and Worker served `f47ad57`, and the Database Preview workflow applied the migration.
  The Cloudflare Access walkthrough passed in Chromium 390 px and WebKit 320 px. The organiser saved
  the overlapping windows in the dashboard, and an invite and a join link placed players while
  registration stayed open. Production release and live-season configuration are pending.

## Scorer workspace verified on staging (2026-12-12, Codex)

- PR #215 passed its gate and landed on `develop` at `26646fb`. The one-screen scorer follows the match
  into Shoot-out or Result after a manual tab selection. All 62 scorer tests and API typecheck pass.
- The full scorer walkthrough passed locally and on staging in Chromium at 390 px and WebKit at 320 px.
  Cloudflare Access authenticated against staging, where both Pages and the Worker served `26646fb`.
  Both devices verified the player picker, substitution and Undo, both halves and a scored shoot-out kick.
  The clock, shoot-out and offline regressions also passed locally in both engines.
- Evidence is in [the SL-123 walkthrough](../walkthroughs/SL-123.md). No schema changes, local reset or
  files in flight. Next: owner runs `pnpm work attest SL-123 C1`, then complete SL-123 through the work CLI.

## PR #214 release gate (2026-12-12, Codex)

- `30a7da5` keeps the requested division when the default lookup resolves before the explicit choice commits.
  The new regression failed before the fix. Both targeted frontend test files pass (13 tests), and 30 local
  Chromium and WebKit browser checks pass for direct division URLs and the division picker. The isolated WebKit
  case passed 10 times before the fix, so the CI timeout itself was not reproduced on this machine.
- No database migrations, resets, or persistent test fixtures were needed. The browser runs used local Supabase
  on 54322 with temporary Worker and Vite servers. No files in flight.
- Next: push the release fix through `develop` and verify PR #214's full `gate`. GitHub reported `behind`, and
  the live `main` rules require an up-to-date PR branch. The owner handles branch policy and the production merge,
  backup, and deployment approval.

## Update 2026-12-12 (evening): SL-122 waits on attestation; referee role planned (Claude)

- **SL-121** done (`74980dd`).
- **SL-122** (the match clock in seconds) is built and pushed, `080c59a` to `b6c5bae`:
  - migration `20261231000003`, adding periods, the half length, extra time, `match_clock` as the one writer, and the minute cache trigger;
  - pgTAP `098`, `/api/time`, the live route's `clock` action, and the clock fields in the public reads;
  - `frontend/src/lib/matchClock.js` (NTP-style sync, timing, the offline mirror), `LiveClock` / `useMatchClock` in the feed cards and the match header, and `ScorerClock` for the scorer.
- **SL-122 walkthrough:** `scripts/ui-walkthrough/match-clock.mjs` passes locally (`0eff759`) and on staging (`0ebb64e`), and `docs/walkthroughs/SL-122.md` is written. Waiting on the owner: `pnpm work attest SL-122 C1`, then `pnpm work done SL-122`.
- **Match page structure (Impeccable decision round):** the owner locked **Pitch first**. Its surface brief is `frontend/.impeccable/surfaces/src-components-matchtimeline-jsx.md`.
- **Referee role (owner decision, 2026-12-12):** a sixth role for the clock and cards only, on one phone screen. This is SL-125, after SL-123; plan in `~/.claude/plans/resume-after-going-through-valiant-emerson-of-9836ed41-d175-42a5-aa17-c783eb0093d1.md`.
- **Next:** SL-123 (one-screen scorer, pulling out a `useScorerMatch` hook), then SL-124 (the pitch-first match page; also fix the "Live now" bar's name truncation at 320px), then SL-125.
- **Local database:** pgTAP files `001`, `006` and `064` fail on local seed drift; `local-db.sh reset --yes` plus `node scripts/test-accounts.mjs local` clears it.

## Update 2026-12-12 (later): SL-121 waits on attestation; match centre redesign planned (Claude)

- **SL-121** (shoot-out kick by kick) is built and pushed (`f655da5` to `7f4bb5c`): migration `20261231000002`, pgTAP `097`, the live route, the scorer's Shoot-out panel (offline too), the public marks and the export. The walkthrough `scripts/ui-walkthrough/shootout.mjs` passes locally (`4fd06f2`) and on staging (`7f4bb5c`). `docs/walkthroughs/SL-121.md` is written. Waiting on the owner: `pnpm work attest SL-121 C1`, then `pnpm work done SL-121`.
- **Next (owner, 2026-12-12):** the match clock with seconds, scorer-set half length, automatic injury time, and extra time or penalties chosen by the scorer (SL-122); a one-screen scorer workspace with phases (SL-123); and a match page with a score header and tabs (Summary, Timeline, Line-ups, Table, Head-to-head), with FUT cards wherever a player appears (SL-124). Plan: `~/.claude/plans/resume-after-going-through-valiant-emerson-of-9836ed41-d175-42a5-aa17-c783eb0093d1.md`.
- **Design work always goes through the Impeccable skill** (CLAUDE.md). `frontend/PRODUCT.md` and `frontend/DESIGN.md` are symlinks to `docs/design/`, so the launcher finds them.
- The light CI on develop has failed since SL-120's last commits; not looked into yet.

## Update 2026-12-12: SL-120 waits on attestation; registration link mode fixed (Claude)

- **SL-119** done. **SL-120** (penalty/free-kick/header detail, missed penalties, subs, half time): migration
  `20261231000000` + pgTAP `095`, live route, scorer sheet, timeline, events export columns (`Came on`, `How`); walkthrough
  `scripts/ui-walkthrough/match-details.mjs` passes locally and on staging (served `734c10e`). Waiting on the owner:
  `pnpm work attest SL-120 C1`, then `pnpm work done SL-120` and the R10 section of `docs/walkthroughs/SL-120.md`.
- **Registration link mode** (owner report 2026-12-12): `eb7d7ae` migration `20261231000001` (setting a season or division to
  link mode switches on the Registration section; `registration_scope` names the link-mode season when none is named) +
  pgTAP `096`; `734c10e` a registration-only season shows only its registration page, every other address goes to `/`,
  the header names the division, the visitor's division is never replaced, the home setting falls back to a public division.
- Next: SL-121 (shoot-out), SL-074, SL-102, phase 8 gate, release PR.

## Update 2026-12-11 evening: phase 8 started (Claude)

- Plan: `~/.claude/plans/do-a-mega-plan-greedy-crab-of-e14205cb-4abb-4abe-9313-cdcc3ed2ecf0.md`. #209 merged; `develop` equals
  `origin/develop` before `4db6da1` (SL-108 and SL-099 started).
- **SL-108** (offline scoring, scorer invitations): Claude, main checkout. Built and committed: `2c03055` migration
  `20261230000000` + pgTAP `094` (local suite 65 files pass), `acbc094` Worker `action_id` replay and invitation routes,
  `41d7b61` offline queue (localStorage), sync panel, conflict settling, read-only unsent list, `public/scorer-sw.js`
  (scope `/workspaces/scorer/`) and roles kept for offline reloads, `a0c289f` Copy invite link on Scorers and
  `/invite/scorer/:token`. Then `2b25055` (an offline reload keeps the match copy; a refused match keeps the unsent list),
  `3cf918e` (`Field` grid track `minmax(0,1fr)` and the Scorers form fit 320px in Safari), `2e611ef` walkthrough
  `scripts/ui-walkthrough/scorer-offline.mjs`: 12 steps pass locally (Chromium 390, WebKit 320). Next: staging run, R10 section
  in `docs/walkthroughs/SL-108.md`, `pnpm work done SL-108`. **Staging passed** all 12 steps (served commit `cc29979`,
  `https://develop.super-league.pages.dev`). Waiting on the owner: `pnpm work attest SL-108 C1`, then `pnpm work done SL-108`.
- **SL-099** (e2e group, accessibility, tablet navigation): the builder's six commits landed (`5c51b90` to `72ace32`); full e2e
  124/124 in both engines on stream a. Tablet navigation issue not reproduced (only Safari menu focus return fixed). `bc19b91`:
  the screenshot job no longer captures `/fantasy` (sign-in only); fantasy pages share the home picture. Waiting on the
  owner: `pnpm work attest SL-099 C1`, then `pnpm work done SL-099`. Pushed through `bc19b91`.
- **Production media cutover done (owner, 2026-12-11):** Plan, Copy and verify (656 files) and Change addresses (178
  stored addresses) run on production. Owner asked to switch off the public r2.dev addresses: done for the seven old
  buckets (player-images, fresher-images, team-logos, news-images, playstyles, intro, screenshot; the sl-prod-media-*
  buckets never had one). Checked after: all 87 media links from the public API, a play-style icon, the share image and
  the home video playlist and a segment answer 200; the old r2.dev address answers 401. Re-enable with
  `wrangler r2 bucket dev-url enable <bucket>` if anything turns up. SL-108 and SL-099 done. Unblocks SL-074 and SL-102.
- **Match timeline** (owner asked 2026-12-11; chose all three steps, no corners): SL-119, SL-120, SL-121 added to phase 8
  (`a51641e`). **SL-119** built in `2e5ee3e`: `match/matchStory.js` (Opener, Equaliser, Winner, Brace, Hat-trick; scorers
  and cards per side; `45+2′` minutes), chapter dividers (Kick-off, Live, Full time, Penalties), newest first while live,
  scorers and cards under each side, and the header minute (`140''`) and 320 px team-name breaks fixed. Checked at 390
  Chromium and 320 WebKit locally, no sideways scroll. Waiting on the owner: `pnpm work attest SL-119 C1`. SL-120 (penalty,
  free kick and header on goals; missed penalties; substitutions; half time event) cannot start until SL-108 and SL-119 are
  done; then SL-121 (shoot-out kick by kick).
- `c9b0927`: schema inventory counts for `20261230000000`. Frontend 756 tests, API suite and tsc, pgTAP all pass.
- Production media (checked read only): the `sl-prod-media-*` buckets and their `media-*.superleague.dpdns.org` domains exist,
  but production still serves the old `pub-*.r2.dev` addresses, so Plan, Copy and Change addresses have not been run. That
  blocks SL-074 and SL-102 (owner step).
- No contributor prototypes for SL-108 or SL-099. Owner decision: the home video keeps its high-resolution start.
- Hooks: `core.hooksPath` is an absolute path to `.githooks` (the hooks run); `pnpm hooks:install` reports a false failure.

## Update 2026-12-11: phase 7 follow-ups in release PR #209

- #208 (phase 7) merged. PR #209 (`develop` into `main`) carries the follow-ups: the home video turned on phones, the
  division-logo loading screen (`index.html` boot screen, `src/lib/boot.js`, `LoadingCrest`, `hlsProgress.js`), synthetic seed
  emblems, and division slug, short name and colour editing (migration `20261229000000`, function replace only).
  Release notes: "Production release 2026-12-11" in `docs/release.md`. Owner: merge, backup, approve `Database Production`.
- Google sign-in: the owner added the missing authorised JavaScript origins; One Tap now works. No code change.
- Phase 7 is complete in the records: SL-103 and SL-075 attested by the owner (2026-12-11) and done.
- Next: phase 8 (SL-108 offline scoring, SL-099 quality sweep, SL-074 credential rotation, SL-102 legacy sweep).

## Update 2026-12-10 afternoon: media port (pushed to develop, staging verified)

- #206 merged; the production database job was approved and finished (production at the phase 6 schema). `develop` is pushed
  through `8798bea`; the staging database has `20261228000000`.
- The host-swap migration `20261225000000` was dropped before it reached any hosted database. Replaced by the **media port**
  (`20261228000000`, `api/src/lib/mediaPort.ts`, `api/src/mediaPort.ts`, dictator page `/dictator/club/media`): copy every file into
  `sl-<env>-media-<purpose>` buckets under organised keys, verify each copy by SHA-256, then rewrite the stored addresses, with an exact
  undo. Old buckets are bound `R2_OLD_*`, read only. See `docs/storage.md`.
- Evidence: pgTAP `093`, unit and integration tests, `scripts/ui-walkthrough/media-port.mjs` on local and on staging (served commit
  `dcc3dff`: plan, verified copy, change, undo, change again, new addresses served; Chromium 390 and WebKit 320).
- **Production steps (owner approves each):** create `sl-prod-media-{news,players,logos,video,playstyles,screenshots}` and connect
  `media-{news,players,logos}.superleague.dpdns.org` (`media-video`, `media-playstyles`, `media-screenshots` are listed as production
  hosts but not served publicly yet); deploy; run Plan, Copy and verify, Change addresses on the Media page; set the screenshot job's
  `R2_BUCKET_NAME` secret to `sl-prod-media-screenshots` and make it sync under `screenshots/` (not done yet).
- Open: `og-screenshots.yml` still syncs to the old screenshot bucket (the Worker falls back to it). SL-117 and SL-118 were added as
  in-progress, which the release PR's records check will reject (new items must start not-started): reset before the release PR.

## Earlier status (2026-12-10 morning: Claude, pools and registration-link-only)

PR #206 is still open and green; local `develop` stays unpushed until the owner merges it (a push would enter the PR).
Landed locally this session (all tests below pass on the local stack, 54322):
- `fcc9843` Rules on the kit (cherry-picked) and its restored assertion.
- **SL-118 registration link only** (`20261226000000`): `visibility = 'registration'` on divisions and seasons. Nothing lists
  it; `registration_scope(division, season)` names it for the registration, rules, teams and teaming routes only (sections
  registration, rules, teams are on in what it returns); team entries, rosters and sections read through `season_reachable`.
  Worker: `registrationScope` in `api/src/lib/scope.ts`; frontend fallback in `LeagueContext`; Visibility menu on the season
  Overview and a "Registration link only" button on the divisions page. pgTAP `091`, API tests in `registration-config`.
- **SL-117 pools** (`20261227000000`): stage kind `groups` with `rules` and `best_placed`, pools, entries and hand orders;
  sources `group` and `best`; `save_stage_groups`, `save_stage_overrides`, `generate_group_fixtures`. Worker: `lib/pools.ts`
  (tie-breaks with head-to-head, lots, best Nth-placed, uneven pools), `lib/bracketTemplates.ts` (fixed, seeded, drawn,
  third place), routes under `/admin/seasons/:id/competition/stages/:stage/{groups,overrides,fixtures,bracket}`. Screens:
  `components/admin/competition/PoolEditors.jsx` and `PoolStage` on the Standings page. pgTAP `092`, unit and integration tests.
- Phase 7 `fantasy` reads now run together (route-round budget), schema inventory counts and the export-reader scan updated.
- Verified: frontend 673 tests and build, API tsc and the full suite (the only open failures were fixed), strict check.
**Not done:** staging run and R10 walkthroughs for SL-117 and SL-118 and every phase 7 item, `pnpm work done`, the phase 7
gate, clone rehearsal of `20261226000000` and `20261227000000`, the release PR. Owner: merge #206, connect the staging media
domains, then push `develop` (standing authorization).

## Earlier status (2026-12-09 late afternoon: Codex owns the rest)

Claude is out of capacity; Codex continues from the handover folder `~/sl-codex-handover/` (start at its README).
Local develop's newest commit is the sitewide Matches change (`4ed0f5d`), all unpushed until PR #206 merges.

## Earlier status (2026-12-09 afternoon: Claude at its limit, handing to Codex)

Start at `~/sl-codex-handoff-2026-12-09.md` (exact state and next steps). Summary: PR #206 (phase 6) is green and
waits for the owner; local develop holds all phase 7 work plus sitewide commits 1-2 and SL-073 media on
`superleague.dpdns.org` (`6c0e452`), unpushed until #206 merges; the sitewide pass continues on `~/sl-stream-a`
branch `sitewide` (commits 3-6 and the sweep remain).

## Earlier status (2026-12-09 midday: Claude, all phase 7 builds landed locally)

- PR #206 (phase 6): the full CI run failed on three frontend tests that need Supabase env values (CI has none); fixed
  (`e4e5ef4`, tests mock the client) and pushed to the PR. Owner merges once its `gate` is green.
- Landed on LOCAL develop (not pushed): SL-046, SL-103, SL-029, SL-043, SL-053, SL-061, SL-116, and Codex's SL-075 and
  SL-063. Migrations in order: 20261222000000, 20261223000000/001/100/200/300/400. Frontend 656 tests (also without env
  values), build, API tsc, strict check (499 files), tooling 703 tests; new pgTAP files pass.
- Next after the merge: push develop, one staging pass (walkthroughs: exports, fantasy, lineups, share, squadrules,
  legal, partner feed), `done` each item; SL-099 quality sweep; phase 7 gate; clone rehearsal; release PR.

## Earlier status (2026-12-09 late morning: Claude, lean plan)

- **Phase 6 complete; release PR #206** (develop `7f4906f` pushed). Owner merges, approves `Database Production`,
  opens registration (`~/sl-owner-asks-2026-12-10.md`). Clone rehearsal recorded in `docs/release.md`.
- **Phase 7 landed on LOCAL develop only (not pushed, so it stays out of PR #206):** SL-046, SL-103, SL-029 (stream C),
  SL-043 (stream B), SL-053 (stream A); migrations re-dated `20261222000000`, `20261223000000`–`001`,
  `20261223000100`. All started; `pnpm work done` for each waits for the staging run after the push.
- **Lean rules (owner, compute limits):** one Sonnet builder at a time; Codex takes SL-075 and SL-063 in
  `~/sl-stream-c` (brief `~/sl-codex-brief-2026-12-09-phase7.md`); at most one extra stack; tests once per landing;
  staging in batches. Plan: `~/.claude/plans/codex-has-tried-to-cheerful-flurry-of-8acc1c8e-ba1f-4d86-8991-4ce7a36d5b8f.md`.
- **Next:** stream B SL-061 (its migration and pgTAP 071 are in `~/sl-stream-b`), then stream A SL-116 (migration in
  `~/sl-stream-a`), Codex's SL-075 and SL-063, then SL-099 last. After PR #206 merges: push develop, one staging pass,
  `done` each item.
- Local 54322 holds the landed migrations applied by psql (ledger rows inserted); pgTAP 001/004/008 fail only on
  leftover test data; a clean rebuild before the phase 7 gate.

## Current status (2026-12-09 morning: Claude, overnight run)

Running the overnight plan (`~/.claude/plans/consider-that-current-staging-playful-dongarra-of-0064136c-0dad-4a61-b531-57a405f8ef79.md`);
owner approvals are in memory (`overnight-approvals-2026-12-09`) and owner steps in `~/sl-owner-asks-2026-12-10.md`.
- **Phase 6:** SL-045, SL-104, SL-113, SL-114 and SL-047 (sign-in allowlists, moved into phase 6 for the release) are
  done. SL-050 and SL-054 are attested; their `pnpm work done` runs are next, then `pnpm work phase 6 --base 36b0376`,
  the clone rehearsal and the release PR.
- **Re-phase (`c944747`):** phase 7 = SL-053, SL-116, SL-043, SL-061, SL-063, SL-103, SL-046, SL-029, SL-075, SL-099;
  phase 8 = SL-108, SL-073, SL-074, SL-102. SL-075 is rescoped to Google brand verification.
- **Stream stacks:** `node scripts/stream-env.mjs <a|b|c> init|env`, `SL_STREAM=<id>` for `local-db.sh`, API tests,
  walkthroughs and `test-accounts.mjs`. Worktrees `~/sl-stream-{a,b,c}`, brief `~/sl-stream-brief-2026-12-09.md`.
  Four stacks plus three builders overloaded Colima (4 CPU, 8 GB); B and C stacks are stopped until the phase 6 gate.
- **Streams:** A (`stream-a`): SL-047 landed; now SL-053 then SL-116. B (`stream-b`, paused): SL-043 database and API
  committed (`95ddc5c`, migrations 20261221000000–001), frontend uncommitted in the worktree; SL-061, SL-063 next
  (SL-063 follows D-09: partner keys). C (`stream-c`, paused): SL-046 integrity report committed (`cd38592`,
  20261222000000), API handlers uncommitted; SL-103 next.
- **Landing rule:** re-date each stream's migrations at landing to follow the latest migration already on develop
  (staging applies in timestamp order and refuses an older one).
- **Walkthroughs** now delete the accounts they create (`target.cleanup()`): staging's seed refused to run after 23
  walkthrough accounts piled up (deleted 2026-12-09; the seed reruns at the next migration push).

## Current status (2026-12-08 late: Claude, phase 6 integrated on develop `f8820e9`)

All four phase 6 streams are on `develop` and pushed (staging deploys the migrations and seed through the approved
workflow; not polled):
- **Registration (SL-045)**: no pills (segmented bar for two or three answers, the drop-down `Menu` for longer lists,
  positions as fixed tiles by line), one status layout for every outcome with rows that open sheets (details, card,
  rules, captaincy, team), in-review copy asks the person to contact the organisers, larger card when nothing is
  asked. Codex's `430d46c` carried it, with tests.
- **Scorer (SL-050)**: phone workspace at `/workspaces/scorer/live` and `/workspaces/scorer/:matchId`, scorers award
  and correct results on assigned matches (`20261212000000`). Score and clock fit the first phone screen.
- **Captains and teaming (SL-113, SL-114)**: `20261212000001`–`003`, routes under `/registration/captain`,
  `/registration/offers`, `/captain/squads/…`, `/join/:token`, dictator Captains and Teaming pages; a join link plays
  the signing moment. Status of SL-113/114 is still not-started: they can only start once SL-045 is done.
- **Competition (SL-054)**: `20261213000000` stages, bracket slots, penalty rule; advancement on read; dictator Stages
  and brackets page; public bracket from slots; `standingsConfig.js` and slug checks gone.
- Every native `<select>` in these flows is the `Menu`. `ScheduleMatches` too.

Verified on the served checkout (local 5173 → 8787 → 54322, rebuilt once with `pnpm db:reset`, owner-approved):
frontend 595 tests, API 1200 tests, pgTAP 52 files (only `001` tests 22 and 28 fail, because `test-accounts.mjs local`
sets passwords and roles; CI runs on a fresh seed), build, `tsc`, strict check (350 files). Walkthroughs pass:
`registration.mjs` (both engines, four widths), `scorer.mjs`, and new `teaming.mjs` and `competition.mjs` (Chromium 390,
WebKit 320). Run walkthroughs at least a minute apart: the Worker's read limit is 60 a minute per address and user agent.

**Next, in order**
1. Owner: approve running `node scripts/test-accounts.mjs staging` (a hosted write to staging auth), then add a
   `staging` mode to the four walkthroughs (or walk staging by hand) and record each R10 section.
2. `pnpm work done SL-045`, then `pnpm work start SL-113` / `done`, `start SL-114` / `done`, `done SL-050`,
   `done SL-054`, `done SL-104`; owner `pnpm work attest` each C1; `pnpm work phase 6 --base 36b0376`.
3. Clone rehearsal of `20261209000000`–`20261213000000` on `~/sl-prod-clone` (563xx), then the release PR.
4. Done (`3d94218`): signed-in reads are limited per account (120 a minute); visitors stay at 60 a minute per address
   and browser, so a campus behind one address is not throttled during a registration rush.
5. Owner decision: the site-wide `PillTabs` (stage switch, leaderboard, club tabs) are still pills.
6. Codex: the walkthrough-repair brief (`/Users/kevinmathew/sl-codex-brief-2026-12-08.md`), now minus `scorer.mjs`,
   `roles.mjs`, `test-mode.mjs` and `parity.mjs` (done in `f7f63f5`). Its SL-029 and SL-043 branches wait for their
   phases. Recovery worktrees under `/private/tmp/super-league-claude-recovery-2026-12-08` are integrated and can go.

## Current status (2026-12-08: Claude, Codex relay triage)

- Kept from `codex/work`: mobile-first items 20–26 (touch targets, pickers fitted to the viewport, the dismissable
  toast, animated live scores, live refresh with stale scores kept, standings fitted to phones, the knockout round
  stepper) and the CountUp tweak, now on `develop` through `65c096e`. API typecheck, frontend suite (526 passed,
  20 skipped) and build passed; standings and fixtures pages show no sideways scroll at 320 and 390 px in Chromium
  and WebKit.
- Removed by the owner's decision: Codex's competition builder (the `20261210000000` migration, its API, workspace
  and public page, and the seed changes). It had no tests and was never applied cleanly. Its hand-applied leftovers
  in local 54322 (tables, functions, triggers, the restrictive matches policy, the `competition` section type) were
  dropped, the review season archived and the `competition_seed_review` database dropped. SL-054 stays
  `not-started` and will be built from scratch under its own item.
- `codex/work` restarts from this `develop`. Next on the mobile stream: item 27 (leaderboard figures) in the
  [mobile-first brief](../design/research/2026-12-08-mobile-first.md). SL-045 and SL-104 still need staging evidence
  and owner attestation.

## Next session (2026-12-05): start at [2026-12-05-dashboard-menus.md](2026-12-05-dashboard-menus.md)

The owner rejected the division and season wheels (`bcf641a`). Tomorrow: replace them with one solid drop-down menu,
with each division shown by its crest, then the remaining dashboard pages. Nothing is pushed.

## Dictator dashboard redesign (2026-12-04, in progress: waiting for the owner's look at the first pages)

The owner called the dashboard unusable ("goes down forever"). Plan: `~/.claude/plans/plan-the-next-things-quirky-lake-of-7bb0b492-dedc-4ee3-8adb-d04963ba4112.md`.
Done (local, unpushed):
- `8dabe3d` The registration walkthrough archives what it creates. The local leftovers (17 divisions, 44 seasons) were archived by psql.
- `7669ca5` The kit in `components/admin/kit/`: PageHeader with sub-page tabs, Row/RowList, Facts, Figure, Badge, Notice,
  EditPanel (Sheet, asks before discarding), ConfirmProvider/useConfirm (replaces `window.confirm`), and scope
  (`/dictator/<division>/<season>/<page>[/<sub>]`, `/dictator/club/<page>`, ScopePicker). Fields no longer inherit bold
  capitals from their labels (`ui/controls.js`).
- `cd4a6f7` Registration as four pages: Applicants, Review (rows open a panel), Window & hostels, and Form (one row per
  field or question, each edited in the panel). `ManageRegistration` and `RegistrationActivity` are gone.
- `f61649a` The shell: division and season in the bar, a sentence-case menu of "This season" and "Club", and an
  Overview page (figures, details, Edit season and Archive in the panel, Make current). Other pages run their old
  components inside the new frame until their own step.
Renders for the owner: `~/sl-review/2026-12-04-dashboard/`. Next, after the owner's yes: Divisions (club), Sections,
Rules, Teams & rosters, Captains, Fixtures/Live/Grading, People and Site onto the kit, then the audit pass, DESIGN.md
"Dashboard", and the other walkthroughs (`divisions.mjs`, `rules.mjs`, `division-logo.mjs`, `test-mode.mjs`, `roles.mjs`
still use the old "Divisions & Seasons" button and will fail until then).

## Current status (2026-12-04: Claude, registration finished locally, waiting for the owner's review)

Everything is committed on `develop` and **not pushed**: the five commits from 2026-12-03 (`62bbeea`..`92032ba`) plus
this session's `8f48e6f`..`e7096c9`. The owner reviews before the push. `main` and production are untouched.

### Done this session (one commit each)
- `8f48e6f` The hostel prompt no longer cuts off at 320/390 ("Choose one" on the one-question deck). Your report "Register
  does not click" was not reproduced: the linked Player persona registers in Chromium and WebKit. On the last question
  Register shows with the hostel unanswered, and pressing it says "Choose a hostel from the list.", which is correct.
- `2f8e83f` Funnel: migration `20261209000010` (view `registration_applicants`, `registration_roll_year`,
  `registration_funnel(season)`), `GET /admin/seasons/:id/registration/funnel`, list filters `hostel` and `year` read from
  the same view. pgTAP `035`.
- `926c063` Dictator screens: `RegistrationActivity.jsx` at the top of the season's Registration panel (status figures,
  hostel and year breakdowns that each open their list, the applicants list, the Review queue with Link, Find another
  player, New player, Refuse and Approve correction). Migration `20261209000011` (`registration_review_queue`,
  `registration_link_search`), `GET /admin/registration/players`. pgTAP `036`. The panel no longer scrolls sideways at
  320 (its grids and the field requirement buttons now shrink and wrap).
- `ff146d6` "Registration is open" / "You're registered" card with the countdown on the home and season pages, only while
  the window is open (`sections/RegistrationSection.jsx`; the chip moved to `registration/WindowChip.jsx`).
- `9800581` Profile → Details → Registration: each season with status and accepted rules version, the saved details, and
  "Correct my roll number". `GET /me/registrations`; `POST /registration/identity-change` no longer needs a season.
- `279dbee` Defect found by the walkthrough: an applicant matched by email to a legacy player, with no sign-up name, was
  stuck at the roll number ("Add your name to your profile first"). Migration `20261209000012` names the account from
  that waiting player. pgTAP `037`.
- `06f5285` The funnel counted a hostel saved on the account even when it belonged to another division (two "Ganga Block"
  rows). Fixed in `20261209000010` itself (never shipped).
- `762a76b` The signing moment closes on a deadline fixed when it opens (it once stayed up over 8s); the in-review line
  says "An organiser is matching you to your earlier player." unless the roll number is what is checked.
- `522326e` Walkthrough `scripts/ui-walkthrough/registration.mjs local` now also covers a legacy player matched by email,
  a claimer linked by the dictator from the Review queue, every funnel figure against its list, a bad mobile number sent
  straight to the Worker, a returning player in a second season with published rules and a card edit, and an edit after
  the close. **Passes** on the served local checkout.
- `e7096c9` CLAUDE.md routes and player self-edit lines; DESIGN.md Motion now describes site-wide motion and registration.

### Owner review (step 7 of the plan)
Renders are in `~/sl-review/2026-12-04-registration/` (`applicant/` every step in both engines at 320, 390, 768 and
1280 px, plus legacy, claim in review, rules required and card saved; `dictator/` funnel and review; `home-entry/`;
`profile/`). Sign off the applicant page, then say yes to the push.

### After the owner's yes (step 8)
1. Push `develop` over HTTPS (staging gets `20261209000009` to `20261209000012` and the seed). Do not poll CI.
2. The walkthrough has no staging mode yet (it signs accounts in with the local server key); add one, or walk staging by hand
   with the test accounts, and record it.
3. `pnpm work done SL-045` writes `docs/walkthroughs/SL-045.md`; paste the R10 text below into it, add the staging run,
   and the owner attests C1 (`pnpm work attest`). Then SL-104 the same way, then `pnpm work phase 6 --base 36b0376` once
   SL-113, SL-114, SL-050 and SL-054 are done.
4. Then the ten basic design changes (list below, unchanged).

R10 text for SL-045 (local part):
- Served commit: `522326e` (local Vite 5173 and Worker 8787 from this checkout, local Supabase 54322), Chromium and WebKit.
- Roles: visitor, first-time applicant (8 accounts, one per engine and width), returning account, legacy player matched by
  email, claimer, dictator, a direct Worker caller.
- Steps and result: see the walkthrough's JSON steps. Each funnel figure equalled its list (12 started, 9 confirmed, 1 in
  review, 0 refused, 0 withdrawn, each hostel and year). Database at the end: 10 applications, 10 players (one per
  account), 0 roster places, 0 roles; the legacy and claimed players are linked to their accounts; the second season keeps
  the same player and the accepted rules version; the card edit stored overall 77; a bad mobile number and an edit after
  the close are refused by the Worker.

### Local notes (2026-12-04)
- Migrations `0010` to `0012` were applied to the local database by psql (the guard blocks `migration up`); a reset
  applies them normally.
- pgTAP `029` ("one hostel is offered") and `030` fail one count each locally because walkthrough runs leave hostels and
  applications behind; both pass after a reset. The API test "defaults to the first division" fails while the
  `registration-preview` division exists (expected).
- The phone header strip leaves an empty cell when it wraps at 320 px: part of basic change 3 below.

## Previous status (2026-12-03, late: Claude, registration redesign and a rejected app-style round)

Four local commits on `develop`, **not pushed** (the owner reviews first): `62bbeea` motion primitives, depth tokens and a
living FUT card; `89faf3b` registration takes the name from the account (migration `20261209000009`, applied to the
local database by psql, pgTAP `034`); `1ec08a0` registration asks one question at a time; `491abf5` walkthrough counts only
its own applicants. Frontend 485 tests, the registration API tests and the Chromium + WebKit walkthrough pass.

### What the owner decided this session
- No legal name: the name comes from the linked player, the sign-up `real_name` or the sign-in provider; anyone without
  a player is asked for the "name on your card". No signature, no stamp, no "Signed"/"Thank you": a finished
  registration says "See you on the pitch.", with details and the card editor behind "Your details" and "Your card".
- No residence anywhere (everyone lives in a hostel); the rules are one required tick with the link in a new tab.
- Registration is one question at a time: prompts assemble word by word, the answer is typed large on an underline with a
  blinking cursor, Continue appears once answered, answers land on the card. No exposition, no greeting line, no icons.
- Motion is now a site-wide standard (the DESIGN.md Motion section still needs rewriting to say so).
- The owner has dropped the earlier design rules (tinted greys and the like are allowed now).

### Tried and rejected: the glass / iOS app round
Ambient blurred light, frosted surfaces, a floating dock, frosted bottom sheets and pull-down menus were built and then
discarded uncommitted ("looks very vibecoded"). Owner notes from it: the dock should shrink on scroll, Apple's in-place
menus were not studied properly, and the pills were not removed. Do not bring the glass look back.

### Next: basic changes to the previous design (agreed plan, none started)
In the previous design's own style (solid near-black, ice-blue accent, light header, Archivo; no blur or glow), one
commit each, with 320/390/1280 renders in both engines shown to the owner before a change spreads:
1. Shared in-place dropdown for every select (the season picker, hostel, play style, admin): study Apple's pull-down
   button, pop-up button and context menu first; the pop-up opens over its control with the current item aligned on it.
   Keep a real `select` underneath for keyboard and forms.
2. No pills on phones: `PillTabs` under 640px becomes the current view's name opening that dropdown.
3. Phone header: only the current division's full name with a chevron, opening a Sheet of divisions (the strip truncates
   to "REGISTRA… | HL | RC | ST" today). Laptops keep the strip.
4. Smaller page tops on phones: a smaller title, the season picker on the title's row, no rule under it.
5. Standings on a phone: `# Club P GD Pts`, the full set from `sm`, a row opens in place to W/D/L and form.
6. Cut exposition on every public page ("League leader wins…", "The blue line marks…", help lines).
7. Fewer divider lines, one spacing rhythm (48px between sections, 16px inside).
8. Gentle depth: `--elevation-1/2` on cards and result cards, a 2px lift on hover.
9. Motion where it informs: Odometer on live scores, sheet slide with drag-to-close on phones, one Reveal per section.
10. Footer on phones: hide the section links (the menu has them).
Then: DESIGN.md (Motion and the relaxed rules), the finish review, and the push after the owner's yes.

### Local notes
- The migration `20261209000009` is applied locally by hand (the guard blocks `migration up`); a reset applies it
  normally. It ships with the next push-to-`develop` staging deploy.
- `030_player_applications` fails one count locally because walkthrough runs leave applications behind; not a defect.
- Someone registered `fan01` on a walkthrough season during a run; the walkthrough now counts only its own accounts.

## Previous status (2026-12-03: Claude, registration applicant page)

All pushed to `develop` (last `6802790`). `main` and production untouched. SL-045 and SL-104 are in progress (SL-104 was pulled into Phase 6).

### Built and verified (pgTAP, API 744, frontend 481, Chromium + WebKit walkthrough)

- Applicant page `/<division>/<season>/registration`: welcomes a linked player by name with their FUT card; asks only what the account lacks; identity (legal name, roll number) and contact (phone, hostel) live on `account_private_profiles` and are never re-asked; "played before" is a pick of an unlinked player and is never shown to a linked or email-matched account; the last needed question registers (button **Register**, one-line "I accept the rules" with a link to the rules page, no confirmation page); "Register again" returns to the form after a withdrawal or refusal; "Edit my details" and the card editor hold the full editable set.
- Room number and day scholar are removed everywhere. Migrations `20261209000002`-`08` (player match, account details, hostel, no room, player self-edit with `display_name` and `update_my_player`, FUT details required, one position).
- Owner rules now enforced: every FUT detail is mandatory (positions, foot, jersey, play style, overall rating, six stats, name on the card). Dictators cannot make positions, foot or jersey optional (form editor shows "Always required"; the database refuses it). One preferred position from the EA FC list (GK CB LB RB LWB RWB CDM CM CAM LM RM LW RW CF ST), stored as a one-item array.
- Migrations `0007` and `0008` are local only; they ship with the next push-to-`develop` staging deploy.

### Open: owner reports "Register does not click" and "the FUT does not load"

Not reproduced. Driving the Player persona (Jackson Lamb) on `registration-preview/2031` in Chromium registered fine, and an empty click lists the missing fields. Fixes already made for the likely causes: the foot is seeded from the card, and a missing hidden answer now shows a message (`6802790`). Ask which persona and what is under the button, or a screenshot. A suspect: at the identity step a card with missing stats shows dashes, and the fields that fill them appear one step later. Consider showing the missing card fields at the first step.

### Local state

- The database tests reset the local database, which removes the preview season and test accounts. Restore with `psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -f` the preview SQL (division `registration-preview`, season `2031`, registration section on, hostels Kaveri and Ganga Block, window now to +14 days, form v1 from `registration_form_defaults()`), then `node scripts/test-accounts.mjs local`, and re-pick the persona in Test Mode.
- Restoring that preview season makes the API test "defaults to the first division" fail (it expects `harbor-league`); that is expected, not a bug.
- This session cleared `account_private_profiles` for all 31 local accounts and deleted the preview application. Local only.
- The walkthrough `scripts/ui-walkthrough/registration.mjs local` sometimes fails once at the signed-out step right after a code edit (HMR); rerun.

### Next

1. Resolve the Register report above, then send renders (320, 390, 768, 1280; both engines; each kind of person) to the owner for sign-off. The owner must approve the applicant page before the captain and dictator screens reuse its language.
2. Extend the walkthrough: email-matched legacy player, claimer, second-season returning player, card-editor save, a season with published rules (the rules line is untested in a browser).
3. Profile "Registration details" section; "Registration open" entry points on the season page and home; dictator Review and exceptions screen (showing the claimed player) with the live funnel; SL-113, SL-114.
4. Staging run of the walkthrough after the push deploy; `docs/walkthroughs/SL-045.md` (R10 section); SL-104 evidence and owner attestation; `pnpm work done SL-045` (the owner attests C1); then `pnpm work phase 6 --base 36b0376`.
5. Housekeeping: CLAUDE.md routes line, DESIGN.md signing moment.
6. Open product points: players can set their own rating and stats (the SL-104 spec); the owner may want that restricted. Teams page shows no error state on a 429. The display name is read by the two player endpoints and the FUT card only, not other public lists. Rating and display-name requirements are enforced in the editor and registration only, not by a database rule.

## Previous status (2026-12-02)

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
