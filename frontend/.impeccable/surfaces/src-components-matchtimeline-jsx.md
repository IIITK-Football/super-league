---
version: 1
slug: "src-components-matchtimeline-jsx"
primary_target: "src/components/MatchTimeline.jsx"
related_targets: ["src/components/match/Timeline.jsx","src/components/lineup/PublicLineups.jsx"]
---

# Surface brief: public match page

Scope: `/matches/:id` (MatchTimeline and match/*). Mode: operate (a fan checks a live score and what happened, glancing on a phone, often pitchside).
Audience and job: a fan or player checks the score, the minute and who did what, opens a player's card, sees the table context and earlier meetings.
Content: match events (goals with detail, assists, cards, subs, missed penalties, half time, shoot-out kicks); line-ups (formation, slots); FUT player cards; season standings or bracket; matches between the two teams across seasons. There is no possession or shot data.
Constraints: DESIGN.md (tokens only, Archivo, ice blue, no slants or wipes, no glass, pills wrap, no sideways scroll at 320px, an open player is PlayerStage in place, loading as skeletons).

## Direction contract

THESIS: the match told on the pitch. Line-ups are FUT chips, and every goal, card and sub is pinned on the player who did it. This refuses the category default of a header over a plain text event list.

OWN-WORLD: the existing Super League world. Near-black ground, black header stage, ice-blue score and selection, a red live dot, card yellow only for the card glyph. Display Archivo wide italic for the score, clock and ratings. FUT chips use the cardBackground tiers, on a dark pitch drawn with grey hairlines.

STORY: at a glance the fan sees the score, the period and the ticking clock, and who scored. On the Pitch they see each side's XI with its rating, and which players scored, were carded or came off. A tap opens that player's card in place. Timeline, Table and H2H answer the rest.

FIRST VIEWPORT (390px): the light SiteBar; a black score stage (live dot, period label and the `67:12` clock in one line, crests, the 48px ice-blue score, the scorers under each side); pill tabs Pitch · Timeline · Table · H2H; the pitch with both XIs (away top, home bottom), badge-pinned events and team ratings in the corners; a one-line legend. Opening a chip is the primary action.

FORM: pitch-first composition, position 5 on the ranked list (dealt lead). seed:d75e0542f22d6cfc. The signature move is the event badges pinned on FUT chips. When no line-up was submitted, the page opens on Timeline.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
