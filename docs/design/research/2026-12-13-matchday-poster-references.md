# Matchday poster references (research, 2026-12-13)

Step 0 of [SL-128](../../../backlog/items/SL-128.md). A board of real matchday and fixture graphics, with links and
short notes on what makes each one work. **No artwork is copied**: the directions built from this board are original,
drawn from code on a 2400×1260 canvas, and rendered with synthetic players only. The owner picks one direction (C1).

## The board

| Reference | What it is | What makes it work |
| --- | --- | --- |
| [SoccerBible: For the love of the matchday poster](https://www.soccerbible.com/features/2026/10/for-the-love-of-the-matchday-poster/) | An editorial round-up of the current wave of club matchday posters (AS Roma's hand-drawn fixture art among them). | The poster is treated as a collectable object, not an ad: one idea per poster, the fixture and the time set as type, generous empty ground. |
| [Behance: EURO 2020 Italy matchday posters](https://www.behance.net/gallery/128757713/EURO-2020-Italy-Matchday-Posters) | A series, one poster per fixture, for one team. | A fixed grid across the series: the same slots every match, only the opponent and date change. That consistency is exactly what a template pack needs. |
| [Behance: Sport posters design, football](https://www.behance.net/gallery/94473461/Sport-Posters-Design-Football) | Player-led posters, each player with their club. | The player cutout is large and cropped by the frame edge, so the figure feels bigger than the poster. The crest is small and secondary. |
| [Behance: Naveed Spinn, matchday designs](https://www.behance.net/NaveedSPN) | A designer's matchday collection and a club social rebrand. | Two players facing each other across a centre axis; the "VS" or the kick-off time sits on that axis and is the largest text. |
| [Dribbble: game day post guide](https://dribbble.com/resources/guides/game-day-post) | Dribbble's guide to planning game-day posts. | Plan one system per fixture (announcement, then final score), not one-off graphics. The image alone must name the fixture; the caption repeats the practical details. This is why the result variant shares the fixture's frame. |
| [Dribbble: #matchday tag](https://dribbble.com/tags/matchday) | Community matchday shots, many for lower-league and college clubs. | The strongest ones use a dark ground, one accent colour and heavy condensed or wide type; the weak ones stack effects (lens flares, smoke, three typefaces). |
| [Contra: World Cup 2026 matchday poster concept](https://contra.com/p/cZX6mq36-world-cup-2026-match-day-posters-or-fan-concept) | A fan concept series with a recurring motif. | One recurring graphic device across every poster carries the identity, so each poster can be quiet. |
| [Bundesliga brand refresh, Red Dot](https://www.red-dot.org/project/bundesliga-brand-refresh-2021-60582) and [Bundesliga: the football takes centre stage](https://www.bundesliga.com/en/bundesliga/news/brand-refresh-the-football-takes-centre-stage-16837) | A league identity whose results boards are modelled on old hand-turned stadium scoreboards. | Information as the graphic: a scoreboard-like panel with tabular figures reads instantly at thumbnail size. |
| [Creative Bloq: refreshing the Bundesliga identity five times](https://www.creativebloq.com/design/branding/how-we-refreshed-the-german-national-football-league-identity-5-times) | The DFL in-house team on keeping one system over years. | One custom type family at the centre; a modular kit so every matchday asset is assembled, never redrawn. |
| [Getty Images VisualGPS: Soccer, reimagined](https://www.gettyimages.com/visualgps/creative-trends/culture/soccer-reimagined) | Image research on how football is pictured. | The most-used framing is a single player cut off above the calves: a half figure, close, with the face in the top third. |

## What the strong ones share

1. **The time is the largest piece of text** on a fixture poster, and it sits on the centre axis between the sides.
2. **Players large, overlapping the frame edge**, facing inwards. One per side. The crest is small, near its player.
3. **A clear vertical axis**: home on the left, away on the right, the meeting point in the middle.
4. **Light, not effects**: a dark ground with one soft light source and a fine grain. No lens flares, no smoke, no
   diagonal slashes.
5. **A fixed grid** so a series of posters reads as one set.
6. **Type does the branding**: one heavy display face, used for the names and the time; small supporting text.

## How this applies here (constraints)

- Link previews are small: WhatsApp shows the 1200×630 JPEG at roughly phone width, so the time and the two club
  names must read at about 360px wide.
- The colours are the site's own (DESIGN.md): near-black, neutral greys, white, ice blue `#99d9d9`. No colour is
  taken from a crest. Archivo (wide, heavy, italic for titles and numbers) is the display face.
- No slants or wipes (owner, 2026-12-02). No invented artwork beyond light, grain and plain shapes.
- Portraits are the 500×500 FUT-card PNGs, often with a transparent ground; the logos-only layout covers fixtures
  whose rosters have no portraits yet.

## The directions built from it

Rendered with synthetic players and logos from the local seed in [`posters/`](posters/), and shown on `/design`
under "Share template". The owner picks one; nothing is applied until then.

- **A, Floodlight.** From the player-led posters and the Getty framing: two half figures large at the outer edges,
  cut by the bottom of the frame, under one overhead light; the time in huge italic display on the centre axis.
- **B, Scoreboard.** From the Bundesliga results boards and the series grid: a calm dark ground with a fine pitch
  grid; the fixture set as a board (two crest-and-name rows, the time in a wide panel); the players smaller, standing
  behind the board.
- **C, Centre circle.** From the "one recurring device" concept: the centre circle and halfway line drawn as thin
  ice-blue rules on a dark pitch, the two players meeting at the circle, the time inside it.
