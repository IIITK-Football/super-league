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

## Effects that make them read as posters (second round, 2026-12-13)

The owner found the first drafts' plain dark gradients flat. What the strong graphics add, and how the template does it
(every effect is a template operation drawPoster runs for every fixture, not one-off art):

- **Rim light** along the player's edge facing the light: in Photoshop a light brush on Linear Dodge
  ([El Clásico poster tutorial](https://www.antwort.net/a/tutorial/photoshop-tutorial-el-clsico-poster-design-real-madrid-vs-barcelona.html)).
  Here: the silhouette minus itself shifted away from the light, added with `lighter`.
- **Team-colour glow** behind the cutout, and a white inner edge
  ([ClearVision FX guided projects](https://clearvisionfx.freshdesk.com/support/solutions/articles/156000376581-guided-wow-projects-step-by-step-beginner-friendly-),
  [Tuts+ sports edit](https://design.tutsplus.com/tutorials/how-to-make-a-sports-edit-effect-in-photoshop--cms-35364)).
  Here: a back glow and an outer glow in the club's colour (lifted on dark colours, ice blue when a club has none).
- **Duotone / gradient map** over the players, a long-running sports-poster trend
  ([Toptal on duotone](https://www.toptal.com/designers/graphic/hot-design-trends-photoshop-tutorials)). Here: luminance
  mapped from near-black through the club colour to near-white, mixed at 40%.
- **Floodlight beams and haze** over the players, a **floor shadow** under them, and a **halftone** screen in the lower
  corners of the plate.
- **Large type with depth and layering:** the time extruded with a soft shadow; giant outlined club names set behind
  the players, so the players overlap the type ([ClearVision FX](https://clearvisionfx.freshdesk.com/support/solutions/articles/156000376581-guided-wow-projects-step-by-step-beginner-friendly-) fills type behind the cutout the same way).
- **Grain** added to the pixels with a seeded generator, so Chromium and WebKit draw the same poster.

## Photographic plates (third round, 2026-12-13)

The owner rejected drawn gradients and noise as backgrounds: matchday graphics are built on photography. Each plate is
now a real night-football photograph (Unsplash License, credits in [`posters/CREDITS.md`](posters/CREDITS.md)) treated
the same way: cropped (mirrored where the light should fall from both sides), graded onto the site palette with a
gradient map (near-black, deep teal, ice blue, near-white), blurred and darkened in the middle where the type sits,
with a vignette and a floor that falls to near-black. The player effects above stay as template operations, and a
colour wash in each club's colour rises from its own edge. A template lists its plates, so a season can choose one.

## The directions built from it

Rendered with synthetic seed clubs and portraits in [`posters/`](posters/): every plate with players, plus logos only
and long club names on the default plate; `floodlight-fog-players-webkit.png` is the same poster drawn in WebKit.

- **Recommended: Floodlight.** Fog (default) or stadium plate. Two players large at the outer edges, rim-lit and
  graded in their club colour, standing over their outlined club names; the time is the largest text, with depth, on
  the centre axis under the floodlights.
- **Alternative: Centre circle.** Beams (default), turf or streaks plate. The centre circle and halfway line as thin
  ice rules; the players meet at the circle and the time sits inside it. The halfway line stops at the circle, so
  nothing crosses the date and time.

The first round's Scoreboard direction is dropped: its board left no room for the player treatment.
