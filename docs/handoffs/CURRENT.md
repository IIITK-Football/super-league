# Current checkpoint

The live relay checkpoint shared by Claude (main checkout, `develop`) and Codex (`../super-league-codex`,
`codex/work`). The agent that stops rewrites this file last, after committing its work. See `AGENTS.md` for the
handoff steps.

## Status

- 2026-11-30: Claude holds the work, in the main checkout on `develop`.
- The owner moved the design foundations (SL-090) to phase 5: "Move SL-090 to phase 5", and chose "Use impeccable so we keep own identity, same patterns". SL-090 is in progress. SL-045 is still not to be planned or started until the owner says so; the other Phase 9 items stay where they are.
- Phases 0 to 4 are complete.

## SL-090: where it is

- Built: primitives (`frontend/src/components/ui/`), the `/design` review page (`frontend/src/pages/design/`) and one token set (`frontend/src/design/tokens.css`): near-black page, near-black cards, faint grey hover, white, warm gold (`#f0b94a`, approved), red; Archivo. The owner chose this hover treatment from rendered options on 2026-11-30, then asked for the header to follow the mockup closely: light grey bar, red selected division. Existing pages are not restyled.
- The owner rejected generated palette, font and shape variants ("The designs reek of AI"). The direction is the mockup (`~/repos/super-league-mockup-workshop/`): its structure and restraint, black, few colours, own values. A volt green was rejected too; the owner asked for a warm gold chosen with Impeccable, and for no reliance on crests or photos. Do not offer self-invented variants or bold accents.
- Verified on 2026-11-30: frontend tests (356 passed, 20 local-only skipped), eslint on the changed folders, the site build, the Impeccable detector, and screenshots of the division, parts and scorer pages at 390 and 1440 on local data.
- Home video: real HLS (`/api/media/wsl1`, standing in for the stitched file) on every division, opening at rotating start times [0, 2, 4]; playback checked in Chromium, not on Safari or a phone. The file, its times and a current-division setting are not configurable yet (SL-060, D-07).
- Deferred by the owner: the scorer built to the live match API (SL-050). The unfinished rewrite is in `git stash` ("design: scorer rebuilt to the live match API"). It needs: one-tap goal with scorer and assist added later; own goals recorded on the player's own team and counted for the other; assists only on goals and never the scorer; a player required for cards; minute 0 to 150 and added time 0 to 30; version on corrections and a reason on removal; clock, half time and penalties. The committed example is appearance only and gets own goals and cards wrong.
- Audit on 2026-11-30 (division, parts, scorer at 390, 768, 1024, 1440): no overflow, no target under 44px, no rendered text under AA contrast, no unnamed control; tab order and focus rings, sheet focus and return, tab arrows and reduced motion pass; colour-vision simulation keeps the meaning (letters, signs and the line).
- Owner tested Low Power Mode in Safari on 2026-11-30: the video starts only on a tap, not on scroll or hover. That is Safari's rule.
- R10 walkthrough passed locally on 2026-11-30 at `7d50b20` (`docs/walkthroughs/evidence/SL-090-ui-local.json`); it found and led to fixing two faults on division switching (the opening replayed, and the team boards crashed). The selected division now stacks its name on phones and onward links carry arrows.
- Home opening, checked in the browser on 2026-11-30: the footage alone at rest, no jump at the lock, the live bar scrolls with the page, the header hides on the way down and returns on the way up. Not yet tried on a physical phone.
- Not matched: news images and crests are local seed placeholders (the mockup substitutes footage frames); the season picker hides when a division has one season.
- Not done: the owner's review, R10 walkthrough, keyboard and reduced-motion pass, colour-vision simulation, Impeccable finish review (no subagents).

## Exact next step

1. Staging walkthrough passed on 2026-11-30 at `a1d3d88` (`docs/walkthroughs/evidence/SL-090-ui-staging.json`).
2. The owner reviews `/design` and records C1: `pnpm work attest SL-090 C1 "<note>"`.
3. Then `pnpm work done SL-090`, fill in the walkthrough, commit, run it again.

## Owner actions

- Review `https://develop.super-league.pages.dev/design` (division, parts, scorer) at phone, tablet and desktop, including keyboard focus and reduced motion, and try the video on your iPhone. Then attest C1.
- Decide whether to fix the old stylesheet that hides navigation on landscape screens up to 950px wide now (it belongs to the tablet navigation item).
- Confirm fair-play weighting (yellow 1, red 3) before a product page uses it.
- Season setup release, still on your go-ahead only: follow “Next release” in [`docs/release.md`](../release.md). Public season pages are unavailable between the deploy and the production migrations. Confirm `NODE_VERSION` is 24 in Cloudflare first, and check Dependabot's first run afterwards.

## Held back on purpose

- **Supabase CLI stays on 2.x** (2.122.1). Version 3 `init` writes `config.jsonc`, but the restore test in `scripts/backup/database-backup.sh` edits `config.toml`; `db push` also targets the local stack by default and needs `--remote` and `--yes`, and the project guard does not know `--remote`. An upgrade needs the backup script, `db-deploy.yml` and the guard changed together, with the restore test proven in CI.
- **ESLint stays on 9**: `eslint-plugin-react` supports no later major.
- A staging browser connection stall from the owner's machine made the `divisions` walkthrough slow at times; it allows 40 s on staging (cause unconfirmed, not the app).

## Local toolchain and database

Node 24.15 or later (`.nvmrc`) and pnpm 12. On 2026-11-30 local Supabase (54322), the Worker (8787), Vite (5173) and the mockup (5180) were left running for the owner's review.

## In flight

Untracked `.github/agents`, `.github/hooks`, `.github/skills`, `.pnpm-store/` and `supabase/` predate this work and were left alone.

## Contributor prototypes to read when their item comes up

- #185 → SL-050 phone scorer.
- #186 → SL-053 lineups.
- #187 → SL-090 design system.

## Remaining order

1. Finish SL-090.
2. SL-045, only when the owner asks.
3. SL-050, SL-054; SL-053, SL-108; Phase 8; Phase 9; Phase 10.
