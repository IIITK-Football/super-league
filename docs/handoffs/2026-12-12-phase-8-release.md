# Handoff 2026-12-12: phase 8 release, phase 9 match work

## Where things stand

- **Release PR #216** ("Release: phase 8, the match centre") is `develop` at `e536e270`: the earlier release head `b98b350`, the SL-123
  evidence (cherry-picked), the backlog move to phase 9, release notes (`docs/release.md`, "Production release: phase 8") and the
  SL-124 no-repetition rule.
- **The gate failed** on `records`: `SL-123: the evidence commit 25903dc is not part of this history`. The evidence was
  cherry-picked, so its recorded commit is the old one. Fix in progress: in a detached worktree `/Users/kevinmathew/sl-rel8b` at
  `e536e270`, run `node scripts/work/cli.mjs rerecord SL-123`, commit `chore: record the one-screen scorer evidence in the
  release history`, push `HEAD:develop` over HTTPS (see CLAUDE.md working notes; needs the sandbox off), then check
  `gh pr checks 216`. If the rerecord refuses, read its message: the evidence must name a commit in the history
  (`backlog/evidence/SL-123.json`).
- The release migrations (`20261229000000` to `20261231000004`) were rehearsed on `~/sl-prod-clone` (now at `20261231000004`,
  74 recorded; row counts unchanged).
- Owner steps for the release: `/Users/kevinmathew/sl-owner-steps-2026-12-12.md` (merge with a merge commit, approve
  `Database Production` after the backup, phone smoke check).

## Do not push local `develop` until #216 is merged

Local `develop` (main checkout) is the release plus the unfinished phase 9 work, rebased on `e536e270`. Pushing it adds that
work to the release PR. After the merge, rebase onto the new `origin/develop` (it will include the rerecord commit) and push.

## Phase 9 (backlog, owner 2026-12-12)

Order: SL-126, SL-127, then SL-124, SL-125, SL-074, SL-102. Each item file carries the owner's decisions.

- **SL-126** the match chip must be the squad FUT card (`/<d>/<s>/teams/<team>/<player>`) scaled down; `ui/CardChip.jsx` draws
  its own face today. One card component.
- **SL-127** links on every named player, club and match. Started locally: `lib/routes.js` (`playerPath`, `teamPath`,
  `matchPath`) and `ui/EntityLink.jsx` (`PlayerLink`, `TeamLink`, `MatchLink`, `LinkScope`), `CardChip` `href`.
- **SL-124** match page. Local `develop` has a rebuild (tabs Timeline/Line-ups/Table/H2H shown only with content, match bar,
  halves with scores, centre minute line, full chips with badges, "Came on" bench row, `ScoreLines` header). The owner judged it
  still wrong: it repeats facts (goal and assist written, then shown again as cards). Rule: each fact once; the assist card
  gets a boot mark; never shrink or hide the card. Design through Impeccable, render options on the real page first. Surface
  brief: `frontend/.impeccable/surfaces/src-components-matchtimeline-jsx.md`. Review fixtures: the `match-pitch.mjs`
  walkthrough plants rich matches.
- **SL-125** referee role: built (migration `20261231000005`, API, `RefereeMatch`, People → Referees), local walkthrough
  passed both engines; needs staging run and the owner's attestation.
- **SL-074** screenshot job's own R2 key (workflow and tests done locally); the owner's credential steps return with it (old
  copy: scratchpad only, rewrite them when the item resumes).
- **SL-102** guard test `api/test/tooling/retired-surfaces.test.ts` done locally; finishes after SL-074.

## Owner preferences learnt today

- Every design task goes through Impeccable; ask the real questions in one go; show renders before building.
- Never redesign, shrink or hide the FUT card. No repetition. Every name links. Check 320 and 390 px in WebKit and Chromium.
- Do not query GitHub secrets; only disable the sandbox for the develop push and `gh` reads of PRs and runs.
