# Current checkpoint

The live relay checkpoint shared by Claude (main checkout, `develop`) and Codex (`../super-league-codex`,
`codex/work`). The agent that stops rewrites this file last, after committing its work. See `AGENTS.md` for the
handoff steps.

## Status

- 2026-11-30: Claude holds the work, in the main checkout on `develop`.
- The owner moved the design foundations (SL-090) to phase 5: "Move SL-090 to phase 5", and chose "Use impeccable so we keep own identity, same patterns". SL-090 is in progress. SL-045 is still not to be planned or started until the owner says so; the other Phase 9 items stay where they are.
- Phases 0 to 4 are complete.

## SL-090: where it is

- Built: tokens with three identity options (`frontend/src/design/`), primitives (`frontend/src/components/ui/`), the `/design` review page with a division page and a phone scorer (`frontend/src/pages/design/`), `docs/design/PRODUCT.md` and `DESIGN.md`. Existing pages are not restyled.
- Verified at `394f36c`: all frontend tests (421 passed, 20 local-only skipped), eslint on the new files, the site build, the changed-file test mapping against `9fd7a7f`, and the Impeccable detector (no findings).
- Browser check at 390, 768, 1024 and 1440: no horizontal overflow, no link or control under 44px. It used intercepted synthetic answers because Docker was not running, so it is **not** R10 evidence.
- Not done: the R10 walkthrough on real data (local and staging), the walkthrough file, a keyboard and reduced-motion pass in a real browser, the Impeccable finish review (skipped: no subagents).

## Exact next step

1. The owner opens `/design` on staging and picks an identity option (A, B or C), or asks for changes.
2. Lock the choice: drop the other blocks in `tokens.css` and `identities.js`, load the chosen fonts in `frontend/index.html`, update `DESIGN.md`.
3. R10 walkthrough with local Supabase and the Worker, then staging; then `pnpm work attest SL-090 C1` (owner) and `pnpm work done SL-090`.

## Owner actions

- Start Docker (`colima start`) for the local walkthrough.
- Review `/design` and choose the identity option.
- Confirm fair-play weighting (yellow 1, red 3) before a product page uses it.
- Season setup release, still on your go-ahead only: follow “Next release” in [`docs/release.md`](../release.md). Public season pages are unavailable between the deploy and the production migrations. Confirm `NODE_VERSION` is 24 in Cloudflare first, and check Dependabot's first run afterwards.

## Held back on purpose

- **Supabase CLI stays on 2.x** (2.122.1). Version 3 `init` writes `config.jsonc`, but the restore test in `scripts/backup/database-backup.sh` edits `config.toml`; `db push` also targets the local stack by default and needs `--remote` and `--yes`, and the project guard does not know `--remote`. An upgrade needs the backup script, `db-deploy.yml` and the guard changed together, with the restore test proven in CI.
- **ESLint stays on 9**: `eslint-plugin-react` supports no later major.
- A staging browser connection stall from the owner's machine made the `divisions` walkthrough slow at times; it allows 40 s on staging (cause unconfirmed, not the app).

## Local toolchain and database

Node 24.15 or later (`.nvmrc`) and pnpm 12. Local Supabase on 54322 was not running on 2026-11-30. No dev servers are left running.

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
