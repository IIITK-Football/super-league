# SL-003 — Capability matrix for the five roles

**Status:** Approved by owner 2026-11-16 (Phase 0 decision record). Source for API authorization, RLS, and dashboard access tests (SL-024/025, SL-092).

> Six distinct roles — **user**, **captain**, **scorer**, **referee** (amendment 2026-12-12), **editor**, **dictator** — as approved by the owner. `CLAUDE.md` has been updated to match (it is git-ignored).

## Roles

| Role | Power in one line |
|---|---|
| **user** | Public features and own account/predictions. |
| **captain** | Edits their assigned team's details/branding and permitted presentation fields of *existing* players; submits lineups. |
| **scorer** | Changes all match data and match events. Nothing else. |
| **referee** | Runs an assigned match's clock and books yellow and red cards (and corrects or removes them). Nothing else (amendment 2026-12-12). |
| **editor** | Creates, edits, and publishes newsletter content. Nothing else. |
| **dictator** | Manages everything, including divisions, seasons, teams, players, assignments, config, and roles. |

**No role implies another.** No alias: `admin` is not scorer or dictator; `editor` is not a general editor. Each role grants only its row above plus the user baseline.

## Assignment scope

- Only a dictator changes roles and assignments.
- **Captain** is scoped to a team entry (team + season) and acts only there.
- **Scorer** is scoped to assignments (division/season, optionally matches). Dictators are unscoped.
- **Referee** is scoped the same way, through `referee_assignments` (a season or one match, optional expiry).
- **Editor** is global to newsletter content (no division scope required).
- A person may hold several roles at once; each is an independent grant and none implies another (D-03). Captain and scorer powers need an assignment on top of the grant, and a captain assignment is writable while its season is current or upcoming (D-03 addendum, 2026-11-20).
- **Implemented (SL-024):** `user_roles` holds the grants, `captain_assignments` and `scorer_assignments` hold the scopes, and the database helpers `has_role`, `is_captain_of` and `can_score` decide. Row level security, the API routes and the dashboard use the same helpers. See `docs/decisions/D-03-roles-and-assignments.md`.

## Captain: explicit field allow-list

**Team (assigned team entry only):** team name, short name, logo, primary and secondary colours, other branding/presentation fields (e.g. kit/crest description) defined by the team-branding model.

**Existing players on their roster — presentation/FUT only:** position, jersey number, FUT overall rating, FUT attributes/stats display values, play style, card portrait/image.

**Never (any route, RPC, policy, or direct DB access):**
- Create, remove, or archive a player or roster membership.
- Rename a player (first/last/display name).
- Falsely register a player, or link/unlink a player to a user account (includes the `email` link field).
- Change protected identity fields: roll number, email, account link, player ID, and team membership.
- Edit players on any team other than their assigned one.

Lineup submission selects existing roster members only and implies no roster ownership. Under SL-045, successful submission by a verified first-time applicant can create and link their own player record through the registration transaction. Manual links and protected-field corrections remain dictator operations.

## Matrix

Legend: **R** read, **C** create, **U** update, **D** delete, **P** publish, **own** own rows, **assigned** within assignment, **—** none. Enforced by server authorization **and** RLS wherever direct DB access exists.

| Entity / action | Public | User | Captain | Scorer | Editor | Dictator |
|---|---|---|---|---|---|---|
| Divisions, seasons, phases, config | R (published) | R | R | R | R | CRUD |
| Teams / team entries (structure) | R | R | R | R | R | CRUD |
| Team details & branding (allow-list above) | R | R | **U assigned team** | R | R | CRUD |
| Roles, assignments (`user_roles`) | — | R own | R own | R own | R own | CRUD |
| Person/player: create, delete, rename, account-link, roll number, email | R public fields | — | **—** | — | — | CRUD |
| Person/player: own profile fields (where authorized) | R | U own | U own | U own | U own | CRUD |
| Player FUT/presentation fields (allow-list) | R | — | **U assigned team's existing players** | — | — | CRUD |
| Roster membership (add/remove) | R | R | R own team; **no direct add/remove**; adds only through an accepted offer or join link, releases only an offer-joined player, in the teaming window (D-12) | R | R | CRUD |
| Lineup | R after publish | — | C/U assigned team, existing members only, under SL-053 | R after publish | — | CRUD |
| Match schedule/teams/phase | R | R | R | R; U schedule fields if assigned | R | CRUD |
| Match state (status, minute/timer, score, penalties, final result) | R | R | — | **CRUD assigned, incl. corrections** | — | CRUD |
| Match events (goals, own goals, assists, scorer attribution, cards, undo) | R | R | — | **CRUD assigned, incl. later fixes** | — | CRUD |
| Standings/stats/leaderboards (derived) | R | R | R | R (recomputed from match edits) | R | R; recompute/regrade |
| Division predictions | — | CRUD own (before lock) | CRUD own | CRUD own | CRUD own | R all; regrade |
| World Cup fantasy | R | CRUD own | CRUD own | CRUD own | CRUD own | R all; data & grading |
| Newsletter content | R published | R | R | R | **C / U / P** (no delete) | CRUD |
| Polls, home content, share copy | R | vote | vote | vote | vote | CRUD |
| Registrations, forms, exports | — | C/R own application | C/R own team request; dictator approves structural changes | — | — | CRUD, export |
| Media upload | — | own avatar | assigned team logo/portraits | — | newsletter images only | all |
| Service credentials, system settings | — | — | — | — | — | server-side only |

## Hard boundaries (testable)

1. Scorer: no write on teams, players, rosters, accounts, roles, division/season config, editorial, or management.
2. Editor: write only newsletter content; no other table, no match, team, player, or role access. Editor cannot delete newsletter items.
3. Captain: no insert/delete on players or roster rows (except the consent-only offer and join-link route in the amendment of 2026-12-03) and no write to protected identity fields on any path; writes limited to the allow-list and the assigned team. **Captain access needs both:** the assignment to the team entry **and** the `captain` role. An assignment alone grants nothing, and the role alone grants nothing outside an assigned team. A dictator may act on any team. Implemented and tested for the player update function (`20261118000000_restrict_captain_update_team_member`); other captain paths must follow the same rule.
4. Scorer/captain writes outside assignment fail.
5. Configuration, assignments, and role changes require dictator.
6. A hidden UI control is never authorization.

## Legacy role mapping (no inferred permissions)

| Legacy `user_roles.role` | Maps to | Rule |
|---|---|---|
| `default` | user | direct |
| `captain` | captain | direct; assignment from `team_registrations` |
| `dictator` | dictator | direct |
| `editor` | **editor** | preserved; **newsletter-only**, no other rights |
| `admin` | **user (no elevated access)** | Owner decision 2026-11-19: never ported or promoted. Every stored `admin` row becomes an ordinary user (Auth account and profile kept); no individual admin is reviewed or re-granted. The UI label "Scorer" and the old broad access are *not* evidence of intent. |

`20261129000000_legacy_admin_grants_nothing.sql` removed every privilege of `admin`, and `20261130000000_retire_legacy_admin_role.sql` sets any remaining `admin` row to `default` (audited), removes `admin` from the `user_roles` role check and drops the unused `get_user_role()` (SL-004 §3a). `/dictator` is the canonical dashboard URL; `/admin` is a legacy URL that redirects to it.

## Current-state gaps this resolves (evidence)

- `user_roles_role_check` allowed `default, editor, captain, dictator, admin`, and `is_role_manager()` treated `admin` as a role manager. *Closed 2026-11-19:* `is_role_manager()` and the matches, newsletter, predictions and team-registration policies are dictator-only (`20261129000000`), and `admin` is no longer an allowed value (`20261130000000`). `is_role_manager()` stays (dictator-only) until SL-024's scoped roles replace it.
- Baseline RLS has `USING (true)`/`WITH CHECK (true)` insert/update/delete for any `authenticated` user on `matches`, `goals`, `teams`, `players`, `newsletter`.
- Policy "Admin and Captain all access players" gives captains full player CRUD.
- The 7-argument `captain_update_team_member` is SECURITY DEFINER with no ownership check and writes `email`, a protected identity field.
- `admin`/`editor` string checks appeared in 11 backend/frontend source files (e.g. `backend/app/api/admin/*`, `players/*`, `AdminDashboard.jsx`, `RoleWorkspace.jsx`, `ManageRoles.jsx`). *Closed 2026-11-19 for `admin`:* API routes and the UI no longer accept it. `editor` is newsletter-only; the remaining narrowing is SL-024.

## Amendment 2026-12-03 (D-12, registration and teaming)

The "Never" list above is unchanged for player identities, and a captain still cannot add a player directly. The one
amendment: for the exact team entry of a writable assignment, a captain's **accepted team offer or join-link use** inside
the teaming window may create the roster place (the function checks the squad maximum, the player's confirmed
application and that the player has no other place that season), and a captain may release a player who joined by that
route. The player always consents. Application answers are never readable by a captain. See
`D-12-registration-and-teaming.md`.

## Amendment 2026-12-12 (SL-125, the referee role)

Owner decision, 2026-12-12: a sixth role, **referee**, so a referee lands on one minimal phone screen and the server lets them do only the clock and cards. It is chosen over a view of the scorer's screen because it keeps a referee from touching goals or the result even by accident.

- **Allowed, on an assigned match only:** every step of the match clock (`match_clock`: kick-off, stop and restart, the half length, half time, full time, the board's added time, corrections), and yellow and red cards: book, correct (card or player) and remove with a reason. Reading the match.
- **Refused:** goals, own goals, assists, substitutions, missed penalties, shoot-out kicks, the score step, closing the match, shoot-out totals, awarded results, rosters, and anything outside the match. At full time the clock waits; a scorer or a dictator confirms the result (or chooses extra time or penalties, which the referee then runs).
- **Assignment:** like a scorer. A dictator grants the role through `assign_referee` (a season or one match, optional expiry) and removes it through `revoke_referee`; the grant goes with the last live assignment. A role without an assignment grants nothing. No role implies another; a person may be both scorer and referee.
- **Enforcement:** `can_referee(match)`; `match_clock` and `claim_match_action` accept `can_score OR can_referee`; two `match_events` policies let a referee insert and update rows whose kind is, and stays, `yellow` or `red`; there is no `matches` policy for a referee. The live route answers 403 "a referee records the clock and cards only" for anything else before it writes. The workspace is `/workspaces/referee`.

| Entity / action | Referee |
|---|---|
| Match clock (period, timer, added time) | **U assigned** (through `match_clock`) |
| Match events: yellow and red cards | **C / U / void assigned** |
| Match events: every other kind; score; result; penalties | — |
| Everything else | as a user |

## Owner clarifications (2026-11-16)

- Captain allow-list includes FUT **overall rating** and **attributes** for existing players. Protected identity fields (roll number, email, name, account link) remain off-limits.
- Editor is newsletter create/edit/publish only; scorer is match data only; dictator manages everything.
