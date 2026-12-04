# Handoff 2026-12-05: dictator dashboard, solid menus with crests, then the remaining pages

Start here tomorrow. Everything below is local on `develop` and **not pushed**: the owner reviews before any push. `main`
and production are untouched.

## Where things stand

The dashboard frame, Overview and Registration are redesigned and committed (newest first):

| Commit | What it holds |
|---|---|
| `bcf641a` | Division and season wheels, and Registration as one page. |
| `261a8af` | Checkpoint. |
| `f61649a` | The shell. |
| `cd4a6f7` | Registration pages. |
| `7669ca5` | The kit. |
| `8dabe3d` | The walkthrough archives what it creates. |

The registration commits from 2026-12-03 and 2026-12-04 are held for the owner's review as well.

What `bcf641a` holds:
- `ui/Wheel.jsx`: the iOS-style drum. **The owner has rejected it; it is replaced tomorrow.**
- `ui/useStaleWhileLoading.js`: keeps the last data on screen, dimmed, while the next loads, so a change of season does
  not flash or remount.
- `ui/JumpRail.jsx`:
  - Registration is one page in four parts (Applicants, Review, Window & hostels, Form).
  - On wide screens a rail lists the parts; on smaller screens a sticky control jumps between them.
  - The address keeps the part (`#review`), and old sub-addresses (`/registration/review`) redirect to it.
- **Pages:**
  - Pages are keyed by page, not by season.
  - The season control sits beside the page title through `HeaderLead` in `components/admin/kit/index.jsx`.
  - Applicants shows 8 rows, then "Show all".
- **Checks:** 503 frontend tests pass. The registration walkthrough (`node scripts/ui-walkthrough/registration.mjs local`)
  passes end to end. Renders are in `~/sl-review/2026-12-04-wheel/`.
- **Local data:** two synthetic past seasons, Harbor League 2025 and 2024, were added to the local database so there is
  more than one season to choose.

## The owner's verdict on the wheels (2026-12-04)

- "The divisions scroll looks really bad."
- They asked why it doesn't loop endlessly like Apple's picker.
- The season should be a plain drop-down "like Apple", with no scrolling. Their reference is a macOS menu (a short
  list under the control, a tick on the chosen item). They chose a **solid** menu, not the glass of the picture: glass
  and blur were rejected earlier.
- For the division they wanted something football-inspired. They turned down three offers (kick-off team select,
  stadium scoreboard flip, crest drum) and said: "I am not sure if any of these are good UI, please think."

## Decision (approved 2026-12-04): one solid menu everywhere, divisions shown by their crest

**Why not a loop.** Apple loops long number lists (hours, minutes), where the ends don't matter. With 3–6 divisions a
loop shows the same names again and hides where the list ends.

**Why not a wheel.** A wheel is a gesture control for picking among many values. A division is chosen rarely, from few.

**Football apps already settle this.** FotMob, OneFootball and the Premier League app switch competitions by the
competition's crest and name, and a tap lists every competition, crest first. The football feel comes from the crests,
not from the mechanics. Divisions already carry `logo_url` and `primary_color`, and `frontend/src/components/ui/Crest.jsx`
draws a logo, or initials on the colour.

### What to build

**1. `frontend/src/components/ui/Menu.jsx`: one solid drop-down, used three times.**

Placement:
- It opens under its control, aligned to the control's left edge and kept on screen.
- It is at least 200 px wide, with 44 px rows.

Look:
- `bg-surface-sheet`, a `border-rule` border, `rounded-card`.
- No blur, glass or glow.

Motion:
- A 120 ms fade and scale from 0.97 at the control's corner.
- Instant with reduced motion (`useLessMotion` from `ui/motion/presets.js`).

Accessibility and keys:
- The button has `aria-haspopup="menu"` and `aria-expanded`.
- The list is `role="menu"`, with `menuitemradio` items carrying `aria-checked`.
- Arrow keys, Home and End move; Enter and Space choose.
- Escape closes the menu and returns focus to the button; Tab closes it.
- Typing letters jumps to the matching item.
- A tap outside closes it without choosing.

Rendering:
- Portal to `document.body` in a `sl-root` wrapper, as `ui/Sheet.jsx` does, so no ancestor transform clips it.
- With one choice, it shows plain text and no button.

Each item: `{ value, label, note, icon }`, with a tick on the chosen one.

**2. The division menu, in the top bar.**
- The control shows a 28 px `Crest`, then the name in sentence-case semibold, then a chevron.
- Each item shows its crest and name; a division that is not public gets the note "Hidden".
- In `kit/scope.jsx`, also select `logo_url, primary_color` in the divisions query.
- Rename `DivisionWheel` to `DivisionMenu`. Keep `chooseDivision`, which lands on that division's current season and,
  on a club page, only remembers the choice.

**3. The season menu, beside each page title.**
- The control reads "2026 ▾".
- Seasons are listed newest first, with a tick and the note "Current".
- Rename `SeasonWheel` to `SeasonMenu`. It goes through `HeaderLead`, which already works.

**4. Registration parts on phones.**
- `ui/JumpRail.jsx` uses `Menu` instead of `Wheel` for the sticky control ("Window & hostels ▾").
- The wide-screen rail stays as it is.

**5. Clean-up.**
- Delete `ui/Wheel.jsx` and `ui/__tests__/Wheel.test.jsx`.
- Move the `useStaleWhileLoading` test into the new `ui/__tests__/Menu.test.jsx` or its own file.

**6. Tests.**
- `Menu.test.jsx`: opens without a dialog; a choice calls `onChange`; Escape and a tap outside choose nothing; the keys
  move; type-ahead jumps; one choice is plain text.
- `pages/__tests__/AdminDashboard.test.jsx`: the wheel steps now use the `menuitemradio` role. Names:
  - `Division: Harbor League`;
  - `Season: 2026`.
- `components/admin/__tests__/RegistrationWorkspace.test.jsx`: the phone control is named `Part of the page: Applicants`.
  Keep the name, or update the test.
- Keep the test "turns the season ... swaps the page in place" (no remount).

**7. Memory.** Update `pickers-change-in-place.md`: the wheel was rejected, solid menus with crests were chosen, and
loops and wheels are for long value lists only.

### Verification for this step

1. Start Vite fresh first. A long-running dev server goes stale during big edits and makes the walkthrough fail on
   unrelated steps.
   - Stop it, then run `pnpm dev:frontend`.
   - The Worker runs with `pnpm --dir api dev`; Supabase is local on 54322.
2. Renders at 320, 390, 768 and 1280 px in Chromium and WebKit:
   - the bar with its crest;
   - the division menu open;
   - the season menu open;
   - the Registration part menu open on a phone.
   - No sideways scroll and no page errors.
   - The scripts can be adapted from the scratchpad versions, which may be gone: drive Test mode → Dictator, then
     `/dictator/harbor-league/2026/overview` and `/registration`.
3. A Playwright check:
   - choose 2025 from the season menu: the address changes, there is no skeleton, and the page does not remount;
   - Back returns to 2026;
   - the arrow keys work on the division menu.
4. `pnpm --dir frontend exec vitest run` passes, with ESLint `--quiet` clean on the changed files.
5. `node scripts/ui-walkthrough/registration.mjs local` passes.
6. Commit (for example `feat: solid menus for division and season, with crests`), copy the renders to
   `~/sl-review/2026-12-05-menus/`, and **stop for the owner's look** before step 4.

## After the owner's yes: the remaining pages (one commit each, with tests)

Every page follows the same pattern:
- `PageHeader` with one primary action;
- a `JumpRail` when the page has parts;
- rows (`Row`/`RowList`) that open an `EditPanel`;
- `useConfirm` instead of `window.confirm`;
- scope from `useDashboardScope()`, with no division or season selects inside pages;
- data loaded through `useStaleWhileLoading`.

Pages still on their old layouts are wrapped in `LegacyPage` in `pages/AdminDashboard.jsx`.

**4. Divisions (club)** replaces `components/admin/ManageDivisions.jsx` (376 lines).
- Division rows show name, short name, number of seasons and visibility.
- Archived divisions sit under a collapsed "Archived (n)".
- A division's page has Details, Logo (`DivisionLogo.jsx`) and Seasons as rail parts.
- Add division and Add season open in the panel.
- Move `validateSeason`, `SEASON_FORMATS` and `SEASON_STATUSES` to a small module; `SeasonOverview.jsx` imports them.

**5. Sections and Rules.**
- A new `sections` season page: rows with on/off and in-menu toggles, move up/down with lucide arrows, and label and
  settings edited in the panel.
- `ManageRules.jsx` goes onto the kit, keeping `rulesDraft.js`.

**6. Teams & rosters, and Captains.**
- `ManageRosters.jsx` (612 lines): team rows open the roster in the panel, through the same RPCs.
- `ManageCaptains.jsx`: assign and revoke from the team row.
- Both drop their own division and season selects.

**7. Fixtures, Live and Fantasy grading.**
- `ScheduleMatches.jsx`: match rows, with a panel to create and edit.
- `LiveController.jsx`: match rows open the live control. It keeps its large score controls, and `ScorerWorkspace`
  keeps using it.
- `GradePredictions.jsx` goes onto the kit.

**8. People and Site.**
- A `people` club page with rail parts:
  - Access (`ManageRoles`);
  - Scorers (`ManageScorers`);
  - Account links (`AccountMatches`, `ManualLink`, `PlayerAccountLink`).
- Home (`ManageHome`), Newsletter (`ManageNews`) and Audit (`AuditHistory`) go onto the kit, with copy cut down to labels.
- Delete `LegacyPage`.

**9. Finish.**
- An impeccable audit and polish pass across every page.
- A "Dashboard" section in `docs/design/DESIGN.md` (menu, rail, rows, panel, confirm, in-place swaps).
- Move the walkthroughs to the new addresses and controls: `divisions.mjs`, `rules.mjs`, `division-logo.mjs`,
  `roles.mjs`, `test-mode.mjs`, `match-events.mjs` and `parity.mjs`. The first three still click the old
  "Divisions & Seasons" button and fail until their pages move.
- Update `CURRENT.md` and the memory.

Owner gates:
- after the menus (above);
- after step 9;
- nothing is pushed until the owner says yes.

## Then: registration close-out (after push approval)

1. Staging walkthrough.
2. `pnpm work done SL-045` (writes `docs/walkthroughs/SL-045.md`).
3. Owner C1 attestation.
4. SL-104 close-out.
5. The owner's 10 basic design changes. Offer then the solid menu and the jump rail for the public division and season
   pages (`DivisionSwitch.jsx`, `ui/SeasonSelect.jsx`, `PillTabs` sections), as one control language across the site.
   Do not apply them before the owner has seen the dashboard on a phone.

## Known, not caused by this work

- Lint errors already in the old admin components (`ManageRules`, `PlayerAccountLink`, `ScheduleMatches` and others) and
  in `App.jsx`. They go away as each page is rewritten.
- pgTAP `029`/`030` miscount locally because of leftover rows.
- The API test "defaults to first division" fails while the local `registration-preview` division exists.
