---
version: 1
slug: "src-components-scorer-scorermatch-jsx"
primary_target: "src/components/scorer/ScorerMatch.jsx"
related_targets: ["src/components/scorer/ScorerClock.jsx"]
---

# Surface brief: scorer workspace (one match)

Scope: `/workspaces/scorer/:matchId` (ScorerMatch and its sheets). Mode: operate. An assigned scorer stands at the pitch with one phone, often in sunlight, and records the match as it happens with one thumb.
Job: start and end each period on time, put every goal, card and substitution on the right player at the right minute, fix mistakes, and keep recording without signal.
Content: score, period and seconds clock, both squads (number, name, position, portrait, rating), the events, the shoot-out kicks, the result.
Constraints: DESIGN.md (tokens only, Archivo, ice blue for the primary action, no glass, no slants, pills wrap, no sideways scroll at 320px), standard web controls, every state (loading, offline, queued, conflict, refused, read-only).

## Direction contract

THESIS: one screen, one thumb. What the scorer needs mid-play is always within reach without scrolling: the score, the clock, the next whistle, and Goal, Card and More for each team. Everything else sits one tab away. This refuses the category default of a long form of stacked panels.

OWN-WORLD: the existing Super League world. Near-black ground, a black score bar, an ice-blue primary action, the live red only for the live dot, card yellow and red only for the card glyphs. Archivo wide italic for the score and the clock.

STORY: at a glance the scorer sees the score, the period and the ticking clock in a bar that stays put. Under it is one big button naming the next whistle, then each team's Goal (big), Card and More, then Undo for the last thing recorded. The Events tab corrects anything; Shoot-out appears only for penalties; Result ends or corrects the match.

FIRST VIEWPORT (320 to 390px): the workspace bar; a sticky score bar (short names, score, period label, mm:ss clock, pens when any); the tabs Live · Events (count) · Shoot-out · Result; on Live, the next-whistle button, the two team columns of actions, the last recorded event with Undo, and the clock corrections (stop, −1, +1, board) as a quiet row.

FORM: a pinned structure (owner, 2026-12-12: sticky bar, one phase button, per-team Goal/Card/More with Undo, tabs Live/Events/Shoot-out/Result). The signature move is the sticky score bar carrying the live seconds clock, which matches the public header.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
