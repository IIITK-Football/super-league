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

THESIS: the match told as a timeline, with the people in it. A centre minute line runs down each half; every moment sits on its side of the line (home left, away right) with the players in it as full-size FUT cards carrying the same pinned event badges as the pitch. Owner decisions 2026-12-12: tabs Timeline · Line-ups · Table · H2H, each only with content; the FUT card is never redesigned, shrunk or hidden; every name links to the player's card in the club squad; no reference app copied, judgement within our own world.

OWN-WORLD: the existing Super League world (DESIGN.md). Near-black ground, black score stage, ice-blue score and selection, red live dot, card yellow only for the card glyph, Archivo wide italic for minutes, scores and ratings, FUT chips on their cardBackground tiers.

STORY: the score stage names every scorer and booking under its side. Timeline opens with the match bar (every moment as a mark on the 0 to full-time line, home above, away below; a mark jumps to its moment), then the halves as chapters headed with the score they ended on. On each row: the minute on the line (with the running score on goals), the event kind and match context (Opener, Equaliser, Brace), then the full-size linked cards with their badges. The cards identify the players. A boot marks the assist. Live: the current half and its newest moment first. The shoot-out follows round by round. Line-ups: both XIs on the pitch with badges; under it, the bench row: each player who came on as a full-size card (↑ minute badge) and "for <player>" linked.

FIRST VIEWPORT (390px): SiteBar; score stage with the named events; the tab row on one line; the match bar and the first moments of the current chapter.

FORM: centre-line timeline with cards either side; the signature move stays the event badges pinned on FUT chips, now shared by the pitch and the timeline. The owner selected paired cards. At 320px a two-player moment wraps its second card under the first when needed.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review and renders at 320 and 390 in Chromium and WebKit.
